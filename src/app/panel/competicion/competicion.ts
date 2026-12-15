import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { numeroONull, textoONull } from '../../core/campos';
import {
  AccionesFase,
  DetalleFase,
  EventoApiService,
  EventoResumen,
  Fase,
  FaseEntrada,
  ListaFases,
  PartidoEvento,
  Campeon, MapaCatalogo,
  ReclamoPanel,
} from '../../core/services/evento-api.service';
import { environment } from '../../../environments/environment';

/** De dónde cuelgan las capturas de los reclamos (`/uploads/...` es del API, no del panel). */
const ORIGEN_API = new URL(environment.apiUrl).origin;

/**
 * «Competición»: las fases, el sorteo, el cuadro y los resultados.
 *
 * ## La pantalla tiene dos caras y son dos momentos distintos del torneo
 *
 * **Antes de sortear** manda la configuración: formato, «mejor de», rondas, cómo se siembra. Es un
 * rato tranquilo, sentado, y se puede rehacer.
 *
 * **Después de sortear** manda cerrar resultados, y eso se hace de pie, con gente delante y prisa.
 * Por eso al generar la configuración se repliega a una línea de chips y lo que ocupa la pantalla
 * son los partidos. La misma lección del día del evento en Participantes.
 *
 * ## Lo que decide el backend y aquí NO se repite
 *
 * - **Si se puede generar, emparejar o reiniciar, y qué falta cuando no** (`acciones`). Una copia
 *   de esas reglas en TypeScript se desincronizaría el día que cambie una.
 * - **El nombre de cada ronda.** «Cuartos de final» se deduce de que la fase tiene 4 rondas y esta
 *   es la 2ª; lo calcula el motor, que es quien sabe la estructura.
 * - **Qué marcador es imposible.** El 5-0 en un Bo1 lo rechaza el service con su explicación, y es
 *   mejor así: validarlo aquí también significaría dos mensajes distintos para el mismo error.
 *
 * Lo único que esta pantalla decide por su cuenta es cuándo pedir confirmación antes de algo
 * destructivo, porque eso es interfaz, no regla.
 */
