import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { numeroONull, textoONull } from '../../core/campos';
import {
  CampoEvento, EventoApiService, EventoFicha, Juego, MapaCatalogo,
} from '../../core/services/evento-api.service';
import { PLANTILLAS, plantillaDe } from '../../publico/evento/plantillas';
import {
  type EstiloPremios, type PremioItem, listaDesdeTexto, nombrePuesto, textoDePremios,
} from '../../publico/evento/cuadro';
import { environment } from '../../../environments/environment';

/**
 * La ficha del evento: todo lo que no cabe en «crear con un nombre».
 *
 * ## Por qué es una pantalla y no un modal
 *
 * Son treinta campos. Un evento se escribe con calma, a veces en dos sesiones, y se vuelve a él
 * para cambiar una hora tres semanas después. Un modal obliga a decidir todo de una sentada y no
 * tiene URL que mandarle a nadie.
 *
 * ## Lo esencial arriba, lo opcional plegado
 *
 * Misma gramática que el modal de producto del restaurante: las dos cosas que todo evento necesita
 * —qué es y cuándo, y cómo se entra— van abiertas; el texto largo, la página pública y las reglas
 * de resultados van en `<details>`. Un torneo se publica con la mitad de los campos vacíos.
 *
 * ## Qué falta para publicar lo dice el backend
 *
 * `acciones` viene con `permitida`, `motivo` y `falta` ya resueltos por el módulo puro del ciclo
 * de vida. Aquí no se reimplementa esa lista: sería una segunda fuente de verdad y el día que
 * cambie un requisito, la pantalla mentiría.
 */
