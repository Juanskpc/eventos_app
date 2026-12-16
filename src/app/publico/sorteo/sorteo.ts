import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';

import {
  CampeonPublico,
  ErrorCapitan,
  EventoPublicoService,
  VistaSorteo,
} from '../../core/services/evento-publico.service';
import { pintarIdentidad } from '../evento/plantillas';
import { SonidoService } from '../sonido/sonido.service';
import { MarcaSala } from '../marca/marca-sala';
import { leerRango, urlEmblema } from '../../core/rangos/rangos';

type Lado = 'a' | 'b';

const SONDEO_MS = 1000;
/** Lo que dura la ruleta antes de caer en el campeón: se ve, pero no hace esperar. */
/** Cuánto gira la ruleta antes de caer el campeón: se tienen que ver pasar muchos. */
const RULETA_MS = 3400;
/** Cuántas caras se precargan para la ruleta: sin precargar, las imágenes no llegan a tiempo y solo se ven dos. */
const CARAS_RULETA = 28;

/**
 * La sala de sorteo de campeón: `/e/:slug/sorteo/:id` (2026-12-13).
 *
 * El momento compartido del 1v1 con campeón aleatorio: los dos jugadores dicen «listo», el
 * sistema sortea delante de los dos (y del público), cada uno gasta sus re-roll y confirma. Al
 * cerrarse queda escrito «Fulano — Galio vs Mengano — Aatrox», que es lo que permite ver después
 * si alguien jugó con otro campeón.
 *
 * Misma mecánica que la sala de draft: sondeo de un segundo, reloj del servidor, la sesión del
 * jugador en `sessionStorage` de la pestaña.
 */
