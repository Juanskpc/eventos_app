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
import { DOCUMENT, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';

import {
  CampeonPublico,
  EleccionDraft,
  ErrorCapitan,
  EventoPublicoService,
  LadoDraft,
  VistaDraft,
} from '../../core/services/evento-publico.service';
import { tokensDe } from '../evento/plantillas';
import { SonidoService } from '../sonido/sonido.service';
import { MarcaSala } from '../marca/marca-sala';
import { leerRango, urlEmblema } from '../../core/rangos/rangos';

/** Un hueco de la sala: un ban o un pick de un lado, lleno o no. */
export interface Hueco {
  lado: LadoDraft;
  tipo: 'ban' | 'pick';
  indice: number;
  eleccion: EleccionDraft | null;
  campeon: CampeonPublico | null;
  /** Es el hueco del turno en juego. */
  activo: boolean;
  /** Acaba de llenarse: entra con su animación una sola vez. */
  nuevo: boolean;
  jugador: string | null;
  /** El emblema y el texto del rango del jugador, si el torneo lo pide. */
  rango: { icono: string; texto: string } | null;
}

const ROLES = [
  { clave: '', nombre: 'Todos' },
  { clave: 'top', nombre: 'Top' },
  { clave: 'jungla', nombre: 'Jungla' },
  { clave: 'mid', nombre: 'Mid' },
  { clave: 'adc', nombre: 'ADC' },
  { clave: 'soporte', nombre: 'Soporte' },
];

/** La ronda (1 o 2) y el tipo de jugada del turno: el motor numera las rondas, no las cuatro fases. */
function nombreFase(fase: number, tipo: 'ban' | 'pick'): string {
  return `${fase === 1 ? 'Primera' : 'Segunda'} ronda de ${tipo === 'ban' ? 'bloqueos' : 'selección'}`;
}

/** Cada cuánto se pregunta a la sala. Un segundo: es lo que tarda en notarse un turno ajeno. */
const SONDEO_MS = 1000;

/**
 * La sala de draft: `/e/:slug/draft/:id` (2026-12-13).
 *
 * La misma URL la abren el público y los dos capitanes. Lo que la distingue es la sesión de
 * capitán en `sessionStorage` (la del espacio del capitán, misma pestaña): con ella el servidor
 * dice de qué lado juega quien mira y la rejilla se puede usar en su turno.
 *
 * «En vivo» es un sondeo de un segundo y no SSE: el turno se resuelve en el servidor al leer
 * (también el que vence sin jugada), así que lo único que hace falta es leer seguido. La cuenta
 * atrás corre con el reloj del SERVIDOR (`ahora`), no con el del navegador, que puede ir
 * desfasado y daría turnos con segundos de más o de menos.
 */
@Component({
  selector: 'ev-draft',
  imports: [RouterLink, NgTemplateOutlet, MarcaSala],
  templateUrl: './draft.html',
  styleUrl: './draft.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalaDeDraft implements OnDestroy {
  private readonly ruta = inject(ActivatedRoute);
  private readonly api = inject(EventoPublicoService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly slug = this.ruta.snapshot.paramMap.get('slug') ?? '';
  private readonly idDraft = Number(this.ruta.snapshot.paramMap.get('id'));
  private sesion: string | null = null;

  readonly vista = signal<VistaDraft | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly enviando = signal(false);

  private readonly catalogo = signal<CampeonPublico[]>([]);
  private readonly porClave = computed(() => new Map(this.catalogo().map((c) => [c.clave, c])));

  readonly roles = ROLES;
  readonly busqueda = signal('');
  readonly rol = signal('');
  readonly elegido = signal<string | null>(null);

  /** Diferencia entre el reloj del servidor y el de aquí. */
  private desfase = 0;
  readonly reloj = signal(Date.now());

  private sondeo: ReturnType<typeof setTimeout> | null = null;
  private tic: ReturnType<typeof setInterval> | null = null;
  private vistos = new Set<string>();
  private primeraCarga = true;
  readonly recientes = signal<Set<string>>(new Set());
  private readonly alCambiarVisibilidad = () => {
    if (this.doc.visibilityState === 'visible') this.programar(0);
  };

  // ── Derivados ──────────────────────────────────────────────────────────────

  readonly turno = computed(() => this.vista()?.turno ?? null);
  readonly miLado = computed(() => this.vista()?.mi_lado ?? null);
  readonly esCapitan = computed(() => this.miLado() !== null);
  readonly miTurno = computed(() => {
    const v = this.vista();
    return !!v && v.estado === 'en_curso' && !!v.turno && v.turno.lado === v.mi_lado;
  });
  readonly faseTexto = computed(() => {
    const t = this.turno();
    return t ? nombreFase(t.fase, t.tipo) : '';
  });

  readonly restanteMs = computed(() => {
    const t = this.turno();
    if (!t) return 0;
    // Nunca más que el turno: en el segundo de transición el servidor ya marca el siguiente.
    const tope = (this.vista()?.segundos ?? 30) * 1000;
    return Math.min(tope, Math.max(0, Date.parse(t.vence_en) - (this.reloj() + this.desfase)));
  });
  readonly segundos = computed(() => Math.ceil(this.restanteMs() / 1000));
  readonly fraccion = computed(() => {
    const v = this.vista();
    if (!v?.turno) return 0;
    return Math.min(1, this.restanteMs() / (v.segundos * 1000));
  });
  readonly apurado = computed(() => !!this.turno() && this.segundos() <= 10);
  /** El reloj ya marca 0 pero el servidor deja 2 s más para confirmar (la prórroga). */
  readonly prorroga = computed(() => this.miTurno() && this.restanteMs() === 0);

  /** Lo que ya no se puede elegir: todo lo bloqueado y lo elegido, de los dos lados. */
  readonly ocupados = computed(() => {
    const v = this.vista();
    const s = new Set<string>();
    if (!v) return s;
    for (const lado of [v.azul, v.rojo]) {
      for (const e of [...lado.bans, ...lado.picks]) if (e.clave) s.add(e.clave);
    }
    return s;
  });

  readonly rejilla = computed(() => {
    const q = normalizar(this.busqueda());
    const rol = this.rol();
    return this.catalogo().filter((c) =>
      (!rol || (c.roles ?? []).includes(rol))
      && (!q || normalizar(c.nombre ?? c.clave).includes(q)));
  });

  readonly huecos = computed(() => {
    const v = this.vista();
    const vacio = { bans: [] as Hueco[], picks: [] as Hueco[] };
    if (!v) return { azul: vacio, rojo: vacio };
    return { azul: this.huecosDe(v, 'azul'), rojo: this.huecosDe(v, 'rojo') };
  });

  /** El campeón que se está mirando para el hueco activo (solo en la pantalla de quien elige). */
  readonly previa = computed(() => (this.miTurno() ? this.campeon(this.elegido()) : null));

  /** Lo que se ve en medio mientras le toca al OTRO (o al mirar como público). */
  readonly esperaRival = computed(() => {
    const v = this.vista();
    const t = v?.turno;
    if (!v || v.estado !== 'en_curso' || !t || t.lado === v.mi_lado) return null;
    return { lado: t.lado, equipo: v.equipos[t.lado].nombre, que: t.tipo === 'ban' ? 'está bloqueando un campeón' : 'está eligiendo campeón' };
  });

  /** La tarjeta grande del último bloqueo o selección: la ven los dos capitanes y el público. */
  readonly revelado = signal<{ id: string; lado: LadoDraft; tipo: 'ban' | 'pick'; equipo: string; campeon: CampeonPublico | null; auto: boolean } | null>(null);
  private quitarRevelado: ReturnType<typeof setTimeout> | null = null;
  readonly sonido = inject(SonidoService);

  readonly patrocinadores = computed(() => this.vista()?.patrocinadores ?? []);
  /** Con muchos, carrusel; con pocos, una fila quieta. */
  readonly carrusel = computed(() => this.patrocinadores().length > 4);

  readonly titulo = computed(() => {
    const v = this.vista();
    if (!v) return '';
    if (v.estado === 'espera') return 'Esperando a los capitanes';
    if (v.estado === 'terminado') return 'Draft terminado';
    if (v.estado === 'cancelado') return 'Draft cancelado';
    const t = v.turno;
    if (!t) return '';
    const quien = v.equipos[t.lado].nombre;
    return `${quien} ${t.tipo === 'ban' ? 'bloquea' : 'elige'}`;
  });

  constructor() {
    if (!this.esNavegador) {
      this.cargando.set(true);
      return;
    }
    const tokens = tokensDe('magma', null, null);
    const host = this.host.nativeElement as HTMLElement;
    for (const [nombre, valor] of Object.entries(tokens)) host.style.setProperty(nombre, valor);

    this.sesion = sessionStorage.getItem(`eventos_capitan_${this.slug}`);
    this.doc.addEventListener('visibilitychange', this.alCambiarVisibilidad);
    this.tic = setInterval(() => this.reloj.set(Date.now()), 200);
    void this.arrancar();
  }

  ngOnDestroy(): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    if (this.tic) clearInterval(this.tic);
    if (this.quitarRevelado) clearTimeout(this.quitarRevelado);
    this.sonido.ambienteSi(false);
    if (this.esNavegador) this.doc.removeEventListener('visibilitychange', this.alCambiarVisibilidad);
  }

  private async arrancar(): Promise<void> {
    this.api.campeones().then((l) => this.catalogo.set(l)).catch(() => {
      this.error.set('No pudimos cargar los campeones. Recarga la página.');
    });
    await this.leer();
    this.cargando.set(false);
  }

  private programar(ms: number): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    this.sondeo = setTimeout(() => void this.leer(), ms);
  }

  private async leer(): Promise<void> {
    try {
      this.aplicar(await this.api.verDraft(this.slug, this.idDraft, this.sesion));
      this.error.set(null);
    } catch (err: unknown) {
      // Una sesión de capitán vencida no deja a nadie fuera: se sigue mirando como público.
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

  private aplicar(v: VistaDraft): void {
    this.desfase = Date.parse(v.ahora) - Date.now();
    this.reloj.set(Date.now());
    const anterior = this.vista();
    if (anterior && anterior.version === v.version && anterior.mi_lado === v.mi_lado) return;

    // Lo nuevo desde la última lectura entra animado; en la primera carga, nada.
    const claves: string[] = [];
    for (const lado of ['azul', 'rojo'] as const) {
      for (const tipo of ['bans', 'picks'] as const) {
        for (const e of v[lado][tipo]) claves.push(`${lado}-${e.paso}`);
      }
    }
    const nuevos = claves.filter((k) => !this.vistos.has(k));
    this.vistos = new Set(claves);
    if (!this.primeraCarga && nuevos.length) {
      this.recientes.set(new Set(nuevos));
      setTimeout(() => this.recientes.set(new Set()), 1400);
      this.mostrarJugada(v, nuevos);
    }
    // Sonidos: el fondo mientras la sala está viva, y un aviso cuando empieza mi turno.
    this.sonido.ambienteSi(v.estado === 'espera' || v.estado === 'en_curso', 'lol');
    const miTurnoAhora = v.estado === 'en_curso' && !!v.turno && v.turno.lado === v.mi_lado;
    if (miTurnoAhora && anterior?.turno?.paso !== v.turno?.paso && !this.primeraCarga) this.sonido.turno();
    this.primeraCarga = false;

    // Si el turno cambió, la elección a medias ya no vale.
    if (anterior?.turno?.paso !== v.turno?.paso) this.elegido.set(null);
    // Al recargar en mitad del turno, lo que ya había tocado sigue marcado.
    if (!this.elegido() && v.mi_previa && v.turno?.lado === v.mi_lado) this.elegido.set(v.mi_previa);
    this.vista.set(v);
  }

  /** La última jugada nueva, en grande en medio, con su sonido. */
  private mostrarJugada(v: VistaDraft, nuevos: string[]): void {
    let ultima: { lado: LadoDraft; tipo: 'ban' | 'pick'; e: EleccionDraft } | null = null;
    for (const lado of ['azul', 'rojo'] as const) {
      for (const tipo of ['bans', 'picks'] as const) {
        for (const e of v[lado][tipo]) {
          if (nuevos.includes(`${lado}-${e.paso}`) && (!ultima || e.paso > ultima.e.paso)) {
            ultima = { lado, tipo: tipo === 'bans' ? 'ban' : 'pick', e };
          }
        }
      }
    }
    if (!ultima) return;
    this.revelado.set({
      id: `${ultima.lado}-${ultima.e.paso}`, lado: ultima.lado, tipo: ultima.tipo,
      equipo: v.equipos[ultima.lado].nombre, campeon: this.campeon(ultima.e.clave), auto: ultima.e.auto,
    });
    if (ultima.tipo === 'ban') this.sonido.bloqueo(); else this.sonido.eleccion();
    if (this.quitarRevelado) clearTimeout(this.quitarRevelado);
    this.quitarRevelado = setTimeout(() => this.revelado.set(null), 1900);
  }

  // ── Huecos ─────────────────────────────────────────────────────────────────

  private huecosDe(v: VistaDraft, lado: LadoDraft): { bans: Hueco[]; picks: Hueco[] } {
    const t = v.estado === 'en_curso' ? v.turno : null;
    const recientes = this.recientes();
    const hacer = (tipo: 'ban' | 'pick', lista: EleccionDraft[]): Hueco[] =>
      Array.from({ length: 5 }, (_, i) => {
        const e = lista[i] ?? null;
        const activo = !!t && t.lado === lado && t.tipo === tipo && i === lista.length;
        return {
          lado, tipo, indice: i, eleccion: e,
          campeon: e?.clave ? this.campeon(e.clave) : null,
          activo,
          nuevo: !!e && recientes.has(`${lado}-${e.paso}`),
          jugador: tipo === 'pick' ? v.equipos[lado].jugadores[i] ?? null : null,
          rango: tipo === 'pick' ? rangoDe(v.equipos[lado].rangos?.[i]) : null,
        };
      });
    return { bans: hacer('ban', v[lado].bans), picks: hacer('pick', v[lado].picks) };
  }

  campeon(clave: string | null | undefined): CampeonPublico | null {
    if (!clave) return null;
    return this.porClave().get(clave) ?? { clave, nombre: clave };
  }

  // ── Jugar ──────────────────────────────────────────────────────────────────

  /** Si el arte ancho no carga, el retrato (una sola vez: si también falla, se queda vacío). */
  arteFallido(ev: Event, retrato: string | null | undefined): void {
    const img = ev.target as HTMLImageElement;
    if (retrato && !img.dataset['alterna']) { img.dataset['alterna'] = '1'; img.src = retrato; }
  }

  /** Buscar por nombre es buscar en TODOS: el filtro de rol se suelta en cuanto se escribe. */
  buscar(texto: string): void {
    this.busqueda.set(texto);
    if (texto.trim()) this.rol.set('');
  }

  elegir(c: CampeonPublico): void {
    if (!this.miTurno() || this.ocupados().has(c.clave)) return;
    const nuevo = this.elegido() === c.clave ? null : c.clave;
    this.elegido.set(nuevo);
    // Encontrado lo que se buscaba, la rejilla vuelve a enseñarlos todos.
    this.busqueda.set('');
    // Se avisa al servidor: si el turno vence sin pulsar «Bloquear»/«Elegir», se aplica este.
    // Si falla no pasa nada visible: el clic en el botón sigue funcionando igual.
    if (this.sesion) this.api.marcarDraft(this.slug, this.sesion, this.idDraft, nuevo).catch(() => undefined);
  }

  async confirmar(): Promise<void> {
    const clave = this.elegido();
    if (!clave || !this.sesion || this.enviando()) return;
    this.enviando.set(true);
    try {
      this.aplicar(await this.api.accionDraft(this.slug, this.sesion, this.idDraft, clave));
      this.elegido.set(null);
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos registrar la jugada.');
      this.programar(0);
    } finally {
      this.enviando.set(false);
    }
  }

  async listo(estar = true): Promise<void> {
    if (!this.sesion || this.enviando()) return;
    this.enviando.set(true);
    try {
      this.aplicar(await this.api.listoDraft(this.slug, this.sesion, this.idDraft, estar));
      this.programar(SONDEO_MS);
    } catch (err: unknown) {
      this.error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos marcarte como listo.');
    } finally {
      this.enviando.set(false);
    }
  }

  estoyListo(): boolean {
    const v = this.vista();
    if (!v || !v.mi_lado) return false;
    return v.mi_lado === 'azul' ? v.listo_azul : v.listo_rojo;
  }

  async copiarEnlace(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href.split('#')[0]);
      this.aviso.set('Enlace copiado: compártelo para que vean el draft en vivo.');
      setTimeout(() => this.aviso.set(null), 2500);
    } catch {
      this.aviso.set(location.href);
    }
  }
}

function rangoDe(valor: string | null | undefined): { icono: string; texto: string } | null {
  const r = leerRango(valor);
  return r ? { icono: urlEmblema(r.nivel.icono), texto: String(valor) } : null;
}

function normalizar(t: string): string {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