@Component({
  selector: 'ev-panel-evento-ficha',
  imports: [FormsModule, RouterLink],
  templateUrl: './ficha.html',
  styleUrl: './ficha.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelEventoFicha {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EventoApiService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly ficha = signal<EventoFicha | null>(null);
  readonly juegos = signal<Juego[]>([]);

  /** Los campeones solo existen en League of Legends. */
  readonly esLol = computed(() =>
    this.juegos().find((j) => String(j.id_juego) === this.form().id_juego)?.clave === 'LOL');

  /** Valorant: agentes y mapas (veto o al azar). */
  readonly esValorant = computed(() =>
    this.juegos().find((j) => String(j.id_juego) === this.form().id_juego)?.clave === 'VALORANT');

  readonly rolesLol = [
    { clave: 'top', nombre: 'Top' }, { clave: 'jungla', nombre: 'Jungla' }, { clave: 'mid', nombre: 'Mid' },
    { clave: 'adc', nombre: 'ADC' }, { clave: 'soporte', nombre: 'Soporte' },
  ];
  readonly rolesValorant = [
    { clave: 'duelista', nombre: 'Duelista' }, { clave: 'iniciador', nombre: 'Iniciador' },
    { clave: 'controlador', nombre: 'Controlador' }, { clave: 'centinela', nombre: 'Centinela' },
  ];
  get rolesCampeon() { return this.esValorant() ? this.rolesValorant : this.rolesLol; }

  /** Los mapas de Valorant para el grupo del torneo: los del tipo que toca (equipos o 1v1). */
  private readonly mapasCatalogo = signal<MapaCatalogo[]>([]);
  readonly mapasDelTipo = computed(() => {
    const tipo = this.form().tipo_participante === 'equipo' ? 'competitivo' : 'escaramuza';
    const lista = this.mapasCatalogo();
    // En 1v1 también se pueden usar los competitivos: van detrás.
    return tipo === 'competitivo' ? lista.filter((m) => m.tipo === 'competitivo')
      : [...lista.filter((m) => m.tipo === 'escaramuza'), ...lista.filter((m) => m.tipo === 'competitivo')];
  });
  private readonly cargaMapas = effect(() => {
    if (this.esValorant() && !this.mapasCatalogo().length) {
      void this.api.mapas('VALORANT').then((l) => this.mapasCatalogo.set(l)).catch(() => undefined);
    }
  });

  alternarMapa(clave: string): void {
    const actual = this.form().mapa_pool;
    this.campo('mapa_pool', actual.includes(clave) ? actual.filter((m) => m !== clave) : [...actual, clave]);
  }

  alternarRol(clave: string): void {
    const actual = this.form().campeon_roles;
    this.campo('campeon_roles', actual.includes(clave) ? actual.filter((r) => r !== clave) : [...actual, clave]);
  }
  readonly plantillas = PLANTILLAS;
  /** La elegida, para decir debajo del selector de qué va: el nombre solo no basta. */
  readonly plantillaElegida = computed(() => plantillaDe(this.form().plantilla));

  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly guardado = signal(false);
  readonly borrando = signal(false);

  readonly form = signal<FormEvento>(formVacio());
  /** La ficha tal como llegó, para saber si hay cambios sin guardar. */
  private original = signal<FormEvento>(formVacio());

  // ── Los premios ──────────────────────────────────────────────────────

  /** El número del próximo puesto: uno más que el último que haya. */
  readonly siguientePuesto = computed(() =>
    Math.max(0, ...this.form().premios_lista.map((p) => p.puesto ?? 0)) + 1);

  nombrePuesto(puesto: number): string {
    return nombrePuesto(puesto, this.form().premios_estilo as EstiloPremios);
  }

  private premios(lista: PremioItem[]): void {
    this.campo('premios_lista', lista);
  }

  /** Los puestos van antes que los especiales, y en orden. */
  agregarPuesto(): void {
    const lista = this.form().premios_lista;
    const nueva: PremioItem = { puesto: this.siguientePuesto(), titulo: null, premio: '' };
    const corte = lista.findIndex((p) => p.puesto === null);
    this.premios(corte < 0 ? [...lista, nueva] : [...lista.slice(0, corte), nueva, ...lista.slice(corte)]);
  }

  agregarEspecial(): void {
    this.premios([...this.form().premios_lista, { puesto: null, titulo: '', premio: '' }]);
  }

  editarPremio(i: number, clave: 'titulo' | 'premio', valor: string): void {
    this.premios(this.form().premios_lista.map((p, j) => (j === i ? { ...p, [clave]: valor } : p)));
  }

  /** Quitar un puesto corre los de abajo: no queda un «3.er puesto» sin «2.º». */
  quitarPremio(i: number): void {
    let n = 0;
    this.premios(this.form().premios_lista
      .filter((_, j) => j !== i)
      .map((p) => (p.puesto === null ? p : { ...p, puesto: ++n })));
  }

  readonly puedeEditar = computed(() => this.auth.puedeHacer('eventos_crear'));
  readonly puedeEliminar = computed(() => this.auth.puedeHacer('eventos_eliminar'));
  readonly sucio = computed(() =>
    JSON.stringify(this.form()) !== JSON.stringify(this.original()));

  readonly dentro = computed(() => {
    const p = this.ficha()?.participantes;
    return p ? p.confirmados + p.pendientes + p.en_espera : 0;
  });

  /** Lo que impide publicar, tal como lo cuenta el backend. */
  readonly faltaParaPublicar = computed(() =>
    this.ficha()?.acciones.find((a) => a.estado === 'publicado')?.falta ?? []);

  readonly accionesPosibles = computed(() =>
    (this.ficha()?.acciones ?? []).filter((a) => a.permitida));

  readonly urlPublica = computed(() => {
    const f = this.ficha();
    return f ? `${environment.portalUrl}/${f.slug}` : '';
  });

  constructor() {
    void this.cargar();
  }

  private idNegocio(): number | null {
    return this.auth.negocio()?.id_negocio ?? null;
  }

  private idEvento(): number {
    return Number(this.ruta.snapshot.paramMap.get('id_evento'));
  }

  async cargar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) {
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    try {
      const [ficha, catalogo, campos] = await Promise.all([
        this.api.detalle(idEvento, idNegocio),
        this.api.catalogo(),
        this.api.formulario(idEvento, idNegocio),
      ]);
      this.juegos.set(catalogo.juegos);
      this.aplicar(ficha);
      this.aplicarCampos(campos);
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cargar el evento.'));
    } finally {
      this.cargando.set(false);
    }
  }

  private aplicar(ficha: EventoFicha): void {
    this.ficha.set(ficha);
    const form = aFormulario(ficha);
    this.form.set(form);
    this.original.set(form);
  }

  // ── Invitar equipos ────────────────────────────────────────────────────────
  //
  // Un enlace del EVENTO —no de una persona— que deja inscribirse con la puerta pública cerrada:
  // antes de abrir, o después de cerrar para reemplazar a quien se cayó. **No salta el cupo**.
  //
  // Se enseña una sola vez, como el del capitán: lo guardado es su huella.

  readonly invitacion = signal<string | null>(null);
  readonly invitacionCopiada = signal(false);
  readonly emitiendo = signal(false);

  async invitar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const ficha = this.ficha();
    if (!idNegocio || !ficha) return;
    this.emitiendo.set(true);
    this.invitacionCopiada.set(false);
    try {
      const r = await this.api.invitar(ficha.id_evento, idNegocio);
      this.invitacion.set(`${environment.portalUrl}/${r.slug}?inv=${r.token}`);
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos generar la invitación.'));
    } finally {
      this.emitiendo.set(false);
    }
  }

  async copiarInvitacion(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.invitacion() ?? '');
      this.invitacionCopiada.set(true);
    } catch { this.invitacionCopiada.set(false); }
  }

  async retirarInvitacion(): Promise<void> {
    const idNegocio = this.idNegocio();
    const ficha = this.ficha();
    if (!idNegocio || !ficha) return;
    this.emitiendo.set(true);
    try {
      await this.api.retirarInvitacion(ficha.id_evento, idNegocio);
      this.invitacion.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos retirar la invitación.'));
    } finally {
      this.emitiendo.set(false);
    }
  }

  // ── El formulario de inscripción ───────────────────────────────────────────
  //
  // Vive en esta pantalla pero **se guarda por su cuenta**: es otra ruta del API y otra lista. Lo
  // que el organizador define aquí es lo que se le pregunta a quien se inscribe desde la página
  // pública, y la columna que hace el trabajo es «por jugador»: un dato se pregunta una vez por
  // inscripción (la universidad del equipo) o una vez por cada jugador del roster (el Riot ID).

  readonly campos = signal<CampoEvento[]>([]);
  private camposOriginales = signal<string>('[]');
  readonly guardandoCampos = signal(false);
  readonly avisosCampos = signal<string[]>([]);
  readonly errorCampos = signal<string | null>(null);

  readonly camposSucios = computed(
    () => JSON.stringify(this.campos()) !== this.camposOriginales(),
  );

  /** Los tipos, con el nombre que el organizador entiende. */
  readonly tiposDeCampo = computed(() => [
    { valor: 'texto', etiqueta: 'Texto' },
    { valor: 'seleccion', etiqueta: 'Lista para elegir' },
    { valor: 'numero', etiqueta: 'Número' },
    { valor: 'email', etiqueta: 'Correo' },
    { valor: 'telefono', etiqueta: 'Teléfono' },
    { valor: 'casilla', etiqueta: 'Casilla de aceptación' },
    { valor: 'rango', etiqueta: `Rango de ${this.esValorant() ? 'Valorant' : 'LoL'} (con emblemas)` },
    { valor: 'contenido', etiqueta: 'Texto con imágenes (pegar capturas)' },
    // Solo LoL: con él se consulta a Riot el nivel, el ícono y el rango (y llena el campo de rango).
    ...(this.esValorant() ? [] : [{ valor: 'riot_id', etiqueta: 'Riot ID de LoL (consulta rango y nivel)' }]),
  ]);

  /** En un torneo individual no hay roster, así que «por jugador» no tiene dónde preguntarse. */
  readonly admitePorJugador = computed(() => this.form().tipo_participante === 'equipo');

  anadirCampo(): void {
    this.campos.update((lista) => [...lista, {
      clave: '', etiqueta: '', ayuda: null, tipo: 'texto', opciones: null,
      obligatorio: false, por_jugador: false, orden: lista.length,
    }]);
    this.avisosCampos.set([]);
  }

  quitarCampo(i: number): void {
    this.campos.update((lista) => lista.filter((_, j) => j !== i).map((c, j) => ({ ...c, orden: j })));
  }

  moverCampo(i: number, salto: number): void {
    const destino = i + salto;
    this.campos.update((lista) => {
      if (destino < 0 || destino >= lista.length) return lista;
      const copia = [...lista];
      [copia[i], copia[destino]] = [copia[destino], copia[i]];
      return copia.map((c, j) => ({ ...c, orden: j }));
    });
  }

  editarCampo<K extends keyof CampoEvento>(i: number, clave: K, valor: CampoEvento[K]): void {
    this.campos.update((lista) => lista.map((c, j) => (j === i ? { ...c, [clave]: valor } : c)));
    this.errorCampos.set(null);
  }

  /**
   * La clave se propone a partir de la etiqueta, **solo mientras el campo sea nuevo**.
   *
   * Cambiarla después es lo único de este editor que pierde datos: las respuestas ya guardadas
   * están indexadas por la clave vieja y dejarían de enseñarse. Por eso un campo que ya existe
   * en la base llega con su clave y esta función no la toca.
   */
  etiquetaDeCampo(i: number, valor: string): void {
    const campo = this.campos()[i];
    const esNuevo = !campo?.id_campo;
    this.editarCampo(i, 'etiqueta', valor);
    if (esNuevo) this.editarCampo(i, 'clave', aClaveDeCampo(valor));
  }

  /** Las opciones se escriben separadas por coma: es una lista corta, no una tabla. */
  opcionesTexto(campo: CampoEvento): string {
    return (campo.opciones ?? []).join(', ');
  }

  editarOpciones(i: number, texto: string): void {
    const opciones = texto.split(',').map((o) => o.trim()).filter(Boolean);
    this.editarCampo(i, 'opciones', opciones.length ? opciones : null);
  }

  async guardarCampos(): Promise<void> {
    const idNegocio = this.idNegocio();
    const ficha = this.ficha();
    if (!idNegocio || !ficha) return;

    this.guardandoCampos.set(true);
    this.errorCampos.set(null);
    try {
      const r = await this.api.guardarFormulario(ficha.id_evento, idNegocio, this.campos());
      this.aplicarCampos(r.campos);
      this.avisosCampos.set(r.avisos);
    } catch (err: unknown) {
      this.errorCampos.set(this.mensaje(err, 'No pudimos guardar el formulario.'));
    } finally {
      this.guardandoCampos.set(false);
    }
  }

  private aplicarCampos(campos: CampoEvento[]): void {
    this.campos.set(campos);
    this.camposOriginales.set(JSON.stringify(campos));
  }

  campo<K extends keyof FormEvento>(clave: K, valor: FormEvento[K]): void {
    this.form.set({ ...this.form(), [clave]: valor });
    this.guardado.set(false);
  }

  async guardar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const ficha = this.ficha();
    if (!idNegocio || !ficha) return;

    this.guardando.set(true);
    try {
      const actualizada = await this.api.actualizar(
        ficha.id_evento, idNegocio, aPayload(this.form(), ficha),
      );
      // La respuesta del PUT no trae contadores ni acciones: se recarga para que «qué falta para
      // publicar» quede al día en el mismo gesto de guardar.
      this.aplicar({ ...ficha, ...actualizada });
      await this.cargar();
      this.guardado.set(true);
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos guardar el evento.'));
    } finally {
      this.guardando.set(false);
    }
  }

  /** Publicar, abrir inscripciones, cerrar, empezar, finalizar, cancelar, archivar. */
  async mover(estado: string): Promise<void> {
    const idNegocio = this.idNegocio();
    const ficha = this.ficha();
    if (!idNegocio || !ficha) return;

    this.guardando.set(true);
    try {
      await this.api.cambiarEstado(ficha.id_evento, idNegocio, estado);
      this.error.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cambiar el estado del evento.'));
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const ficha = this.ficha();
    if (!idNegocio || !ficha) return;

    this.guardando.set(true);
    try {
      await this.api.eliminar(ficha.id_evento, idNegocio);
      await this.router.navigate(['/dashboard']);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos eliminar el evento.'));
      this.borrando.set(false);
    } finally {
      this.guardando.set(false);
    }
  }

  // ── Presentación ────────────────────────────────────────────────────────

  /** El `<select>` trabaja en texto; el catálogo, en números. La conversión vive aquí. */
  esJuego(idJuego: number): boolean {
    return this.form().id_juego === String(idJuego);
  }

  etiquetaEstado(estado: string): string {
    const mapa: Record<string, string> = {
      borrador: 'Borrador',
      publicado: 'Publicado',
      inscripcion_abierta: 'Inscripciones abiertas',
      inscripcion_cerrada: 'Inscripciones cerradas',
      en_curso: 'En curso',
      finalizado: 'Finalizado',
      cancelado: 'Cancelado',
      archivado: 'Archivado',
    };
    return mapa[estado] ?? estado;
  }

  textoAccion(estado: string, actual?: string): string {
    // Desde «en curso», ir a «inscripciones cerradas» es VOLVER atrás, no cerrar nada.
    if (actual === 'en_curso' && estado === 'inscripcion_cerrada') return 'Volver a inscripciones cerradas';
    const mapa: Record<string, string> = {
      publicado: 'Publicar',
      inscripcion_abierta: 'Abrir inscripciones',
      inscripcion_cerrada: 'Cerrar inscripciones',
      en_curso: 'Empezar el torneo',
      finalizado: 'Finalizar',
      cancelado: 'Cancelar el evento',
      archivado: 'Archivar',
      borrador: 'Volver a borrador',
    };
    return mapa[estado] ?? estado;
  }

  private mensaje(err: unknown, porDefecto: string): string {
    const e = err as {
      error?: { message?: string; data?: { falta?: string[] }; errors?: { msg?: string; path?: string }[] };
    };
    const falta = e?.error?.data?.falta;
    if (falta?.length) return `Falta ${falta.join(', ')}.`;
    // Un 422 de validación trae el campo exacto: «Parámetros inválidos» a secas no dice cuál.
    const campo = e?.error?.errors?.find((x) => x.msg && x.msg !== 'Invalid value');
    if (campo?.msg) return campo.msg;
    const crudo = e?.error?.errors?.[0]?.path;
    if (crudo) return `Revisa el campo «${crudo.replace(/_/g, ' ')}».`;
    return e?.error?.message || porDefecto;
  }
}