@Component({
  selector: 'ev-panel-competicion',
  imports: [DatePipe, FormsModule, NgTemplateOutlet],
  templateUrl: './competicion.html',
  styleUrl: './competicion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelCompeticion {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EventoApiService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);

  readonly eventos = signal<EventoResumen[]>([]);
  readonly idEvento = signal<number | null>(null);
  readonly lista = signal<ListaFases | null>(null);
  readonly detalle = signal<DetalleFase | null>(null);

  readonly cargando = signal(true);
  readonly trabajando = signal(false);
  readonly error = signal<string | null>(null);
  readonly avisos = signal<string[]>([]);

  /** El formulario de una fase nueva. `null` = cerrado. */
  readonly nueva = signal<FormFase | null>(null);
  /** La configuración de la fase elegida, mientras siga `pendiente`. */
  readonly config = signal<FormFase | null>(null);

  /** El partido cuyo marcador se está escribiendo, y qué se va a hacer con él. */
  readonly editando = signal<{ id: number; modo: 'reporte' | 'correccion' } | null>(null);
  readonly marcador = signal<{ a: string; b: string; motivo: string }>({ a: '', b: '', motivo: '' });

  /** El partido al que se le está declarando una incidencia. */
  readonly incidencia = signal<{ id: number; tipo: string; lado: string | null; motivo: string } | null>(null);

  /** Lo destructivo pide confirmación: `reiniciar` o `eliminar`, con la fase. */
  readonly confirmando = signal<'reiniciar' | 'eliminar' | null>(null);

  // ── Reclamos, campeones y draft (2026-12-13) ──────────────────────────

  readonly reclamos = signal<ReclamoPanel[]>([]);
  readonly reclamosAbiertos = computed(() => this.reclamos().filter((r) => r.estado === 'abierto'));
  /** La resolución que se está escribiendo, por reclamo. */
  readonly resolviendo = signal<{ id: number; a: string; b: string; respuesta: string } | null>(null);
  readonly imagenGrande = signal<string | null>(null);
  private readonly campeonesPorClave = signal<Map<string, Campeon>>(new Map());

  readonly seleccion = computed(() => this.evento()?.seleccion_campeon ?? null);
  readonly mapaModo = computed(() => this.evento()?.mapa_modo ?? null);
  /** El veto de mapas sigue el reglamento de VCT, que solo define Bo1, Bo3 y Bo5. */
  readonly seriesPosibles = computed(() => (this.mapaModo() === 'veto' ? ['1', '3', '5'] : ['1', '3', '5', '7']));
  private readonly mapasPorClave = signal<Map<string, MapaCatalogo>>(new Map());
  nombreMapa(clave: string): string {
    return this.mapasPorClave().get(clave)?.nombre ?? clave;
  }

  urlVeto(idVeto: number): string {
    return `${environment.portalUrl}/${this.evento()?.slug}/veto/${idVeto}`;
  }

  async abrirVeto(p: PartidoEvento): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    const ventana = window.open('', '_blank');
    this.trabajando.set(true);
    try {
      const r = p.veto ? { id_veto: p.veto.id_veto } : await this.api.abrirVeto(idEvento, idNegocio, p.id_partido);
      if (ventana) ventana.location.href = this.urlVeto(r.id_veto);
      await this.cargar();
    } catch (err: unknown) {
      ventana?.close();
      this.error.set(this.mensaje(err, 'No pudimos abrir la sala de veto.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async administrarVeto(idVeto: number, accion: 'reiniciar' | 'intercambiar'): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.trabajando.set(true);
    try {
      await this.api.administrarVeto(idEvento, idNegocio, idVeto, accion);
      this.avisos.set([accion === 'reiniciar'
        ? 'El veto volvió a «espera»: los capitanes tienen que pulsar «Listo» otra vez.'
        : 'Se cambió quién abre el veto. Empieza de cero.']);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cambiar la sala de veto.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  urlImagen(ruta: string): string {
    return ruta.startsWith('http') ? ruta : ORIGEN_API + ruta;
  }

  campeon(clave: string | null | undefined): Campeon | null {
    return clave ? this.campeonesPorClave().get(clave) ?? null : null;
  }

  /** El juego que toca sortear: el primero sin campeón, o el último si ya están todos. */
  juegoParaSortear(p: PartidoEvento): number {
    const hechos = new Set((p.campeones ?? []).map((c) => c.numero));
    for (let n = 1; n <= p.mejor_de; n += 1) if (!hechos.has(n)) return n;
    return p.mejor_de;
  }

  juegoParaDraft(p: PartidoEvento): number {
    const hechos = (p.drafts ?? []).filter((d) => d.estado === 'terminado').length;
    return Math.min(p.mejor_de, hechos + 1);
  }

  urlDraft(idDraft: number): string {
    return `${environment.portalUrl}/${this.evento()?.slug}/draft/${idDraft}`;
  }

  private async cargarExtras(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    try {
      this.reclamos.set(await this.api.listarReclamos(idEvento, idNegocio));
    } catch {
      this.reclamos.set([]);
    }
    if (this.mapaModo() === 'aleatorio' && !this.mapasPorClave().size) {
      this.api.mapas(this.evento()?.juego ?? 'VALORANT')
        .then((l) => this.mapasPorClave.set(new Map(l.map((m) => [m.clave, m])))).catch(() => undefined);
    }
    const sel = this.seleccion();
    if ((sel === 'aleatorio' || sel === 'draft') && !this.campeonesPorClave().size) {
      try {
        const lista = await this.api.campeones(this.evento()?.juego ?? 'LOL');
        this.campeonesPorClave.set(new Map(lista.map((c) => [c.clave, c])));
      } catch {
        // Sin catálogo se ven las claves: no impide nada.
      }
    }
  }

  abrirResolucion(r: ReclamoPanel): void {
    const base = r.propone ?? r.resultado_actual;
    this.resolviendo.set({ id: r.id_reclamo, a: String(base.a), b: String(base.b), respuesta: '' });
  }

  async resolver(r: ReclamoPanel, decision: 'corregido' | 'descartado'): Promise<void> {
    const f = this.resolviendo();
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!f || !idNegocio || !idEvento) return;
    if (f.respuesta.trim().length < 3) {
      this.error.set('Escribe la respuesta para el jugador: es lo que verá en su enlace.');
      return;
    }
    this.trabajando.set(true);
    try {
      const res = await this.api.resolverReclamo(idEvento, idNegocio, r.id_reclamo, {
        decision, respuesta: f.respuesta.trim(),
        ...(decision === 'corregido' ? { marcador_a: Number(f.a), marcador_b: Number(f.b) } : {}),
      });
      this.resolviendo.set(null);
      this.error.set(null);
      this.avisos.set(res.avisos ?? []);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos resolver el reclamo.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  /**
   * El organizador abre la sala de sorteo del juego que toca, en otra pestaña: los dos jugadores
   * entran a la misma desde su espacio, y es ahí donde sale el campeón.
   */
  async sortear(p: PartidoEvento): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    const ventana = window.open('', '_blank');
    this.trabajando.set(true);
    try {
      const r = await this.api.abrirSorteo(idEvento, idNegocio, p.id_partido, this.juegoParaSortear(p));
      if (ventana) ventana.location.href = this.urlSorteo(r.id_sorteo);
      await this.cargar();
    } catch (err: unknown) {
      ventana?.close();
      this.error.set(this.mensaje(err, 'No pudimos abrir el sorteo.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  urlSorteo(idSorteo: number): string {
    return `${environment.portalUrl}/${this.evento()?.slug}/sorteo/${idSorteo}`;
  }

  /** El sorteo que espera el segundo clic de «Repetir sorteo». Caduca a los 4 s. */
  readonly repetirPendiente = signal<number | null>(null);
  private repetirReloj: ReturnType<typeof setTimeout> | null = null;

  async reiniciarSorteo(idSorteo: number): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    if (this.repetirPendiente() !== idSorteo) {
      this.repetirPendiente.set(idSorteo);
      if (this.repetirReloj) clearTimeout(this.repetirReloj);
      this.repetirReloj = setTimeout(() => this.repetirPendiente.set(null), 4000);
      return;
    }
    this.repetirPendiente.set(null);
    this.trabajando.set(true);
    try {
      await this.api.reiniciarSorteo(idEvento, idNegocio, idSorteo);
      this.avisos.set(['El sorteo volvió a «espera»: los jugadores tienen que pulsar «Listo» otra vez.']);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos reiniciar el sorteo.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async abrirSala(p: PartidoEvento): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    // La pestaña se abre YA, dentro del clic: abrirla después del await la bloquea el navegador.
    const ventana = window.open('', '_blank');
    this.trabajando.set(true);
    try {
      const r = await this.api.abrirDraft(idEvento, idNegocio, p.id_partido, this.juegoParaDraft(p));
      if (ventana) ventana.location.href = this.urlDraft(r.id_draft);
      await this.cargar();
    } catch (err: unknown) {
      ventana?.close();
      this.error.set(this.mensaje(err, 'No pudimos abrir la sala de draft.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async reiniciarSala(idDraft: number): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.trabajando.set(true);
    try {
      await this.api.administrarDraft(idEvento, idNegocio, idDraft, 'reiniciar');
      this.avisos.set(['La sala volvió a «espera»: los capitanes tienen que pulsar «Listo» otra vez.']);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos reiniciar la sala.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  readonly puedeGenerar = computed(() => this.auth.puedeHacer('competicion_generar'));
  readonly puedeCerrar = computed(() => this.auth.puedeHacer('resultados_cerrar'));

  readonly evento = computed(() => this.lista()?.evento ?? null);
  readonly fases = computed(() => this.lista()?.fases ?? []);

  /** Todas las fases jugadas y el evento todavía «en curso»: toca finalizar. */
  readonly listoParaFinalizar = computed(() => {
    const fs = this.fases();
    return this.evento()?.estado === 'en_curso' && fs.length > 0
      && fs.every((f) => f.estado === 'finalizada');
  });
  readonly fase = computed(() => this.detalle()?.fase ?? null);
  readonly acciones = computed<AccionesFase | null>(() => this.detalle()?.acciones ?? null);
  readonly rondas = computed(() => this.detalle()?.rondas ?? []);
  readonly clasificacion = computed(() => this.detalle()?.clasificacion ?? []);

  readonly esLlave = computed(() => ['eliminacion_simple', 'eliminacion_doble'].includes(this.fase()?.formato ?? ''));
  readonly esDoble = computed(() => this.fase()?.formato === 'eliminacion_doble');
  /**
   * Las rondas en bloques para pintarlas: en la doble eliminación, la llave superior, la inferior
   * y la gran final van cada una en su fila; en los demás formatos, un solo bloque sin título.
   */
  readonly bloques = computed(() => {
    const todas = this.rondas();
    if (!this.esDoble()) return [{ titulo: null as string | null, rondas: todas }];
    return [
      { titulo: 'Llave superior', rondas: todas.filter((r) => r.llave === 'superior') },
      { titulo: 'Llave inferior (perdedores)', rondas: todas.filter((r) => r.llave === 'inferior') },
      { titulo: 'Gran final', rondas: todas.filter((r) => r.llave === 'final') },
    ].filter((b) => b.rondas.length);
  });

  /** «Victoria 3 · Empate 1 · Derrota 0», para la cabecera de una fase con tabla. */
  readonly textoPuntos = computed(() => {
    const p = this.fase()?.puntos;
    return p ? `Victoria ${p.victoria} · Empate ${p.empate} · Derrota ${p.derrota}` : '';
  });
  readonly generada = computed(() => (this.fase()?.estado ?? 'pendiente') !== 'pendiente');

  /**
   * ¿La configuración en pantalla difiere de la guardada?
   *
   * Hace falta porque los dos botones están juntos y hacen cosas distintas: cambiar el formato a
   * «suizo» y pulsar «Sortear y generar» sin guardar sortearía **la eliminatoria de antes**, y eso
   * no se descubre hasta ver el cuadro. Con esto, sortear espera a que se guarde y lo dice.
   */
  readonly configSucia = computed(() => {
    const fase = this.fase();
    const actual = this.config();
    if (!fase || !actual) return false;
    return JSON.stringify(actual) !== JSON.stringify(formDe(fase));
  });

  /** El nombre de cada participante, para pintar la tabla y los huecos. */
  readonly nombres = computed(() => {
    const mapa = new Map<number, string>();
    for (const fila of this.clasificacion()) mapa.set(fila.id_participante, fila.nombre);
    return mapa;
  });

  /**
   * Los desempates en el orden en que se aplican. Es una cadena, y el orden ES la regla: con
   * `buchholz` primero y `directo` después, dos empatados se separan por la fuerza de sus rivales
   * antes que por quién le ganó a quién.
   */
  readonly desempatesPosibles = DESEMPATES;

  constructor() {
    void this.arrancar();
  }

  private idNegocio(): number | null {
    return this.auth.negocio()?.id_negocio ?? null;
  }

  private async arrancar(): Promise<void> {
    const id = this.idNegocio();
    if (!id) {
      this.cargando.set(false);
      return;
    }
    try {
      const eventos = await this.api.listar(id);
      this.eventos.set(eventos);

      const pedido = Number(this.ruta.snapshot.queryParamMap.get('evento')) || null;
      const existe = eventos.some((e) => e.id_evento === pedido);
      const elegido = existe ? pedido : this.masRelevante(eventos);

      if (elegido) await this.elegirEvento(elegido, { sinNavegar: existe });
      else this.cargando.set(false);
    } catch {
      this.error.set('No pudimos cargar tus eventos.');
      this.cargando.set(false);
    }
  }

  /**
   * Con qué evento abrir cuando la URL no dice ninguno.
   *
   * Aquí el orden es distinto al de Participantes y es a propósito: la competición se toca cuando
   * el torneo está a punto de empezar o ya empezó, no mientras se inscribe la gente.
   */
  private masRelevante(eventos: EventoResumen[]): number | null {
    const prioridad = ['en_curso', 'inscripcion_cerrada', 'inscripcion_abierta', 'publicado'];
    for (const estado of prioridad) {
      const hallado = eventos.find((e) => e.estado === estado);
      if (hallado) return hallado.id_evento;
    }
    return eventos[0]?.id_evento ?? null;
  }

  async cambiarEvento(valor: string): Promise<void> {
    const id = Number(valor);
    if (Number.isFinite(id) && id > 0) await this.elegirEvento(id);
  }

  async elegirEvento(idEvento: number, { sinNavegar = false } = {}): Promise<void> {
    this.idEvento.set(idEvento);
    this.detalle.set(null);
    this.cerrarTodo();

    if (!sinNavegar) {
      await this.router.navigate([], {
        relativeTo: this.ruta,
        queryParams: { evento: idEvento },
        replaceUrl: true,
      });
    }
    await this.cargar();
  }

  /** La lista de fases y, si hay alguna, la elegida (o la primera). */
  async cargar(idFase?: number): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.cargando.set(true);
    try {
      const lista = await this.api.listarFases(idEvento, idNegocio);
      this.lista.set(lista);
      this.error.set(null);
      await this.cargarExtras();

      const actual = idFase ?? this.fase()?.id_fase ?? lista.fases[0]?.id_fase;
      if (actual && lista.fases.some((f) => f.id_fase === actual)) {
        await this.abrirFase(actual);
      } else {
        this.detalle.set(null);
      }
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cargar la competición.'));
    } finally {
      this.cargando.set(false);
    }
  }

  async abrirFase(idFase: number): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.cerrarTodo();
    try {
      const data = await this.api.detalleFase(idEvento, idNegocio, idFase);
      this.detalle.set(data);
      // La configuración solo se edita mientras no haya partidos: después, cambiar el formato no
      // es editar, es generar otra cosa.
      this.config.set(data.fase.estado === 'pendiente' ? formDe(data.fase) : null);
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cargar la fase.'));
    }
  }

  // ── Crear y configurar ────────────────────────────────────────────────

  abrirNueva(formato?: string): void {
    this.cerrarTodo();
    const f = formNuevo(this.fases().length + 1);
    this.nueva.set(formato ? { ...f, formato } : f);
  }

  /** ¿El formato se decide por tabla? (suizo y liga) */
  conTabla(formato: string): boolean {
    return CON_TABLA.has(formato);
  }

  /** Lo que se ve en gris dentro del campo de puntos: los de serie del formato. */
  puntosDeSerie(formato: string, i: 0 | 1 | 2): string {
    return String(PUNTOS_DE_SERIE[formato]?.[i] ?? '');
  }

  /**
   * Las plantillas rápidas del evento sin competición (2026-12-10). «Todos contra todos + semis»
   * crea las DOS fases de una: la liga con 4 clasificados y la eliminatoria que siembra con su
   * tabla. Nacen sin sortear, así que todo se puede cambiar después en «Configurar».
   */
  async crearPlan(plan: 'liga_playoffs' | 'liga'): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.trabajando.set(true);
    try {
      const { fase } = await this.api.crearFase(idEvento, idNegocio, {
        formato: 'liga', nombre: 'Todos contra todos', mejor_de: 1, orden: 1, siembra: 'aleatoria',
        clasifican: plan === 'liga_playoffs' ? 4 : null, vueltas: 1,
      });
      if (plan === 'liga_playoffs') {
        await this.api.crearFase(idEvento, idNegocio, {
          formato: 'eliminacion_simple', nombre: 'Semifinales y final', mejor_de: 3, orden: 2,
          siembra: 'clasificacion', tercer_puesto: false, mejor_de_final: 5,
        });
      }
      this.avisos.set([
        plan === 'liga_playoffs'
          ? 'Listo: todos contra todos y, después, semifinales al mejor de 3 y final al mejor de 5. Revisa los puntos y cuántos pasan en «Configurar».'
          : 'Listo: todos contra todos. Los primeros de la tabla son el podio.',
      ]);
      await this.cargar(fase.id_fase);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos crear las fases.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  cerrarNueva(): void {
    this.nueva.set(null);
  }

  campoNueva<K extends keyof FormFase>(clave: K, valor: FormFase[K]): void {
    const f = this.nueva();
    if (f) this.nueva.set({ ...f, [clave]: valor });
  }

  campoConfig<K extends keyof FormFase>(clave: K, valor: FormFase[K]): void {
    const f = this.config();
    if (f) this.config.set({ ...f, [clave]: valor });
  }

  /** Un desempate se enciende y se apaga; el orden en que se encienden es el orden de la cadena. */
  alternarDesempate(clave: string, destino: 'nueva' | 'config'): void {
    const actual = destino === 'nueva' ? this.nueva() : this.config();
    if (!actual) return;
    const lista = actual.desempates.includes(clave)
      ? actual.desempates.filter((d) => d !== clave)
      : [...actual.desempates, clave];
    const siguiente = { ...actual, desempates: lista };
    if (destino === 'nueva') this.nueva.set(siguiente);
    else this.config.set(siguiente);
  }

  async finalizarEvento(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.trabajando.set(true);
    try {
      await this.api.cambiarEstado(idEvento, idNegocio, 'finalizado');
      this.avisos.set(['Evento finalizado. La página ya anuncia al campeón.']);
      await this.cargar(this.fase()?.id_fase);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos finalizar el evento.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async crearFase(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const f = this.nueva();
    if (!idNegocio || !idEvento || !f) return;

    this.trabajando.set(true);
    try {
      const { fase } = await this.api.crearFase(idEvento, idNegocio, aEntrada(f));
      this.nueva.set(null);
      await this.cargar(fase.id_fase);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos crear la fase.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async guardarConfig(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const fase = this.fase();
    const f = this.config();
    if (!idNegocio || !idEvento || !fase || !f) return;

    this.trabajando.set(true);
    try {
      await this.api.actualizarFase(idEvento, idNegocio, fase.id_fase, aEntrada(f));
      this.avisos.set(['Configuración guardada.']);
      await this.cargar(fase.id_fase);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos guardar la configuración.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  // ── Sortear ───────────────────────────────────────────────────────────

  /**
   * «Sortear y generar». Con `solo_con_checkin` entran únicamente los que pasaron lista, que es lo
   * que quiere un torneo presencial a la hora de empezar.
   */
  async generar(soloConCheckin: boolean): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const fase = this.fase();
    if (!idNegocio || !idEvento || !fase) return;

    this.trabajando.set(true);
    this.error.set(null);
    try {
      const data = await this.api.generarFase(idEvento, idNegocio, fase.id_fase, soloConCheckin);
      this.detalle.set(data);
      this.config.set(null);
      this.avisos.set(data.avisos ?? []);
      await this.refrescarLista();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos generar la competición.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async siguienteRonda(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const fase = this.fase();
    if (!idNegocio || !idEvento || !fase) return;

    this.trabajando.set(true);
    try {
      const data = await this.api.siguienteRonda(idEvento, idNegocio, fase.id_fase);
      this.detalle.set(data);
      this.avisos.set(data.avisos ?? []);
      await this.refrescarLista();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos emparejar la ronda.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  pedirConfirmacion(que: 'reiniciar' | 'eliminar'): void {
    this.confirmando.set(que);
  }

  cancelarConfirmacion(): void {
    this.confirmando.set(null);
  }

  cerrarMarcador(): void {
    this.editando.set(null);
  }

  cerrarIncidencia(): void {
    this.incidencia.set(null);
  }

  async reiniciar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const fase = this.fase();
    if (!idNegocio || !idEvento || !fase) return;

    this.trabajando.set(true);
    try {
      // `confirmar: true` siempre que llegue por aquí: la pantalla ya preguntó.
      const data = await this.api.reiniciarFase(idEvento, idNegocio, fase.id_fase, true);
      this.detalle.set(data);
      this.config.set(formDe(data.fase));
      this.confirmando.set(null);
      this.avisos.set(['La fase volvió a estar pendiente. Puedes cambiar el formato y sortear otra vez.']);
      await this.refrescarLista();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos reiniciar la fase.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  async eliminarFase(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const fase = this.fase();
    if (!idNegocio || !idEvento || !fase) return;

    this.trabajando.set(true);
    try {
      await this.api.eliminarFase(idEvento, idNegocio, fase.id_fase, true);
      this.detalle.set(null);
      this.confirmando.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos eliminar la fase.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  // ── Resultados ────────────────────────────────────────────────────────

  abrirMarcador(partido: PartidoEvento, modo: 'reporte' | 'correccion'): void {
    this.cerrarTodo();
    this.editando.set({ id: partido.id_partido, modo });
    this.marcador.set({
      a: String(partido.marcador_a ?? 0),
      b: String(partido.marcador_b ?? 0),
      motivo: '',
    });
  }

  campoMarcador(clave: 'a' | 'b' | 'motivo', valor: string): void {
    this.marcador.set({ ...this.marcador(), [clave]: valor });
  }

  async guardarMarcador(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const abierto = this.editando();
    if (!idNegocio || !idEvento || !abierto) return;

    const m = this.marcador();
    // `numeroONull`, no `Number(...)`: el `<input type="number">` con ngModel entrega un número y
    // el `.trim()` de un `String` declarado reventaría antes de la petición (ver `core/campos.ts`).
    const a = numeroONull(m.a);
    const b = numeroONull(m.b);
    if (a === null || b === null) {
      this.error.set('Escribe las dos partidas ganadas.');
      return;
    }

    this.trabajando.set(true);
    this.error.set(null);
    try {
      const res = abierto.modo === 'correccion'
        ? await this.api.corregirResultado(
          idEvento, idNegocio, abierto.id, a, b, textoONull(m.motivo) ?? '',
        )
        : await this.api.reportarResultado(idEvento, idNegocio, abierto.id, a, b);

      this.editando.set(null);
      this.avisos.set(res.avisos ?? []);
      await this.recargarFase();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos guardar el resultado.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  abrirIncidencia(partido: PartidoEvento, tipo: string): void {
    this.cerrarTodo();
    this.incidencia.set({ id: partido.id_partido, tipo, lado: null, motivo: '' });
  }

  campoIncidencia(clave: 'lado' | 'motivo', valor: string | null): void {
    const i = this.incidencia();
    if (i) this.incidencia.set({ ...i, [clave]: valor });
  }

  async guardarIncidencia(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const i = this.incidencia();
    if (!idNegocio || !idEvento || !i) return;

    this.trabajando.set(true);
    this.error.set(null);
    try {
      const res = await this.api.incidenciaPartido(
        idEvento, idNegocio, i.id, i.tipo, i.lado, textoONull(i.motivo),
      );
      this.incidencia.set(null);
      this.avisos.set(res.avisos ?? []);
      await this.recargarFase();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos registrar la incidencia.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  /** Cerrar por el staff un reporte que espera confirmación del rival. */
  async cerrarReporte(partido: PartidoEvento, acepta: boolean): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.trabajando.set(true);
    try {
      const res = await this.api.confirmarResultado(
        idEvento, idNegocio, partido.id_partido, acepta,
      );
      this.avisos.set(res.avisos ?? []);
      await this.recargarFase();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cerrar el reporte.'));
    } finally {
      this.trabajando.set(false);
    }
  }

/** Empezar la serie (la página pública la anuncia EN VIVO) o detenerla si fue un error. */
  async empezar(partido: PartidoEvento, enJuego = true): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.trabajando.set(true);
    this.error.set(null);
    try {
      await this.api.empezarPartido(idEvento, idNegocio, partido.id_partido, enJuego);
      await this.recargarFase();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, enJuego ? 'No pudimos empezar la serie.' : 'No pudimos detener la serie.'));
    } finally {
      this.trabajando.set(false);
    }
  }

  // ── Lo que la plantilla pregunta ──────────────────────────────────────

  /** Un partido se puede reportar cuando está abierto y tiene a sus dos participantes. */
  sePuedeReportar(p: PartidoEvento): boolean {
    return this.puedeCerrar()
      && !p.cerrado
      && p.estado !== 'bye'
      && Boolean(p.id_participante_a && p.id_participante_b);
  }

  /** Un bye no se corrige: no hubo partido. */
  sePuedeCorregir(p: PartidoEvento): boolean {
    return this.puedeCerrar() && p.cerrado && p.estado !== 'bye';
  }

  /** Lo que se pinta en un lado vacío: de dónde va a venir quien lo ocupe. */
  ladoVacio(p: PartidoEvento, lado: 'a' | 'b'): string {
    const origen = lado === 'a' ? p.origen_a : p.origen_b;
    return origen || 'Por decidir';
  }

  nombreLado(p: PartidoEvento, lado: 'a' | 'b'): string {
    const nombre = lado === 'a' ? p.nombre_a : p.nombre_b;
    return nombre || this.ladoVacio(p, lado);
  }

  esGanador(p: PartidoEvento, lado: 'a' | 'b'): boolean {
    const id = lado === 'a' ? p.id_participante_a : p.id_participante_b;
    return Boolean(p.id_ganador && id && Number(p.id_ganador) === Number(id));
  }

  etiquetaEstado(p: PartidoEvento): string {
    return ESTADOS[p.estado] ?? p.estado;
  }

  etiquetaFormato(formato: string): string {
    return FORMATOS[formato] ?? formato;
  }

  etiquetaSiembra(siembra: string): string {
    return SIEMBRAS[siembra] ?? siembra;
  }

  etiquetaEstadoFase(estado: string): string {
    return ESTADOS_FASE[estado] ?? estado;
  }

  etiquetaDesempate(clave: string): string {
    return DESEMPATE_NOMBRES[clave] ?? clave;
  }

  /** «3 de 15 cerrados». El pulso de una fase en la pestaña. */
  pulso(f: Fase): string {
    if (f.estado === 'pendiente') return 'Sin sortear';
    return `${f.cerrados ?? 0} de ${f.partidos ?? 0} cerrados`;
  }

  /**
   * La cadena de desempates que se está usando.
   *
   * `null` en la fase significa «la de siempre», y la de siempre la decide el backend
   * (`buchholz → omw → gw`). Repetirla aquí es la única copia que esta pantalla se permite, y es
   * para poder titular las columnas: enseñar una tabla con columnas sin nombre sería peor.
   */
  readonly cadenaDesempates = computed(
    () => this.fase()?.desempates ?? ['buchholz', 'omw', 'gw'],
  );

  valorDesempate(fila: { desempate: Record<string, number> }, clave: string): string {
    const v = fila.desempate?.[clave];
    return v === undefined || v === null ? '—' : String(v);
  }

  private async recargarFase(): Promise<void> {
    const fase = this.fase();
    if (fase) await this.abrirFase(fase.id_fase);
    await this.refrescarLista();
  }

  /** Los contadores de las pestañas, sin tocar la fase abierta. */
  private async refrescarLista(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    try {
      this.lista.set(await this.api.listarFases(idEvento, idNegocio));
    } catch {
      // Los contadores de las pestañas no valen un error en pantalla: la fase abierta es correcta.
    }
  }

  private cerrarTodo(): void {
    this.editando.set(null);
    this.incidencia.set(null);
    this.confirmando.set(null);
    this.nueva.set(null);
    this.avisos.set([]);
  }

  cerrarAvisos(): void {
    this.avisos.set([]);
  }

  private mensaje(err: unknown, porDefecto: string): string {
    const e = err as RespuestaError;
    const base = e?.error?.message || porDefecto;
    const falta = e?.error?.data?.falta;
    // `falta` es la razón concreta y en lenguaje de persona: se enseña, no se esconde.
    return falta?.length ? `${base} Falta: ${falta.join(', ')}.` : base;
  }
}

interface FormFase {
  formato: string;
  nombre: string;
  mejor_de: string;
  rondas: string;
  clasifican: string;
  tercer_puesto: boolean;
  siembra: string;
  desempates: string[];
  orden: number;
  // En `fase.config` (2026-12-10).
  puntos_victoria: string;
  puntos_empate: string;
  puntos_derrota: string;
  vueltas: string;
  mejor_de_semifinal: string;
  mejor_de_final: string;
}

interface RespuestaError {
  error?: { message?: string; code?: string; data?: { falta?: string[]; sugerencia?: string } };
}

const FORMATOS: Record<string, string> = {
  eliminacion_simple: 'Eliminación simple',
  eliminacion_doble: 'Doble eliminación',
  suizo: 'Suizo de rondas fijas',
  liga: 'Todos contra todos (liga)',
};

/** Los formatos que se deciden por tabla: puntos y desempates. */
const CON_TABLA = new Set(['suizo', 'liga']);

/** Los puntos de serie de cada formato con tabla (los mismos que el backend). */
const PUNTOS_DE_SERIE: Record<string, [number, number, number]> = {
  liga: [3, 1, 0],
  suizo: [1, 0.5, 0],
};

const SIEMBRAS: Record<string, string> = {
  aleatoria: 'Sorteo',
  clasificacion: 'Clasificación de la fase anterior',
  manual: 'A mano (la siembra de cada inscripción)',
};

const ESTADOS_FASE: Record<string, string> = {
  pendiente: 'Sin sortear',
  en_curso: 'En curso',
  finalizada: 'Terminada',
  requiere_revision: 'Requiere revisión',
};

const ESTADOS: Record<string, string> = {
  pendiente: 'Por jugar',
  programado: 'Programado',
  en_juego: 'En juego',
  finalizado: 'Cerrado',
  walkover: 'Walkover',
  doble_ausencia: 'No se presentaron',
  en_disputa: 'En disputa',
  bye: 'Pasa directo',
};

const DESEMPATES = ['buchholz', 'omw', 'gw', 'directo', 'dif_partidas'];

const DESEMPATE_NOMBRES: Record<string, string> = {
  buchholz: 'Buchholz',
  omw: 'OMW%',
  gw: 'GW%',
  directo: 'Enfrentamiento directo',
  dif_partidas: 'Diferencia de partidas',
};

function formNuevo(orden: number): FormFase {
  return {
    formato: 'eliminacion_simple',
    nombre: '',
    mejor_de: '1',
    rondas: '',
    clasifican: '',
    tercer_puesto: false,
    siembra: orden === 1 ? 'aleatoria' : 'clasificacion',
    desempates: [],
    orden,
    puntos_victoria: '',
    puntos_empate: '',
    puntos_derrota: '',
    vueltas: '1',
    mejor_de_semifinal: '',
    mejor_de_final: '',
  };
}

function formDe(fase: Fase): FormFase {
  return {
    formato: fase.formato,
    nombre: fase.nombre ?? '',
    mejor_de: String(fase.mejor_de ?? 1),
    rondas: fase.rondas === null ? '' : String(fase.rondas),
    clasifican: fase.clasifican === null ? '' : String(fase.clasifican),
    tercer_puesto: Boolean(fase.tercer_puesto),
    siembra: fase.siembra ?? 'aleatoria',
    desempates: fase.desempates ?? [],
    orden: fase.orden,
    puntos_victoria: cifra(fase.config?.puntos?.victoria),
    puntos_empate: cifra(fase.config?.puntos?.empate),
    puntos_derrota: cifra(fase.config?.puntos?.derrota),
    vueltas: String(fase.config?.vueltas ?? 1),
    mejor_de_semifinal: cifra(fase.config?.mejor_de_semifinal),
    mejor_de_final: cifra(fase.config?.mejor_de_final),
  };
}

function cifra(v: number | null | undefined): string {
  return v === null || v === undefined ? '' : String(v);
}

/**
 * Del formulario al cuerpo de la petición.
 *
 * Lo que no aplica al formato **no viaja**: `rondas` y `desempates` son del suizo y
 * `tercer_puesto` es de la llave. Mandarlos igual haría que el backend rechazara una llave por
 * traer desempates, que es un error que el organizador no entendería.
 */
function aEntrada(f: FormFase): FaseEntrada {
  const base: FaseEntrada = {
    formato: f.formato,
    nombre: textoONull(f.nombre),
    mejor_de: numeroONull(f.mejor_de) ?? 1,
    clasifican: numeroONull(f.clasifican),
    siembra: f.siembra,
    orden: f.orden,
  };

  if (CON_TABLA.has(f.formato)) {
    if (f.formato === 'suizo') base.rondas = numeroONull(f.rondas);
    else base.vueltas = numeroONull(f.vueltas) ?? 1;
    base.desempates = f.desempates.length ? f.desempates : null;
    base.tercer_puesto = false;
    // En blanco viaja null: «los de serie del formato».
    base.puntos_victoria = numeroONull(f.puntos_victoria);
    base.puntos_empate = numeroONull(f.puntos_empate);
    base.puntos_derrota = numeroONull(f.puntos_derrota);
  } else {
    base.tercer_puesto = f.tercer_puesto;
    base.mejor_de_semifinal = numeroONull(f.mejor_de_semifinal);
    base.mejor_de_final = numeroONull(f.mejor_de_final);
  }
  return base;
}
