import {
  ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, OnDestroy, PLATFORM_ID,
  computed, effect, inject, input, signal, viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

import { ErrorCapitan, EventoPublicoService, MensajeChat } from '../../../core/services/evento-publico.service';

/** Una conversación del capitán: la general (`id` null) o la de un enfrentamiento. */
export interface ConversacionChat {
  id: number | null;
  titulo: string;
  sub: string;
  /** El último id de mensaje que hay en el servidor (de `/yo.json`). */
  ultimo: number;
  /** El partido ya se cerró: se lee, pero va al final. */
  cerrada: boolean;
}

/** Mientras el chat está a la vista, cada cuánto se pregunta por mensajes nuevos. */
const SONDEO_MS = 3_000;
/** Desde este ancho el chat es una columna fija al lado de los partidos y no una hoja. */
const ANCHO_COLUMNA = '(min-width: 1100px)';
/** Dos mensajes seguidos del mismo autor en menos de esto van juntos, sin repetir el nombre. */
const JUNTOS_MS = 5 * 60_000;

/**
 * El chat del espacio del capitán (2026-12-15).
 *
 * Dos formas según el ancho, la misma lógica:
 *
 * · **Móvil:** un botón flotante con el aviso de «sin leer» que abre una hoja a pantalla
 *   completa. La hoja mide lo que mide el `visualViewport`, no `100vh`: cuando sube el teclado el
 *   campo de escribir tiene que quedar encima de él, y en iOS `100vh` no se entera del teclado.
 * · **Escritorio (≥ 1100 px):** una columna fija a la derecha, siempre abierta, con los partidos a
 *   su izquierda: se reporta un marcador sin cerrar la conversación.
 *
 * Es en vivo por consulta corta (cada 3 s y solo con el chat a la vista); cerrado, los avisos los
 * trae `/yo.json`, que el espacio ya refresca cada 15 s. Lo leído se apunta por conversación en
 * `localStorage`: no es una credencial, y así el aviso no vuelve a encenderse al recargar.
 */
@Component({
  selector: 'ev-chat-capitan',
  templateUrl: './chat.html',
  styleUrl: './chat.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.chat--columna]': 'columna()',
    '[class.chat--abierto]': 'abierto()',
    '(document:keydown.escape)': 'cerrarSiHoja()',
  },
})
export class ChatCapitan implements OnDestroy {
  private readonly api = inject(EventoPublicoService);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly slug = input.required<string>();
  readonly sesion = input.required<string>();
  readonly conversaciones = input.required<ConversacionChat[]>();

  private readonly lista = viewChild<ElementRef<HTMLElement>>('lista');
  private readonly campo = viewChild<ElementRef<HTMLTextAreaElement>>('campo');

  /** Hoja abierta (móvil). En columna el chat siempre se ve. */
  readonly abierto = signal(false);
  readonly columna = signal(false);
  readonly actual = signal<number | null>(null);
  readonly texto = signal('');
  readonly enviando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargando = signal(false);

  private readonly _mensajes = signal<Record<string, MensajeChat[]>>({});
  private readonly _puede = signal<Record<string, boolean>>({});
  private readonly _leidos = signal<Record<string, number>>({});

  readonly visible = computed(() => this.columna() || this.abierto());

  readonly conversacion = computed<ConversacionChat | null>(() =>
    this.conversaciones().find((c) => c.id === this.actual()) ?? this.conversaciones()[0] ?? null);

  readonly mensajes = computed(() => this._mensajes()[clave(this.conversacion()?.id ?? null)] ?? []);

  /** Los mensajes con lo que la pantalla necesita para agruparlos. */
  readonly filas = computed(() => {
    const ms = this.mensajes();
    return ms.map((m, i) => {
      const prev = ms[i - 1];
      const junto = !!prev && prev.autor === m.autor && prev.mio === m.mio
        && Date.parse(m.fecha) - Date.parse(prev.fecha) < JUNTOS_MS;
      return { m, junto, hora: hora(m.fecha) };
    });
  });

  readonly puedeEscribir = computed(() => this._puede()[clave(this.conversacion()?.id ?? null)] !== false);

  /** Conversaciones con algo sin leer. */
  readonly sinLeer = computed(() => {
    const leidos = this._leidos();
    return new Set(this.conversaciones()
      .filter((c) => c.ultimo > (leidos[clave(c.id)] ?? 0))
      .map((c) => clave(c.id)));
  });
  readonly totalSinLeer = computed(() => this.sinLeer().size);

  /** Lo usa también la tarjeta del partido, que puede preguntar antes de que lleguen las entradas. */
  hayNuevo(c: ConversacionChat): boolean {
    return c.ultimo > (this._leidos()[clave(c.id)] ?? 0);
  }