@Component({
  selector: 'ev-sorteo',
  imports: [RouterLink, MarcaSala],
  templateUrl: './sorteo.html',
  styleUrl: './sorteo.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalaDeSorteo implements OnDestroy {
  private readonly ruta = inject(ActivatedRoute);
  private readonly api = inject(EventoPublicoService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly slug = this.ruta.snapshot.paramMap.get('slug') ?? '';
  private readonly idSorteo = Number(this.ruta.snapshot.paramMap.get('id'));
  private sesion: string | null = null;

  readonly vista = signal<VistaSorteo | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly enviando = signal(false);

  private catalogo: CampeonPublico[] = [];
  /** Las caras de la ruleta ya descargadas: con ellas cada cambio se ve en el acto. */
  private caras: CampeonPublico[] = [];
  readonly sonido = inject(SonidoService);
  /** Valorant juega con agentes; LoL, con campeones. */
  readonly esValorant = computed(() => this.vista()?.evento.juego === 'VALORANT');
  readonly palabra = computed(() => (this.esValorant() ? 'agente' : 'campeón'));
  /** Lo que enseña cada tarjeta mientras gira la ruleta (null = el campeón de verdad). */
  readonly ruleta = signal<Record<Lado, CampeonPublico | null>>({ a: null, b: null });
  /** La tarjeta que acaba de caer: entra con su golpe una vez. */
  readonly cayo = signal<Record<Lado, boolean>>({ a: false, b: false });
  private vistos: Record<Lado, string | null> = { a: null, b: null };
  private primera = true;

  private desfase = 0;
  readonly reloj = signal(Date.now());
  private sondeo: ReturnType<typeof setTimeout> | null = null;
  private tic: ReturnType<typeof setInterval> | null = null;
  private giros: ReturnType<typeof setInterval>[] = [];
  private readonly alVolver = () => {
    if (this.doc.visibilityState === 'visible') this.programar(0);
  };

  readonly lados = ['a', 'b'] as const;
  readonly miLado = computed(() => this.vista()?.mi_lado ?? null);
  readonly esJugador = computed(() => this.miLado() !== null);
  readonly restante = computed(() => {
    const v = this.vista();
    if (!v?.vence_en) return 0;
    return Math.max(0, Date.parse(v.vence_en) - (this.reloj() + this.desfase));
  });
  readonly segundos = computed(() => Math.ceil(this.restante() / 1000));
  readonly fraccion = computed(() => {
    const v = this.vista();
    return v?.vence_en ? Math.min(1, this.restante() / (v.segundos * 1000)) : 0;
  });

  readonly patrocinadores = computed(() => this.vista()?.patrocinadores ?? []);
  readonly carrusel = computed(() => this.patrocinadores().length > 4);

  constructor() {
    if (!this.esNavegador) return;
    const host = this.host.nativeElement as HTMLElement;
    pintarIdentidad(host, this.slug, null, true);
    this.sesion = sessionStorage.getItem(`eventos_capitan_${this.slug}`);
    this.doc.addEventListener('visibilitychange', this.alVolver);
    this.tic = setInterval(() => this.reloj.set(Date.now()), 200);
    // El catálogo depende del juego del torneo (campeones de LoL o agentes de Valorant): se pide
    // con la primera lectura de la sala.
    void this.leer().then(() => {
      this.cargando.set(false);
      this.api.campeones(this.vista()?.evento.juego || 'LOL').then((l) => {
        this.catalogo = l;
        this.precargarCaras();
      }).catch(() => undefined);
    });
  }

  ngOnDestroy(): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    if (this.tic) clearInterval(this.tic);
    this.giros.forEach(clearInterval);
    this.sonido.ambienteSi(false);
    if (this.esNavegador) this.doc.removeEventListener('visibilitychange', this.alVolver);
  }

  private programar(ms: number): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    this.sondeo = setTimeout(() => void this.leer(), ms);
  }

  private async leer(): Promise<void> {
    try {
      this.aplicar(await this.api.verSorteo(this.slug, this.idSorteo, this.sesion));
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(err instanceof ErrorCapitan ? err.message : 'Se perdió la conexión con la sala.');
    }
    const estado = this.vista()?.estado;
    if ((estado !== 'cerrado') && this.doc.visibilityState === 'visible') this.programar(SONDEO_MS);
  }

  private aplicar(v: VistaSorteo): void {
    this.desfase = Date.parse(v.ahora) - Date.now();
    this.reloj.set(Date.now());
    const anterior = this.vista();
    // Las reglas (espejo, re-roll) pueden cambiar sin que suba la versión: las toma del evento
    // mientras la sala espera.
    if (anterior && anterior.version === v.version && anterior.mi_lado === v.mi_lado
        && anterior.espejo === v.espejo && anterior.rerolls === v.rerolls) return;
    this.vista.set(v);
    pintarIdentidad(this.host.nativeElement as HTMLElement, this.slug, v.evento, true);
    // La pista es la de LoL; Valorant sigue con el fondo sintetizado.
    this.sonido.ambienteSi(v.estado !== 'cerrado', v.evento.juego === 'VALORANT' ? 'sintetico' : 'lol');
    for (const lado of ['a', 'b'] as const) {
      const clave = v[`campeon_${lado}`]?.clave ?? null;
      if (clave && clave !== this.vistos[lado] && !this.primera) this.girar(lado);
      this.vistos[lado] = clave;
    }
    this.primera = false;
  }

  private precargarCaras(): void {
    const mezcla = [...this.catalogo].sort(() => Math.random() - 0.5).slice(0, CARAS_RULETA);
    for (const c of mezcla) {
      if (!c.retrato) continue;
      const img = new Image();
      img.onload = () => this.caras.push(c);
      img.src = c.retrato;
    }
  }

  /** La ruleta: caras al azar, rápido al principio y cada vez más despacio; al final el de verdad. */
  private girar(lado: Lado): void {
    const fuente = this.caras.length >= 6 ? this.caras : this.catalogo;
    if (!fuente.length || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.marcarCaida(lado);
      return;
    }
    const inicio = Date.now();
    let paso = 45;
    let anterior: CampeonPublico | null = null;
    const tirar = () => {
      let c = fuente[Math.floor(Math.random() * fuente.length)];
      if (c === anterior && fuente.length > 1) c = fuente[(fuente.indexOf(c) + 1) % fuente.length];
      anterior = c;
      this.ruleta.update((r) => ({ ...r, [lado]: c }));
      if (lado === 'a' || this.vista()?.espejo === false) this.sonido.tic();
      const hecho = Date.now() - inicio;
      if (hecho >= RULETA_MS) {
        this.ruleta.update((r) => ({ ...r, [lado]: null }));
        this.marcarCaida(lado);
        return;
      }
      paso = Math.min(260, paso * 1.07);
      const t = setTimeout(tirar, paso);
      this.giros.push(t as unknown as ReturnType<typeof setInterval>);
    };
    tirar();
  }

  private marcarCaida(lado: Lado): void {
    if (lado === 'a' || this.vista()?.espejo === false) this.sonido.revelar();
    this.cayo.update((c) => ({ ...c, [lado]: true }));
    setTimeout(() => this.cayo.update((c) => ({ ...c, [lado]: false })), 900);
  }

  // ── Lo que pinta cada tarjeta ──────────────────────────────────────────────

  mostrado(lado: Lado): CampeonPublico | null {
    return this.ruleta()[lado] ?? this.vista()?.[`campeon_${lado}`] ?? null;
  }

  girando(lado: Lado): boolean {
    return this.ruleta()[lado] !== null;
  }

  rango(lado: Lado): { icono: string; texto: string } | null {
    const valor = this.vista()?.jugadores[lado].rango;
    const r = leerRango(valor);
    return r ? { icono: urlEmblema(r.nivel.icono), texto: String(valor) } : null;
  }

  quedan(lado: Lado): number {
    const v = this.vista();
    return v ? Math.max(0, v.rerolls - v[`usados_${lado}`]) : 0;
  }

  rerollsDe(lado: Lado): string {
    const v = this.vista();
    if (!v || !v.rerolls) return 'Sin re-roll';
    const q = this.quedan(lado);
    if (q === 0) return 'Sin re-roll';
    return q === 1 ? 'Le queda 1 re-roll' : `Le quedan ${q} re-roll`;
  }

  /** Lo que salió antes del campeón actual, en orden: «Zed → Ahri». */
  descartes(lado: Lado): CampeonPublico[] {
    const v = this.vista();
    if (!v) return [];
    const mios = v.historial.filter((h) => h.lado === lado || h.lado === 'ambos');
    return mios.slice(0, -1).map((h) => h.campeon ?? { clave: h.clave, nombre: h.clave });
  }

  descartesTexto(lado: Lado): string {
    return this.descartes(lado).map((c) => c.nombre ?? c.clave).join(', ');
  }

  // ── Jugar ──────────────────────────────────────────────────────────────────

  async hacer(accion: 'listo' | 'reroll' | 'confirmar', listo = true): Promise<void> {
    if (!this.sesion || this.enviando()) return;
    this.enviando.set(true);
    try {
      this.aplicar(await this.api.moverSorteo(this.slug, this.sesion, this.idSorteo, accion, listo));
      this.error.set(null);
      this.programar(SONDEO_MS);
    } catch (err: unknown) {
      this.error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos registrarlo.');
      this.programar(0);
    } finally {
      this.enviando.set(false);
    }
  }

  async copiarEnlace(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href.split('#')[0]);
      this.aviso.set('Enlace copiado: compártelo para que vean el sorteo en vivo.');
      setTimeout(() => this.aviso.set(null), 2500);
    } catch {
      this.aviso.set(location.href);
    }
  }
}