// ── El formulario ─────────────────────────────────────────────────────────

interface FormEvento {
  nombre: string;
  descripcion: string;
  reglamento: string;
  premios: string;
  visibilidad: string;
  es_prueba: boolean;
  presencia: string;
  lugar: string;
  ciudad: string;
  enlace_virtual: string;
  fecha_inicio: string;
  fecha_fin: string;
  inscripcion_desde: string;
  inscripcion_hasta: string;
  cupo_maximo: string;
  permite_lista_espera: boolean;
  inscripcion_aprobacion: boolean;
  admite_menores: boolean;
  politica_url: string;
  premios_estilo: string;
  premios_lista: PremioItem[];
  pide_movil: string;
  pide_email: string;
  etiqueta_nombre: string;
  ayuda_nombre: string;
  tipo_participante: string;
  jugadores_titulares: string;
  jugadores_suplentes: string;
  id_juego: string;
  juego_otro: string;
  reporta_resultado: string;
  minutos_confirmacion: string;
  checkin_minutos_antes: string;
  confirmacion_rival: boolean;
  avisos_correo: boolean;
  seleccion_campeon: string;
  campeon_roles: string[];
  campeon_espejo: boolean;
  campeon_rerolls: number;
  mapa_modo: string;
  mapa_pool: string[];
  plantilla: string;
  color_primario: string;
  color_acento: string;
  logo_url: string;
  portada_url: string;
  og_descripcion: string;
}