  private sondeo: ReturnType<typeof setTimeout> | null = null;
  private medio: MediaQueryList | null = null;
  private readonly alCambiarAncho = () => this.columna.set(!!this.medio?.matches);
  private readonly alCambiarViewport = () => this.medirViewport();
  private readonly alVolver = () => {
    if (this.doc.visibilityState === 'visible' && this.visible()) void this.traerNuevos();
  };

  constructor() {
    if (!this.esNavegador) return;
    const w = this.doc.defaultView!;
    this.medio = w.matchMedia(ANCHO_COLUMNA);
    this.columna.set(this.medio.matches);
    this.medio.addEventListener('change', this.alCambiarAncho);
    w.visualViewport?.addEventListener('resize', this.alCambiarViewport);
    w.visualViewport?.addEventListener('scroll', this.alCambiarViewport);
    this.doc.addEventListener('visibilitychange', this.alVolver);

    // Lo leído, de este torneo.
    effect(() => {
      try {
        this._leidos.set(JSON.parse(localStorage.getItem(this.claveLeidos()) || '{}'));
      } catch {
        this._leidos.set({});
      }
    });

    // Con el chat a la vista: carga la conversación al cambiar y la mantiene al día.
    effect(() => {
      const visible = this.visible();
      const c = this.conversacion();
      if (this.sondeo) clearTimeout(this.sondeo);
      if (!visible || !c) return;
      void this.cargarConversacion(c.id);
    });

    // Lo que se ve, se da por leído.
    effect(() => {
      const c = this.conversacion();
      const ms = this.mensajes();
      if (!this.visible() || !c) return;
      const ultimo = Math.max(c.ultimo, ms.length ? ms[ms.length - 1].id : 0);
      this.marcarLeido(c.id, ultimo);
    });

    // La hoja del móvil bloquea el desplazamiento de la página de detrás.
    effect(() => {
      const bloquear = this.abierto() && !this.columna();
      this.doc.body.style.overflow = bloquear ? 'hidden' : '';
      if (bloquear) this.medirViewport();
    });
  }

