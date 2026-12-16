import {
  ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, OnDestroy, PLATFORM_ID,
  computed, inject, signal, viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';

import {
  CampoFormulario, ErrorCapitan, EspacioCapitan, EventoPublicoService, PartidoDelCapitan,
} from '../../core/services/evento-publico.service';
import { pintarIdentidad, plantillaDe } from '../evento/plantillas';
import { ChatCapitan, ConversacionChat } from './chat/chat';
import { avatarDe } from '../evento/cuadro';
import { srcDe } from '../../core/contenido/contenido';

/**
 * El espacio del capitán: `/e/:slug/yo`.
 *
 * Es la otra mitad del portal y no se parece a la primera. `/e/:slug` es un cartel que se mira;
 * esto es una herramienta que se usa de pie, con el móvil en una mano, en medio de un torneo. La
 * dirección de arte es la misma (los tokens `--ev-*` de la plantilla del evento) pero el reparto
 * cambia: aquí manda lo que hay que hacer ahora.
 *
 * ## Cómo entra
 *
 * El organizador le manda un enlace con el token en el **fragmento** (`#c=…`). El fragmento no
 * viaja al servidor nunca: no queda en los logs de acceso de Caddy ni se filtra por `Referer` al
 * primer enlace que pulse dentro —que es justo el del lobby, en el servidor de otro—.
 *
 * Al entrar se canjea por una sesión de 12 h, **se borra de la URL** (`replaceState`) y se guarda
 * en `sessionStorage`:
 *
 * · No en `localStorage`: el torneo se juega en portátiles prestados y en el PC de un café
 *   internet, y una sesión que sobrevive al cierre del navegador en una máquina ajena es un
 *   problema que no hace falta tener.
 * · Y no hace falta más: el enlace vive en su WhatsApp, así que volver a entrar es volver a
 *   pulsarlo.
 */
/** Cada cuánto se pone al día el espacio del jugador con la pestaña a la vista. */
const REFRESCO_MS = 15_000;

@Component({
  selector: 'ev-capitan',
  imports: [RouterLink, NgTemplateOutlet, ChatCapitan],
  templateUrl: './capitan.html',
  styleUrl: './capitan.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.con-chat]': 'conversaciones().length > 0' },
})
export class EspacioDelCapitan implements OnDestroy {
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(EventoPublicoService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly slug = this.ruta.snapshot.paramMap.get('slug') ?? '';
  private sesion = '';

  private readonly _espacio = signal<EspacioCapitan | null>(null);
  private readonly _cargando = signal(true);
  private readonly _error = signal<string | null>(null);
  private readonly _sinSesion = signal(false);
  private readonly _trabajando = signal<number | null>(null);
  private readonly _aviso = signal<string | null>(null);

  readonly espacio = this._espacio.asReadonly();
  readonly cargando = this._cargando.asReadonly();
  readonly error = this._error.asReadonly();
  readonly sinSesion = this._sinSesion.asReadonly();

  // «Perdí mi enlace»
  readonly correoRecuperar = signal('');
  private readonly _recuperando = signal(false);
  private readonly _avisoRecuperar = signal<string | null>(null);
  readonly recuperando = this._recuperando.asReadonly();
  readonly avisoRecuperar = this._avisoRecuperar.asReadonly();

  async recuperarEnlace(): Promise<void> {
    this._recuperando.set(true);
    this._avisoRecuperar.set(null);
    try {
      this._avisoRecuperar.set(await this.api.recuperarEnlace(this.slug, this.correoRecuperar().trim()));
    } catch (err: unknown) {
      this._avisoRecuperar.set((err as Error).message);
    } finally {
      this._recuperando.set(false);
    }
  }
  readonly trabajando = this._trabajando.asReadonly();
  readonly aviso = this._aviso.asReadonly();

  readonly evento = computed(() => this._espacio()?.evento ?? null);
  readonly yo = computed(() => this._espacio()?.yo ?? null);

  /**
   * Los partidos, **con el de ahora primero**.
   *
   * Lo que el capitán abre esta página para hacer es una sola cosa: lo que le toca. Un orden
   * cronológico dejaría arriba los tres partidos que ya jugó y el botón que importa debajo del
   * pliegue, que en un móvil es no existir.
   */
  readonly partidos = computed<PartidoDelCapitan[]>(() => {
    const lista = [...(this._espacio()?.partidos ?? [])];
    const peso = (p: PartidoDelCapitan): number => {
      if (p.puede_confirmar) return 0;
      if (p.puede_reportar) return 1;
      if (p.espera_al_rival) return 2;
      if (!p.cerrado) return 3;
      return 4;
    };
    return lista.sort((a, b) => peso(a) - peso(b));
  });

  /**
   * Cuántos piden algo AHORA.
   *
   * Lo ya reportado no cuenta aunque siga aceptando otro reporte: corregir el propio es un
   * camino previsto, no una tarea pendiente, y contarlo dejaría el aviso encendido para siempre.
   */
  readonly pendientes = computed(() =>
    this.partidos().filter((p) => p.puede_confirmar || (p.puede_reportar && !p.espera_al_rival))
      .length);

  readonly cerrados = computed(() => this.partidos().filter((p) => p.cerrado));

  // ── Chat (2026-12-15) ──────────────────────────────────────────────────────

  private readonly chat = viewChild(ChatCapitan);
  /** La sesión, para el chat (que la necesita en sus propias peticiones). */
  readonly sesionActual = signal('');

  /**
   * Las conversaciones: el general (si está dentro del torneo) y una por enfrentamiento con rival
   * definido, en el mismo orden que los partidos (lo que toca primero) y las cerradas al final.
   */
  readonly conversaciones = computed<ConversacionChat[]>(() => {
    const e = this._espacio();
    if (!e?.chat) return [];
    const lista: ConversacionChat[] = [];
    if (e.chat.general !== null) {
      lista.push({ id: null, titulo: 'General', sub: 'Todos los jugadores del torneo y la organización', ultimo: e.chat.general, cerrada: false });
    }
    const con = this.partidos().filter((p) => p.rival_definido && e.chat!.partidos[p.id_partido] !== undefined);
    for (const p of [...con.filter((x) => !x.cerrado), ...con.filter((x) => x.cerrado)]) {
      lista.push({
        id: p.id_partido,
        titulo: `vs ${p.rival}`,
        sub: `Solo tú y ${p.rival} · ${p.fase} · ${p.nombre_ronda}`,
        ultimo: e.chat.partidos[p.id_partido] ?? 0,
        cerrada: p.cerrado,
      });
    }
    return lista;
  });

  tieneChat(p: PartidoDelCapitan): boolean {
    return this.conversaciones().some((c) => c.id === p.id_partido);
  }

  abrirChat(p: PartidoDelCapitan): void {
    this.chat()?.abrir(p.id_partido);
  }

  chatNuevo(p: PartidoDelCapitan): boolean {
    const c = this.conversaciones().find((x) => x.id === p.id_partido);
    return !!c && !!this.chat()?.hayNuevo(c);
  }

  /** Lo que escribió en el formulario, con la etiqueta que vio y no la clave. */
  readonly misRespuestas = computed(() => {
    const e = this._espacio();
    if (!e) return [];
    return e.formulario
      .filter((c: CampoFormulario) => !c.por_jugador)
      .map((c) => ({ etiqueta: c.etiqueta, valor: textoDe(e.yo.datos[c.clave]) }))
      .filter((r) => r.valor !== '');
  });

  readonly camposDeJugador = computed(() =>
    (this._espacio()?.formulario ?? []).filter((c) => c.por_jugador));

  // ── Reportar ───────────────────────────────────────────────────────────────
  //
  // El formulario de reporte se abre **dentro de la tarjeta del partido**, por lo mismo que el
  // panel pide el motivo de un rechazo pegado a su fila: en un cuadro de varios partidos, un
  // formulario flotante tapa el nombre del rival al que se le está poniendo el marcador.

  private readonly _reportando = signal<number | null>(null);
  private readonly _mio = signal(0);
  private readonly _suyo = signal(0);

  readonly reportando = this._reportando.asReadonly();
  readonly mio = this._mio.asReadonly();
  readonly suyo = this._suyo.asReadonly();

  abrirReporte(p: PartidoDelCapitan): void {
    this._reportando.set(p.id_partido);
    this._mio.set(p.mi_marcador || 0);
    this._suyo.set(p.su_marcador || 0);
    this._aviso.set(null);
    this._error.set(null);
  }

  cerrarReporte(): void {
    this._reportando.set(null);
  }

  /** El tope de partidas que se pueden haber jugado. En un Bo3, 2 ganadas como mucho. */
  tope(p: PartidoDelCapitan): number {
    return Math.max(1, Math.floor(Number(p.mejor_de) / 2) + 1);
  }

  sumar(cual: 'mio' | 'suyo', delta: number, p: PartidoDelCapitan): void {
    const señal = cual === 'mio' ? this._mio : this._suyo;
    const tope = this.tope(p);
    señal.set(Math.max(0, Math.min(tope, señal() + delta)));
  }

  async enviarReporte(p: PartidoDelCapitan): Promise<void> {
    if (this._trabajando() !== null) return;
    this._trabajando.set(p.id_partido);
    this._error.set(null);
    try {
      // La traducción a lados del partido se hace aquí, con `soy_a`, que es un lado y no un id.
      const a = p.soy_a ? this._mio() : this._suyo();
      const b = p.soy_a ? this._suyo() : this._mio();
      const r = await this.api.reportar(this.slug, this.sesion, p.id_partido, a, b);
      this._espacio.set(r.espacio);
      this._reportando.set(null);
      this._aviso.set(
        r.espacio.partidos.find((x) => x.id_partido === p.id_partido)?.cerrado
          ? 'Resultado guardado.'
          : 'Resultado enviado. Falta que lo confirme tu rival.',
      );
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos guardar el resultado.');
    } finally {
      this._trabajando.set(null);
    }
  }

  async responder(p: PartidoDelCapitan, acepta: boolean): Promise<void> {
    if (this._trabajando() !== null) return;
    this._trabajando.set(p.id_partido);
    this._error.set(null);
    try {
      const r = await this.api.confirmar(this.slug, this.sesion, p.id_partido, acepta);
      this._espacio.set(r.espacio);
      this._aviso.set(acepta
        ? 'Confirmado. El partido queda cerrado.'
        : 'Lo marcamos como disputado: lo resuelve el organizador.');
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos registrar tu respuesta.');
    } finally {
      this._trabajando.set(null);
    }
  }

  // ── Campeones y draft (2026-12-13) ─────────────────────────────────────────

  readonly esAleatorio = computed(() => this._espacio()?.evento.seleccion_campeon === 'aleatorio');
  readonly esDraft = computed(() => this._espacio()?.evento.seleccion_campeon === 'draft');
  /** Valorant con veto de mapas: hay sala de veto por partido. */
  readonly esVeto = computed(() => this._espacio()?.evento.mapa_modo === 'veto');
  readonly esValorant = computed(() => this._espacio()?.evento.juego === 'VALORANT');
  readonly esEquipo = computed(() => this._espacio()?.evento.tipo_participante === 'equipo');
  readonly eleccionLibre = computed(() => ['eleccion', 'libre'].includes(this._espacio()?.evento.seleccion_campeon ?? ''));
  /** El juego recién sorteado, para que la tarjeta entre con su animación una sola vez. */
  readonly recienSorteado = signal<string | null>(null);

  /** El juego cuyo campeón falta: el primero sin campeón. */
  juegoDeSorteo(p: PartidoDelCapitan): number {
    const hechos = new Set((p.campeones ?? []).map((c) => c.numero));
    for (let n = 1; n <= p.mejor_de; n += 1) if (!hechos.has(n)) return n;
    return p.mejor_de;
  }

  /**
   * Entra a la sala de sorteo del juego que toca, en ESTA pestaña (la sesión es de la pestaña).
   * El campeón ya no se sortea aquí: sale en la sala cuando los dos jugadores están listos.
   */
  async sortear(p: PartidoDelCapitan): Promise<void> {
    if (this._trabajando() !== null) return;
    this._trabajando.set(p.id_partido);
    this._error.set(null);
    try {
      const r = await this.api.abrirSorteo(this.slug, this.sesion, p.id_partido, this.juegoDeSorteo(p));
      await this.router.navigate(['/e', this.slug, 'sorteo', r.id_sorteo]);
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos abrir el sorteo.');
    } finally {
      this._trabajando.set(null);
    }
  }

  /** El juego de la serie cuyo draft toca: el siguiente a los ya terminados. */
  juegoDeDraft(p: PartidoDelCapitan): number {
    const hechos = (p.drafts ?? []).filter((d) => d.estado === 'terminado').length;
    return Math.min(p.mejor_de, hechos + 1);
  }

  /**
   * La sala se abre en ESTA pestaña: la sesión del capitán vive en `sessionStorage`, que es de
   * la pestaña, y en otra la sala no sabría que es capitán.
   */
  async entrarAlDraft(p: PartidoDelCapitan): Promise<void> {
    if (this._trabajando() !== null) return;
    this._trabajando.set(p.id_partido);
    this._error.set(null);
    try {
      const r = await this.api.abrirDraft(this.slug, this.sesion, p.id_partido, this.juegoDeDraft(p));
      await this.router.navigate(['/e', this.slug, 'draft', r.id_draft]);
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos abrir la sala de draft.');
    } finally {
      this._trabajando.set(null);
    }
  }

  /** La sala de veto de la serie (Valorant): se abre en esta pestaña, como la del draft. */
  readonly abriendoVeto = signal<number | null>(null);
  async entrarAlVeto(p: PartidoDelCapitan): Promise<void> {
    if (this._trabajando() !== null) return;
    this._trabajando.set(p.id_partido);
    this.abriendoVeto.set(p.id_partido);
    this._error.set(null);
    try {
      const r = p.veto ? { id_veto: p.veto.id_veto } : await this.api.abrirVeto(this.slug, this.sesion, p.id_partido);
      await this.router.navigate(['/e', this.slug, 'veto', r.id_veto]);
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos abrir la sala de veto.');
    } finally {
      this.abriendoVeto.set(null);
      this._trabajando.set(null);
    }
  }

  // ── Reclamar un resultado ───────────────────────────────────────────────────

  readonly reclamando = signal<number | null>(null);
  readonly textoReclamo = signal('');
  readonly miReal = signal('');
  readonly suReal = signal('');
  readonly fotos = signal<File[]>([]);

  abrirReclamo(p: PartidoDelCapitan): void {
    this.reclamando.set(p.id_partido);
    this.textoReclamo.set('');
    this.miReal.set('');
    this.suReal.set('');
    this.fotos.set([]);
    this._aviso.set(null);
    this._error.set(null);
  }

  elegirFotos(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const nuevas = Array.from(input.files ?? []);
    input.value = '';
    const grandes = nuevas.filter((f) => f.size > 5 * 1024 * 1024);
    if (grandes.length) this._error.set(`${grandes[0].name} pesa más de 5 MB.`);
    this.fotos.set([...this.fotos(), ...nuevas.filter((f) => f.size <= 5 * 1024 * 1024)].slice(0, 3));
  }

  quitarFoto(i: number): void {
    this.fotos.set(this.fotos().filter((_, j) => j !== i));
  }

  async enviarReclamo(p: PartidoDelCapitan): Promise<void> {
    if (this._trabajando() !== null) return;
    const texto = this.textoReclamo().trim();
    if (texto.length < 10) { this._error.set('Cuenta qué pasó con un poco más de detalle (10 caracteres o más).'); return; }
    if (!this.fotos().length) { this._error.set('Adjunta al menos una captura: sin evidencia el organizador no puede decidir.'); return; }
    const num = (v: string): number | null => (v === '' || v === null ? null : Math.max(0, Math.min(9, Number(v) || 0)));
    this._trabajando.set(p.id_partido);
    this._error.set(null);
    try {
      const r = await this.api.reclamar(this.slug, this.sesion, p.id_partido, {
        texto, mi_marcador: num(this.miReal()), su_marcador: num(this.suReal()), imagenes: this.fotos(),
      });
      this._espacio.set(r.espacio);
      this.reclamando.set(null);
      this._aviso.set('Reclamo enviado. El organizador lo revisa y la respuesta te aparece aquí.');
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos enviar el reclamo.');
    } finally {
      this._trabajando.set(null);
    }
  }

  // ── Textos ─────────────────────────────────────────────────────────────────
  //
  // La zona del evento, otra vez: el backend manda un INSTANTE y formatearlo en la zona del
  // visitante correría el torneo para quien lo mire desde otro país. Misma regla que el portal.

  private readonly ZONA = 'America/Bogota';

  private enZona(valor: string | null | undefined, opciones: Intl.DateTimeFormatOptions): string {
    if (!valor) return '';
    const d = new Date(valor);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('es-CO', { ...opciones, timeZone: this.ZONA }).format(d);
  }

  cuando(p: PartidoDelCapitan): string {
    const texto = this.enZona(p.programado_en, {
      weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
    });
    return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : '';
  }

  readonly cuandoEmpieza = computed(() => {
    const texto = this.enZona(this.evento()?.fecha_inicio, {
      weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
    });
    return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : '';
  });

  readonly donde = computed(() => {
    const e = this.evento();
    if (!e) return '';
    if (e.presencia === 'virtual') return 'En línea';
    return [e.lugar, e.ciudad].filter(Boolean).join(', ') || 'Presencial';
  });

  /** Qué pasa con este partido, en una frase, para quien no está leyendo los botones. */
  quePasa(p: PartidoDelCapitan): string {
    if (p.estado === 'bye') return 'Pasas directo: esta ronda no se juega.';
    if (p.estado === 'en_disputa') return 'En revisión: tu rival y tú reportaron cosas distintas.';
    if (p.gane) return 'Ganaste.';
    if (p.perdi) return 'Perdiste.';
    if (p.cerrado) return 'Cerrado.';
    if (p.puede_confirmar) return 'Tu rival ya reportó. Dinos si está bien.';
    if (p.espera_al_rival) return 'Esperando a que tu rival lo confirme.';
    if (!p.rival_definido) return 'Todavía no se sabe contra quién juegas.';
    if (p.puede_reportar) return 'Cuando terminen, escribe el resultado.';
    return 'El resultado lo escribe el organizador.';
  }

  estadoChip(p: PartidoDelCapitan): string {
    if (p.estado === 'bye') return 'Pase directo';
    if (p.estado === 'en_disputa') return 'En revisión';
    if (p.gane) return 'Ganado';
    if (p.perdi) return 'Perdido';
    if (p.cerrado) return 'Cerrado';
    if (p.puede_confirmar) return 'Te toca';
    if (p.espera_al_rival) return 'Enviado';
    return 'Por jugar';
  }

  valorDe(datos: Record<string, unknown>, clave: string): string {
    return textoDe(datos[clave]);
  }

  // ── Entrada ────────────────────────────────────────────────────────────────

  private alCambiarElHash: (() => void) | null = null;
  private refresco: ReturnType<typeof setInterval> | null = null;
  /** Al volver a la pestaña (el jugador estaba en el juego), se pone al día en el acto. */
  private readonly alVolver = () => {
    if (this.doc.visibilityState === 'visible') void this.refrescar();
  };

  constructor() {
    if (this.esNavegador) {
      void this.arrancar();
      /*
       * Un enlace nuevo con la página YA abierta solo cambia el fragmento, así que Angular no
       * vuelve a crear el componente y el token se quedaría sin canjear. Pasa de verdad: el
       * organizador regenera el enlace, lo manda, y el capitán lo pulsa desde el mismo WhatsApp
       * con la pestaña abierta detrás.
       */
      this.alCambiarElHash = () => {
        const token = this.tokenDelFragmento();
        if (token) void this.canjear(token);
      };
      this.doc.defaultView?.addEventListener('hashchange', this.alCambiarElHash);
      // Sin esto, el «¿Es así?» del rival solo aparecía al recargar a mano (2026-12-11).
      this.refresco = setInterval(() => void this.refrescar(), REFRESCO_MS);
      this.doc.addEventListener('visibilitychange', this.alVolver);
    } else {
      // En el servidor no se hace nada: aquí no hay nada público que prerrenderizar, y la
      // sesión vive en el navegador.
      this._cargando.set(false);
    }
  }

  ngOnDestroy(): void {
    if (this.refresco) clearInterval(this.refresco);
    this.doc.removeEventListener('visibilitychange', this.alVolver);
    if (this.alCambiarElHash) {
      this.doc.defaultView?.removeEventListener('hashchange', this.alCambiarElHash);
    }
    this.doc.body.removeAttribute('data-ev-claro');
  }

  private clave(): string {
    return `eventos_capitan_${this.slug}`;
  }

  private async arrancar(): Promise<void> {
    const delEnlace = this.tokenDelFragmento();
    if (delEnlace) {
      await this.canjear(delEnlace);
      return;
    }

    const guardada = sessionStorage.getItem(this.clave());
    if (!guardada) {
      this._sinSesion.set(true);
      this._cargando.set(false);
      return;
    }
    this.sesion = guardada;
    this.sesionActual.set(guardada);
    await this.cargar();
  }

  /** El token viaja en `#c=…`. Se saca y **se borra de la barra de direcciones**. */
  private tokenDelFragmento(): string | null {
    const hash = this.doc.defaultView?.location.hash ?? '';
    const m = /[#&]c=([^&]+)/.exec(hash);
    if (!m) return null;
    const limpio = this.doc.defaultView!.location.pathname;
    this.doc.defaultView!.history.replaceState({}, '', limpio);
    return decodeURIComponent(m[1]);
  }

  private async canjear(token: string): Promise<void> {
    try {
      const r = await this.api.entrarComoCapitan(this.slug, token);
      this.sesion = r.sesion;
      this.sesionActual.set(r.sesion);
      sessionStorage.setItem(this.clave(), r.sesion);
      this.aplicar(r.espacio);
    } catch (err: unknown) {
      this._error.set(err instanceof ErrorCapitan
        ? err.message
        : 'Ese enlace no sirve. Pídele al organizador que te mande uno nuevo.');
    } finally {
      this._cargando.set(false);
    }
  }

  private async cargar(): Promise<void> {
    try {
      this.aplicar(await this.api.miEspacio(this.slug, this.sesion));
    } catch (err: unknown) {
      const code = err instanceof ErrorCapitan ? err.code : null;
      if (code === 'SESION_EXPIRADA' || code === 'SESION_NO_VALIDA' || code === 'SIN_SESION') {
        // La sesión caducó. No es un error que haya que explicar con palabras técnicas: lo que
        // tiene que hacer es volver a pulsar el enlace que ya tiene.
        sessionStorage.removeItem(this.clave());
        this._sinSesion.set(true);
      } else {
        this._error.set(err instanceof ErrorCapitan ? err.message : 'No pudimos cargar tu espacio.');
      }
    } finally {
      this._cargando.set(false);
    }
  }

  /**
   * Recarga en silencio: sin «cargando» y sin pisar un error de red sobre lo que ya está en
   * pantalla. No corre con la pestaña oculta, sin sesión, mientras se envía algo ni con el
   * marcador abierto (el jugador está escribiendo).
   */
  private async refrescar(): Promise<void> {
    if (!this.sesion || this.doc.visibilityState !== 'visible') return;
    if (this._trabajando() !== null || this._reportando() !== null || !this._espacio()) return;
    try {
      const espacio = await this.api.miEspacio(this.slug, this.sesion);
      if (this._trabajando() === null && this._reportando() === null) this.aplicar(espacio);
    } catch {
      // Lo que hay en pantalla sigue valiendo; la próxima vuelta lo intenta otra vez.
    }
  }

  // ── El avatar (2026-12-16) ───────────────────────────────────────────────

  readonly subiendoAvatar = signal(false);
  readonly errorAvatar = signal<string | null>(null);
  readonly iniciales = computed(() => avatarDe(this._espacio()?.yo.nombre));
  readonly fotoAvatar = computed(() => {
    const u = this._espacio()?.yo.avatar_url;
    return u ? srcDe(u) : null;
  });

  async elegirAvatar(entrada: HTMLInputElement): Promise<void> {
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    if (archivo.size > 5 * 1024 * 1024) {
      this.errorAvatar.set('La imagen puede pesar hasta 5 MB.');
      return;
    }
    this.subiendoAvatar.set(true);
    this.errorAvatar.set(null);
    try {
      const url = await this.api.subirAvatar(this.slug, this.sesion, archivo);
      this._espacio.update((e) => (e ? { ...e, yo: { ...e.yo, avatar_url: url } } : e));
    } catch (e) {
      this.errorAvatar.set((e as Error).message);
    } finally {
      this.subiendoAvatar.set(false);
    }
  }

  async quitarAvatar(): Promise<void> {
    this.subiendoAvatar.set(true);
    this.errorAvatar.set(null);
    try {
      await this.api.quitarAvatar(this.slug, this.sesion);
      this._espacio.update((e) => (e ? { ...e, yo: { ...e.yo, avatar_url: null } } : e));
    } catch (e) {
      this.errorAvatar.set((e as Error).message);
    } finally {
      this.subiendoAvatar.set(false);
    }
  }

  private aplicar(espacio: EspacioCapitan): void {
    this._espacio.set(espacio);
    this._error.set(null);
    this._sinSesion.set(false);
    this.pintarPlantilla();
  }

  /**
   * La identidad del torneo, en el `:host`: la misma plantilla y los mismos colores que su página
   * pública (2026-12-15). Antes este espacio llevaba Magma fijo porque `/yo.json` no traía la
   * plantilla, y el capitán veía su torneo de otro color que el resto del mundo.
   */
  private pintarPlantilla(): void {
    const ev = this._espacio()?.evento;
    pintarIdentidad(this.host.nativeElement as HTMLElement, this.slug, ev);
    if (!plantillaDe(ev?.plantilla).oscura) this.doc.body.setAttribute('data-ev-claro', '1');
    else this.doc.body.removeAttribute('data-ev-claro');
  }
}

/** Lo que se guardó en el JSONB, dicho en una línea. */
function textoDe(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  if (valor === true) return 'Sí';
  if (valor === false) return 'No';
  return String(valor).trim();
}