function formVacio(): FormEvento {
  return {
    nombre: '', descripcion: '', reglamento: '', premios: '',
    visibilidad: 'publico', es_prueba: false, presencia: 'virtual', lugar: '', ciudad: '', enlace_virtual: '',
    fecha_inicio: '', fecha_fin: '', inscripcion_desde: '', inscripcion_hasta: '',
    cupo_maximo: '', permite_lista_espera: true, inscripcion_aprobacion: false,
    admite_menores: false, politica_url: '',
    pide_movil: 'obligatorio', pide_email: 'opcional', etiqueta_nombre: '', ayuda_nombre: '',
    premios_estilo: 'campeon', premios_lista: [],
    tipo_participante: 'individual', jugadores_titulares: '', jugadores_suplentes: '0',
    id_juego: '', juego_otro: '',
    reporta_resultado: 'participante', minutos_confirmacion: '30', checkin_minutos_antes: '',
    confirmacion_rival: false, avisos_correo: true, seleccion_campeon: '', campeon_roles: [], campeon_espejo: true, campeon_rerolls: 0,
    mapa_modo: '', mapa_pool: [],
    plantilla: 'nocturna', color_primario: '', color_acento: '',
    logo_url: '', portada_url: '', og_descripcion: '',
  };
}

function aFormulario(f: EventoFicha): FormEvento {
  return {
    nombre: f.nombre ?? '',
    descripcion: f.descripcion ?? '',
    reglamento: f.reglamento ?? '',
    premios: f.premios ?? '',
    visibilidad: f.visibilidad,
    es_prueba: f.es_prueba === true,
    presencia: f.presencia,
    lugar: f.lugar ?? '',
    ciudad: f.ciudad ?? '',
    enlace_virtual: f.enlace_virtual ?? '',
    fecha_inicio: aCampoFecha(f.fecha_inicio),
    fecha_fin: aCampoFecha(f.fecha_fin),
    inscripcion_desde: aCampoFecha(f.inscripcion_desde),
    inscripcion_hasta: aCampoFecha(f.inscripcion_hasta),
    cupo_maximo: f.cupo_maximo === null ? '' : String(f.cupo_maximo),
    permite_lista_espera: f.permite_lista_espera !== false,
    inscripcion_aprobacion: f.inscripcion_aprobacion === true,
    admite_menores: f.admite_menores === true,
    politica_url: f.politica_url ?? '',
    // Un evento de antes trae los premios en texto: se convierten en filas al abrirlo.
    premios_estilo: f.premios_estilo ?? 'campeon',
    premios_lista: f.premios_lista?.length ? f.premios_lista.map((p) => ({ ...p })) : listaDesdeTexto(f.premios),
    pide_movil: f.pide_movil ?? 'obligatorio',
    pide_email: f.pide_email ?? 'opcional',
    etiqueta_nombre: f.etiqueta_nombre ?? '',
    ayuda_nombre: f.ayuda_nombre ?? '',
    tipo_participante: f.tipo_participante,
    jugadores_titulares: f.jugadores_titulares === null ? '' : String(f.jugadores_titulares),
    jugadores_suplentes: f.jugadores_suplentes === null ? '0' : String(f.jugadores_suplentes),
    id_juego: f.id_juego === null ? '' : String(f.id_juego),
    juego_otro: f.juego_otro ?? '',
    reporta_resultado: f.reporta_resultado,
    minutos_confirmacion: String(f.minutos_confirmacion ?? 30),
    checkin_minutos_antes: f.checkin_minutos_antes === null ? '' : String(f.checkin_minutos_antes),
    confirmacion_rival: f.confirmacion_rival === true,
    avisos_correo: f.avisos_correo !== false,
    seleccion_campeon: f.seleccion_campeon ?? '',
    campeon_roles: [...(f.campeon_roles ?? [])],
    campeon_espejo: f.campeon_espejo !== false,
    campeon_rerolls: Number(f.campeon_rerolls) || 0,
    mapa_modo: f.mapa_modo ?? '',
    mapa_pool: [...(f.mapa_pool ?? [])],
    plantilla: f.plantilla ?? 'nocturna',
    color_primario: f.color_primario ?? '',
    color_acento: f.color_acento ?? '',
    logo_url: f.logo_url ?? '',
    portada_url: f.portada_url ?? '',
    og_descripcion: f.og_descripcion ?? '',
  };
}

