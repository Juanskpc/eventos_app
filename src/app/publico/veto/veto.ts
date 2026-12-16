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
  ErrorCapitan,
  EventoPublicoService,
  LadoInicio,
  LadoVeto,
  MapaPublico,
  VistaVeto,
} from '../../core/services/evento-publico.service';
import { pintarIdentidad } from '../evento/plantillas';
import { SonidoService } from '../sonido/sonido.service';
import { MarcaSala } from '../marca/marca-sala';

const SONDEO_MS = 1000;

/** El estado de cada mapa del grupo en la sala. */
export interface CartaMapa {
  mapa: MapaPublico;
  estado: 'libre' | 'bloqueado' | 'elegido';
  /** Quién lo bloqueó o lo eligió (null = el decisor). */
  por: LadoVeto | null;
  /** Para los elegidos: el número de mapa en la serie. */
  numero: number | null;
  decisor: boolean;
  auto: boolean;
}

/**
 * La sala de veto de mapas de Valorant: `/e/:slug/veto/:id` (2026-12-14).
 *
 * Como la del draft: la misma URL para el público y los dos capitanes (la sesión de capitán en
 * `sessionStorage` dice de qué lado juega quien mira), un sondeo de un segundo y el reloj del
 * servidor. Lo que cambia es lo que se decide: mapas (bloquear o elegir) y, para cada mapa, el
 * lado con el que empieza quien elige (ataque o defensa), en el orden del reglamento de VCT.
 */