  ngOnDestroy(): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    this.medio?.removeEventListener('change', this.alCambiarAncho);
    const vv = this.doc.defaultView?.visualViewport;
    vv?.removeEventListener('resize', this.alCambiarViewport);
    vv?.removeEventListener('scroll', this.alCambiarViewport);
    this.doc.removeEventListener('visibilitychange', this.alVolver);
    this.doc.body.style.overflow = '';
  }

  /** Abre una conversación: desde el botón flotante (general) o desde la tarjeta de un partido. */
  abrir(id: number | null = null): void {
    this.actual.set(id);
    this.error.set(null);
    if (!this.columna()) this.abierto.set(true);
    // En el móvil el teclado se abre con el foco; esperar a que la hoja exista.
    setTimeout(() => {
      if (this.columna()) this.campo()?.nativeElement.focus({ preventScroll: true });
      this.alFinal(true);
    }, 60);
  }

  cerrar(): void {
    this.abierto.set(false);
  }

  cerrarSiHoja(): void {
    if (this.abierto() && !this.columna()) this.cerrar();
  }

  elegir(id: number | null): void {
    this.actual.set(id);
    this.error.set(null);
    setTimeout(() => {
      this.alFinal(true);
      // En la fila horizontal, la pestaña elegida (la de «Chat con…» de una tarjeta) a la vista.
      this.doc.querySelector(`.pestana[data-conv="${id ?? 'general'}"]`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }, 30);
  }

  /** «vs RayoSur» → «RayoSur»: en la pestaña ya lo dice la marca «vs». */
  tituloCorto(c: ConversacionChat): string {
    return c.id === null ? c.titulo : c.titulo.replace(/^vs\s+/, '');
  }

  /**
   * La rueda del ratón sobre la fila de pestañas la desplaza en horizontal. Sin esto, en un PC sin
   * trackpad las conversaciones que no caben son inalcanzables (la barra va oculta). En columna
   * (pestañas en vertical) el desplazamiento normal ya sirve y esto no hace nada.
   */
  alRodar(ev: WheelEvent, fila: HTMLElement): void {
    const horizontal = fila.scrollWidth > fila.clientWidth + 1 && fila.scrollHeight <= fila.clientHeight + 1;
    if (!horizontal || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
    ev.preventDefault();
    fila.scrollLeft += ev.deltaY;
  }

  alTeclear(ev: KeyboardEvent): void {
    // Enter envía; Shift+Enter es un salto de línea. En el móvil el botón de enviar es el grande.
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      void this.enviar();
    }
  }

  alEscribir(valor: string, el: HTMLTextAreaElement): void {
    this.texto.set(valor);
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }

  async enviar(): Promise<void> {
    const texto = this.texto().trim();
    const c = this.conversacion();
    if (!texto || this.enviando() || !c) return;
    this.enviando.set(true);
    this.error.set(null);
    try {
      const m = await this.api.escribirChat(this.slug(), this.sesion(), c.id, texto);
      this.agregar(c.id, [m]);
      this.texto.set('');
      const el = this.campo()?.nativeElement;
      if (el) { el.value = ''; el.style.height = 'auto'; }
      this.alFinal(true);
    } catch (err: unknown) {
      this.error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos enviar el mensaje.');
    } finally {
      this.enviando.set(false);
    }
  }

  // ── Datos ─────────────────────────────────────────────────────────────────

  private async cargarConversacion(id: number | null): Promise<void> {
    const k = clave(id);
    if (!this._mensajes()[k]) {
      this.cargando.set(true);
      try {
        const r = await this.api.leerChat(this.slug(), this.sesion(), id, null);
        this._mensajes.update((m) => ({ ...m, [k]: r.mensajes }));
        this._puede.update((p) => ({ ...p, [k]: r.puede_escribir }));
        this.alFinal(true);
      } catch (err: unknown) {
        this.error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos cargar el chat.');
      } finally {
        this.cargando.set(false);
      }
    } else {
      await this.traerNuevos();
    }
    this.programar();
  }

  private programar(): void {
    if (this.sondeo) clearTimeout(this.sondeo);
    this.sondeo = setTimeout(async () => {
      if (this.visible() && this.doc.visibilityState === 'visible') await this.traerNuevos();
      if (this.visible()) this.programar();
    }, SONDEO_MS);
  }

  private async traerNuevos(): Promise<void> {
    const c = this.conversacion();
    if (!c) return;
    const actuales = this._mensajes()[clave(c.id)];
    if (!actuales) return;
    const despues = actuales.length ? actuales[actuales.length - 1].id : null;
    try {
      const r = await this.api.leerChat(this.slug(), this.sesion(), c.id, despues);
      this._puede.update((p) => ({ ...p, [clave(c.id)]: r.puede_escribir }));
      if (r.mensajes.length) {
        const cerca = this.cercaDelFinal();
        this.agregar(c.id, r.mensajes);
        if (cerca) this.alFinal(false);
      }
    } catch {
      // La siguiente vuelta lo intenta otra vez; lo que hay en pantalla sigue valiendo.
    }
  }

  private agregar(id: number | null, nuevos: MensajeChat[]): void {
    const k = clave(id);
    this._mensajes.update((todo) => {
      const antes = todo[k] ?? [];
      const vistos = new Set(antes.map((m) => m.id));
      return { ...todo, [k]: [...antes, ...nuevos.filter((m) => !vistos.has(m.id))] };
    });
  }

  private marcarLeido(id: number | null, ultimo: number): void {
    const k = clave(id);
    if ((this._leidos()[k] ?? 0) >= ultimo) return;
    const nuevos = { ...this._leidos(), [k]: ultimo };
    this._leidos.set(nuevos);
    try {
      localStorage.setItem(this.claveLeidos(), JSON.stringify(nuevos));
    } catch {
      /* sin almacenamiento: el aviso vuelve al recargar, nada más */
    }
  }

  private claveLeidos(): string {
    return `eventos_chat_leido_${this.slug()}`;
  }

  // ── Pantalla ──────────────────────────────────────────────────────────────

  private cercaDelFinal(): boolean {
    const el = this.lista()?.nativeElement;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  private alFinal(instantaneo: boolean): void {
    setTimeout(() => {
      const el = this.lista()?.nativeElement;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: instantaneo ? 'auto' : 'smooth' });
    }, 0);
  }

  /** La hoja mide lo que deja el teclado (visualViewport), no `100vh`. */
  private medirViewport(): void {
    const vv = this.doc.defaultView?.visualViewport;
    const raiz = this.doc.documentElement;
    if (!vv) return;
    raiz.style.setProperty('--chat-alto', `${vv.height}px`);
    raiz.style.setProperty('--chat-arriba', `${vv.offsetTop}px`);
    if (this.abierto()) this.alFinal(true);
  }
}

function clave(id: number | null): string {
  return id === null ? 'general' : String(id);
}

/** La hora del mensaje en la zona del torneo, como el resto del espacio. */
function hora(valor: string): string {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('es-CO', {
    hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
  }).format(d);
}