/**
 * Del formulario al API.
 *
 * `''` se manda como `null` y eso **vacía** el campo: es lo correcto aquí porque la pantalla pinta
 * todos los campos, así que un hueco en blanco es una decisión de la persona, no una ausencia.
 *
 * `tipo_participante` solo viaja si no cambió o si el evento está vacío: el backend lo rechaza con
 * gente dentro, y mandarlo igual convertiría un guardado normal en un error.
 */
/**
 * «Riot ID» → `riot_id`. Es un identificador, no una etiqueta: va en el JSONB de la respuesta y
 * en la cabecera del CSV, así que sin tildes, sin eñes y sin espacios.
 */
function aClaveDeCampo(etiqueta: string): string {
  return String(etiqueta || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^([0-9])/, 'c$1')
    .slice(0, 40);
}

function seleccionValida(form: FormEvento): string {
  const v = form.seleccion_campeon;
  if (form.tipo_participante === 'equipo') return v === 'draft' || v === 'libre' ? v : '';
  return v === 'aleatorio' || v === 'eleccion' ? v : '';
}

function aPayload(form: FormEvento, ficha: EventoFicha): Record<string, unknown> {
  return {
    nombre: String(form.nombre ?? '').trim(),
    descripcion: textoONull(form.descripcion),
    reglamento: textoONull(form.reglamento),
    // El texto se sigue guardando, derivado de la lista: lo leen la vista previa del enlace y
    // cualquier pantalla que no sepa del editor.
    premios: textoONull(textoDePremios(form.premios_lista, form.premios_estilo as EstiloPremios)),
    premios_estilo: form.premios_estilo || 'campeon',
    premios_lista: form.premios_lista
      .filter((p) => p.premio.trim() && (p.puesto !== null || (p.titulo ?? '').trim()))
      .map((p) => ({ puesto: p.puesto, titulo: p.titulo?.trim() || null, premio: p.premio.trim() })),

    visibilidad: form.visibilidad,
    es_prueba: form.es_prueba,
    presencia: form.presencia,
    lugar: textoONull(form.lugar),
    ciudad: textoONull(form.ciudad),
    enlace_virtual: textoONull(form.enlace_virtual),

    fecha_inicio: deCampoFecha(form.fecha_inicio),
    fecha_fin: deCampoFecha(form.fecha_fin),
    inscripcion_desde: deCampoFecha(form.inscripcion_desde),
    inscripcion_hasta: deCampoFecha(form.inscripcion_hasta),

    cupo_maximo: numeroONull(form.cupo_maximo),
    permite_lista_espera: form.permite_lista_espera,
    inscripcion_aprobacion: form.inscripcion_aprobacion,
    admite_menores: form.admite_menores,
    politica_url: textoONull(form.politica_url),
    pide_movil: form.pide_movil || 'obligatorio',
    pide_email: form.pide_email || 'opcional',
    etiqueta_nombre: textoONull(form.etiqueta_nombre),
    ayuda_nombre: textoONull(form.ayuda_nombre),

    tipo_participante: form.tipo_participante || ficha.tipo_participante,
    jugadores_titulares: numeroONull(form.jugadores_titulares),
    jugadores_suplentes: numeroONull(form.jugadores_suplentes) ?? 0,

    id_juego: numeroONull(form.id_juego),
    juego_otro: textoONull(form.juego_otro),

    reporta_resultado: form.reporta_resultado,
    minutos_confirmacion: numeroONull(form.minutos_confirmacion) ?? 30,
    checkin_minutos_antes: numeroONull(form.checkin_minutos_antes),
    confirmacion_rival: form.confirmacion_rival,
    avisos_correo: form.avisos_correo,
    // Lo de campeones depende del tipo de participante: un «aleatorio» que quedó de cuando el
    // torneo era 1v1 no se manda en uno de equipos.
    seleccion_campeon: seleccionValida(form) || null,
    campeon_roles: form.campeon_roles.length ? form.campeon_roles : null,
    campeon_espejo: form.campeon_espejo,
    campeon_rerolls: Math.max(0, Math.min(5, Math.trunc(Number(form.campeon_rerolls) || 0))),
    mapa_modo: form.mapa_modo === 'veto' || form.mapa_modo === 'aleatorio' ? form.mapa_modo : null,
    mapa_pool: form.mapa_pool.length ? form.mapa_pool : null,

    plantilla: form.plantilla,
    color_primario: textoONull(form.color_primario),
    color_acento: textoONull(form.color_acento),
    logo_url: textoONull(form.logo_url),
    portada_url: textoONull(form.portada_url),
    og_descripcion: textoONull(form.og_descripcion),
  };
}

/**
 * Las horas son **hora de pared de Bogotá** (`timestamp without time zone`), y el parser de la
 * conexión las ancla a -05:00, así que el API las entrega en ISO con la Z puesta y cinco horas de
 * más.
 *
 * Para rellenar un `datetime-local` se deshace **exactamente ese anclaje**, no se convierte a la
 * hora local del navegador: un organizador que abra el panel desde otro huso vería todas las horas
 * de su torneo corridas sin haber tocado nada, y peor, las volvería a guardar corridas.
 */
const DESFASE_BOGOTA_MS = -5 * 60 * 60 * 1000;

function aCampoFecha(iso: string | null): string {
  if (!iso) return '';
  const instante = new Date(iso);
  if (Number.isNaN(instante.getTime())) return '';
  return new Date(instante.getTime() + DESFASE_BOGOTA_MS).toISOString().slice(0, 16);
}

/** `2026-12-05T19:00` → `2026-12-05T19:00:00`, sin huso: hora de pared, como la guarda la base. */
function deCampoFecha(valor: string): string | null {
  const limpio = String(valor ?? '').trim();
  return limpio.length ? `${limpio}:00` : null;
}