@Component({
  selector: 'ev-veto',
  imports: [RouterLink, MarcaSala],
  templateUrl: './veto.html',
  styleUrl: './veto.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalaDeVeto implements OnDestroy {
  private readonly ruta = inject(ActivatedRoute);
  private readonly api = inject(EventoPublicoService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));
  readonly sonido = inject(SonidoService);

  readonly slug = this.ruta.snapshot.paramMap.get('slug') ?? '';
  private readonly idVeto = Number(this.ruta.snapshot.paramMap.get('id'));
  private sesion: string | null = null;

  readonly vista = signal<VistaVeto | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly enviando = signal(false);
  readonly elegido = signal<string | null>(null);

  private desfase = 0;
  readonly reloj = signal(Date.now());
  private sondeo: ReturnType<typeof setTimeout> | null = null;
  private tic: ReturnType<typeof setInterval> | null = null;
  private primeraCarga = true;
  private hechas = 0;

  /** La última decisión, en grande en medio unos segundos. */
  readonly revelado = signal<{ id: string; lado: LadoVeto | null; tipo: string; equipo: string; mapa: MapaPublico | null;
    lado_inicio: LadoInicio | null; numero: number | null; auto: boolean } | null>(null);
  private quitarRevelado: ReturnType<typeof setTimeout> | null = null;

  private readonly alCambiarVisibilidad = () => {
    if (this.doc.visibilityState === 'visible') this.programar(0);
  };

  // ── Derivados ──────────────────────────────────────────────────────────────

  private readonly porClave = computed(() => new Map((this.vista()?.catalogo ?? []).map((m) => [m.clave, m])));
  readonly patrocinadores = computed(() => this.vista()?.patrocinadores ?? []);
  readonly turno = computed(() => this.vista()?.turno ?? null);
  readonly miLado = computed(() => this.vista()?.mi_lado ?? null);
  readonly esCapitan = computed(() => this.miLado() !== null);
  readonly miTurno = computed(() => {
    const v = this.vista();
    return !!v && v.estado === 'en_curso' && !!v.turno && v.turno.lado === v.mi_lado;
  });

  readonly segundos = computed(() => {
    const t = this.turno();
    if (!t) return 0;
    const tope = (this.vista()?.segundos ?? 30) * 1000;
    const ms = Math.min(tope, Math.max(0, Date.parse(t.vence_en) - (this.reloj() + this.desfase)));
    return Math.ceil(ms / 1000);
  });
  readonly prorroga = computed(() => {
    const t = this.turno();
    if (!t || this.segundos() > 0) return false;
    return Date.parse(t.cierra_en) > this.reloj() + this.desfase;
  });
  readonly fraccion = computed(() => {
    const total = this.vista()?.segundos ?? 30;
    return Math.max(0, Math.min(1, this.segundos() / total));
  });

  mapa(clave: string | null | undefined): MapaPublico | null {
    if (!clave) return null;
    return this.porClave().get(clave) ?? { clave, nombre: clave };
  }

  nombre(lado: LadoVeto | null | undefined): string {
    const v = this.vista();
    return v && lado ? v.equipos[lado].nombre : '';
  }

  /** «Nombre bloquea un mapa», «Nombre elige el mapa 2», «Nombre elige lado en Ascent». */
  readonly titulo = computed(() => {
    const v = this.vista();
    const t = this.turno();
    if (!v || !t) return '';
    const quien = this.nombre(t.lado);
    if (t.tipo === 'ban') return `${quien} bloquea un mapa`;
    if (t.tipo === 'pick') return `${quien} elige el mapa ${t.mapa}`;
    const m = this.mapa(v.mapas.find((x) => x.numero === t.mapa)?.clave);
    return `${quien} elige lado en ${m?.nombre ?? `el mapa ${t.mapa}`}`;
  });

  /** «equipo» o «jugador»: en un 1v1 no hay equipos. */
  readonly quien = computed(() => (this.vista()?.evento.individual ? 'jugador' : 'equipo'));

  /** El aviso del centro mientras decide el otro equipo (o mirando como público). */
  readonly esperaRival = computed(() => {
    const v = this.vista();
    const t = v?.turno;
    if (!v || v.estado !== 'en_curso' || !t || t.lado === v.mi_lado) return null;
    const que = t.tipo === 'ban' ? 'está bloqueando un mapa' : t.tipo === 'pick' ? `está eligiendo el mapa ${t.mapa}` : 'está eligiendo lado';
    return { lado: t.lado, equipo: this.nombre(t.lado), que };
  });

  /** Cada mapa del grupo con su estado. */
  readonly cartas = computed<CartaMapa[]>(() => {
    const v = this.vista();
    if (!v) return [];
    return v.pool.map((clave) => {
      const ban = v.bans.find((b) => b.clave === clave);
      const eleccion = v.mapas.find((m) => m.clave === clave);
      const accion = v.acciones.find((a) => a.clave === clave && a.tipo !== 'lado');
      return {
        mapa: this.mapa(clave)!,
        estado: ban ? 'bloqueado' : eleccion ? 'elegido' : 'libre',
        por: ban ? ban.lado : eleccion?.elegido_por ?? null,
        numero: eleccion?.numero ?? null,
        decisor: !!eleccion?.decisor,
        auto: !!accion?.auto,
      };
    });
  });

  /** El turno es de elegir lado: el mapa en cuestión. */
  readonly mapaDelLado = computed(() => {
    const v = this.vista();
    const t = this.turno();
    if (!v || !t || t.tipo !== 'lado') return null;
    return this.mapa(v.mapas.find((m) => m.numero === t.mapa)?.clave);
  });

  /** La serie: cada mapa con quién lo eligió y el lado con el que empieza cada equipo. */
  readonly serie = computed(() => {
    const v = this.vista();
    if (!v) return [];
    return v.mapas.map((m) => {
      const contrario: LadoInicio | null = m.lado ? (m.lado === 'ataque' ? 'defensa' : 'ataque') : null;
      const inicio = (l: LadoVeto): LadoInicio | null => (m.lado ? (m.elige_lado === l ? m.lado : contrario) : null);
      return { ...m, datos: this.mapa(m.clave), inicio_a: inicio('a'), inicio_b: inicio('b') };
    });
  });

  /** La tira de pasos del veto, para ver el orden y por dónde va. */
  readonly pasos = computed(() => {
    const v = this.vista();
    if (!v) return [];
    return v.pasos.map((p) => {
      const hecho = v.acciones.find((a) => a.paso === p.paso);
      return { ...p, hecho: !!hecho, actual: v.estado === 'en_curso' && v.paso === p.paso,
        mapa_hecho: hecho && hecho.tipo !== 'lado' ? this.mapa(hecho.clave) : null, valor: hecho?.clave ?? null };
    });
  });

  readonly prioridadTexto = computed(() => {
    const v = this.vista();
    if (!v) return '';
    const a = v.equipos.a.nombre;
    if (v.prioridad === 'siembra') return `${a} abre el veto por mejor siembra.`;
    if (v.prioridad === 'staff') return `${a} abre el veto (lo decidió la organización).`;
    return `${a} abre el veto (sorteo de moneda).`;
  });

  constructor() {
    if (!this.esNavegador) return;
    const host = this.host.nativeElement as HTMLElement;
    pintarIdentidad(host, this.slug, null, true);
    this.sesion = sessionStorage.getItem(`eventos_capitan_${this.slug}`);
    this.doc.addEventListener('visibilitychange', this.alCambiarVisibilidad);
    this.tic = setInterval(() => this.reloj.set(Date.now()), 200);
    void this.leer().then(() => this.cargando.set(false));
  }

  ngOnDestroy(): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    if (this.tic) clearInterval(this.tic);
    if (this.quitarRevelado) clearTimeout(this.quitarRevelado);
    this.sonido.ambienteSi(false);
    if (this.esNavegador) this.doc.removeEventListener('visibilitychange', this.alCambiarVisibilidad);
  }

  private programar(ms: number): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    this.sondeo = setTimeout(() => void this.leer(), ms);
  }

  private async leer(): Promise<void> {
    try {
      this.aplicar(await this.api.verVeto(this.slug, this.idVeto, this.sesion));
      this.error.set(null);
    } catch (err: unknown) {
      if (this.sesion && err instanceof ErrorCapitan && /SESION|TOKEN|CAPITAN/i.test(err.code ?? '')) {
        this.sesion = null;
        this.programar(0);
        return;
      }
      this.error.set(err instanceof ErrorCapitan ? err.message : 'Se perdió la conexión con la sala.');
    }
    const estado = this.vista()?.estado;
    const vivo = estado === 'espera' || estado === 'en_curso' || !this.vista();
    if (vivo && this.doc.visibilityState === 'visible') this.programar(SONDEO_MS);
  }

  private aplicar(v: VistaVeto): void {
    this.desfase = Date.parse(v.ahora) - Date.now();
    this.reloj.set(Date.now());
    const anterior = this.vista();
    if (anterior && anterior.version === v.version && anterior.mi_lado === v.mi_lado) return;

    // Las decisiones nuevas (sin contar el decisor, que no es de nadie) salen en grande.
    const reales = v.acciones.filter((a) => a.tipo !== 'decisor');
    if (!this.primeraCarga && reales.length > this.hechas) this.mostrar(v, reales[reales.length - 1]);
    this.hechas = reales.length;

    this.sonido.ambienteSi(v.estado === 'espera' || v.estado === 'en_curso');
    const miTurnoAhora = v.estado === 'en_curso' && !!v.turno && v.turno.lado === v.mi_lado;
    if (miTurnoAhora && anterior?.turno?.paso !== v.turno?.paso && !this.primeraCarga) this.sonido.turno();
    this.primeraCarga = false;

    if (anterior?.turno?.paso !== v.turno?.paso) this.elegido.set(null);
    if (!this.elegido() && v.mi_previa && v.turno?.lado === v.mi_lado) this.elegido.set(v.mi_previa);
    this.vista.set(v);
    pintarIdentidad(this.host.nativeElement as HTMLElement, this.slug, v.evento, true);
  }

  private mostrar(v: VistaVeto, a: VistaVeto['acciones'][number]): void {
    const numero = a.mapa ?? null;
    const mapa = a.tipo === 'lado' ? this.mapaDe(v, numero) : this.mapaDe(v, null, a.clave);
    this.revelado.set({
      id: `${a.paso}`, lado: a.lado, tipo: a.tipo, equipo: a.lado ? v.equipos[a.lado].nombre : '', mapa,
      lado_inicio: a.tipo === 'lado' ? (a.clave as LadoInicio) : null, numero, auto: a.auto,
    });
    if (a.tipo === 'ban') this.sonido.bloqueo(); else this.sonido.eleccion();
    if (this.quitarRevelado) clearTimeout(this.quitarRevelado);
    this.quitarRevelado = setTimeout(() => this.revelado.set(null), 2000);
  }

  private mapaDe(v: VistaVeto, numero: number | null, clave: string | null = null): MapaPublico | null {
    const k = clave ?? v.mapas.find((m) => m.numero === numero)?.clave ?? null;
    if (!k) return null;
    return v.catalogo.find((m) => m.clave === k) ?? { clave: k, nombre: k };
  }

  // ── Acciones del capitán ───────────────────────────────────────────────────

  async listo(): Promise<void> {
    if (!this.sesion || this.enviando()) return;
    this.enviando.set(true);
    try {
      this.aplicar(await this.api.moverVeto(this.slug, this.sesion, this.idVeto, 'listo', { listo: true }));
    } catch (err: unknown) {
      this.avisar(err);
    } finally {
      this.enviando.set(false);
    }
  }

  tocar(c: CartaMapa): void {
    const t = this.turno();
    if (!this.miTurno() || !t || t.tipo === 'lado' || c.estado !== 'libre' || this.enviando()) return;
    this.elegido.set(c.mapa.clave);
    if (this.sesion) void this.api.moverVeto(this.slug, this.sesion, this.idVeto, 'marcar', { clave: c.mapa.clave }).catch(() => undefined);
  }

  async confirmar(clave = this.elegido()): Promise<void> {
    if (!this.sesion || !clave || this.enviando()) return;
    this.enviando.set(true);
    try {
      this.aplicar(await this.api.moverVeto(this.slug, this.sesion, this.idVeto, 'accion', { clave }));
      this.elegido.set(null);
    } catch (err: unknown) {
      this.avisar(err);
    } finally {
      this.enviando.set(false);
    }
  }

  private avisar(err: unknown): void {
    this.aviso.set(err instanceof ErrorCapitan ? err.message : 'No se pudo registrar. Inténtalo otra vez.');
    setTimeout(() => this.aviso.set(null), 3500);
    this.programar(0);
  }

  async copiarEnlace(): Promise<void> {
    const url = `${location.origin}/e/${this.slug}/veto/${this.idVeto}`;
    try {
      await navigator.clipboard.writeText(url);
      this.aviso.set('Enlace copiado: compártelo para que vean el veto en vivo.');
    } catch {
      this.aviso.set(url);
    }
    setTimeout(() => this.aviso.set(null), 3000);
  }
}
