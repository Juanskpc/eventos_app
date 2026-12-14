import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';
import { numeroONull, textoONull } from '../../core/campos';
import { esContenido } from '../../core/contenido/contenido';
import { VistaContenido } from '../../core/contenido/vista-contenido';
import { leerRango, urlEmblema } from '../../core/rangos/rangos';
import {
  EventoApiService,
  EventoResumen,
  ListaParticipantes,
  MiembroRoster,
  Participante,
  ParticipanteEntrada,
  PartidoDeRetiro,
} from '../../core/services/evento-api.service';

/**
 * «Participantes»: las inscripciones de un evento y el check-in del día.
 *
 * ## Tres números que no son el mismo
 *
 * Solicitar, tener cupo y haber pasado lista son tres cosas distintas y los tres números nunca
 * coinciden. La cabecera los enseña por separado a propósito: confundirlos es cómo se publica un
 * torneo de 32 al que aparecen 19, con una llave llena de huecos.
 *
 * ## El filtro y el buscador trabajan en el equipo, no en el servidor
 *
 * El API acepta `estado` y `texto` —y los usa cualquier otro cliente—, pero esta pantalla ya tiene
 * la lista entera del evento en memoria, así que filtra aquí. Es la misma lección del buscador del
 * POS en tablet: una petición por tecla se nota en un móvil con mala señal, y los caracteres
 * invisibles de un teclado táctil hacen que la búsqueda del servidor no encuentre lo que se ve en
 * la pantalla.
 *
 * ## Lo que el backend decide y aquí no se repite
 *
 * Qué estados puede tomar una inscripción (`acciones`), si hay cupo, y si la ventana del check-in
 * está abierta. Todo viene en la respuesta. Reimplementarlo en TypeScript sería una segunda
 * fuente de verdad, y se desincronizaría el día que cambie una regla.
 */
@Component({
  selector: 'ev-panel-participantes',
  imports: [DatePipe, FormsModule, NgTemplateOutlet, VistaContenido],
  templateUrl: './participantes.html',
  styleUrl: './participantes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelParticipantes {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EventoApiService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);

  readonly eventos = signal<EventoResumen[]>([]);
  readonly idEvento = signal<number | null>(null);
  readonly lista = signal<ListaParticipantes | null>(null);

  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);

  /** El filtro por estado. `null` = todas; `bajas` agrupa rechazadas y canceladas. */
  readonly filtro = signal<string | null>(null);
  readonly texto = signal('');

  /** El panel de alta o edición. `null` cerrado, `0` alta, un id = esa inscripción. */
  readonly formulario = signal<number | null>(null);
  readonly form = signal<FormParticipante>(formVacio());
  readonly roster = signal<MiembroRoster[]>([]);

  /** Pedir el motivo antes de rechazar o cancelar: un «no» sin motivo no se puede explicar luego. */
  readonly motivoPara = signal<{ id: number; hasta: string } | null>(null);

  /** La baja en pleno torneo que se está preguntando, con lo que perdería. */
  readonly baja = signal<{ id: number; cargando: boolean; partidos: PartidoDeRetiro[] } | null>(null);

  readonly enCurso = computed(() => this.evento()?.estado === 'en_curso');

  /**
   * Las acciones de estado de la fila. Con el torneo en curso, la cancelación de un confirmado la
   * hace «Dar de baja del torneo», que además cierra sus partidos: dos botones para casi lo mismo
   * serían una trampa.
   */
  accionesDe(p: Participante): string[] {
    if (this.enCurso() && p.estado === 'confirmada') return p.acciones.filter((a) => a !== 'cancelada');
    return p.acciones;
  }

  async prepararBaja(p: Participante): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.motivoPara.set(null);
    this.motivo.set('');
    this.baja.set({ id: p.id_participante, cargando: true, partidos: [] });
    try {
      const partidos = await this.api.verRetiro(idEvento, idNegocio, p.id_participante);
      if (this.baja()?.id === p.id_participante) this.baja.set({ id: p.id_participante, cargando: false, partidos });
    } catch (err: unknown) {
      this.baja.set(null);
      this.error.set(this.mensaje(err, 'No pudimos consultar sus partidos pendientes.'));
    }
  }

  async confirmarBaja(): Promise<void> {
    const pendiente = this.baja();
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!pendiente || !idNegocio || !idEvento) return;
    this.guardando.set(true);
    try {
      const r = await this.api.retirar(idEvento, idNegocio, pendiente.id, this.motivo().trim() || null);
      this.error.set(null);
      this.aviso.set(r.avisos.join(' '));
      this.baja.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos darlo de baja.'));
    } finally {
      this.guardando.set(false);
    }
  }
  readonly motivo = signal('');
  readonly borrando = signal<number | null>(null);

  readonly puedeGestionar = computed(() => this.auth.puedeHacer('participantes_gestionar'));
  readonly puedeExportar = computed(() => this.auth.puedeHacer('participantes_exportar'));

  readonly evento = computed(() => this.lista()?.evento ?? null);
  readonly cupos = computed(() => this.lista()?.cupos ?? null);
  readonly esEquipos = computed(() => this.evento()?.tipo_participante === 'equipo');

  /** Lo que se ve, después del filtro y del buscador. */
  readonly visibles = computed(() => {
    const todas = this.lista()?.participantes ?? [];
    const estado = this.filtro();
    const buscado = normalizar(this.texto());

    return todas.filter((p) => {
      if (estado === 'bajas' && p.estado !== 'rechazada' && p.estado !== 'cancelada') return false;
      if (estado && estado !== 'bajas' && p.estado !== estado) return false;
      if (!buscado) return true;
      const enRoster = p.miembros.some((m) => normalizar(m.nombre).includes(buscado));
      return normalizar(p.nombre).includes(buscado)
        || p.telefono_e164.includes(buscado)
        || enRoster;
    });
  });

  readonly total = computed(() => this.lista()?.participantes.length ?? 0);

  readonly bajas = computed(() =>
    (this.lista()?.participantes ?? [])
      .filter((p) => p.estado === 'rechazada' || p.estado === 'cancelada').length,
  );

  constructor() {
    void this.arrancar();
  }

  private idNegocio(): number | null {
    return this.auth.negocio()?.id_negocio ?? null;
  }

  /**
   * Al entrar: la lista de eventos y, si hay uno, sus inscripciones.
   *
   * El evento elegido viaja en la URL (`?evento=12`). Así el enlace que manda el organizador a su
   * staff abre la pantalla que él está viendo, y recargar no lo devuelve al primero de la lista.
   */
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

      if (elegido) {
        await this.elegirEvento(elegido, { sinNavegar: existe });
      } else {
        this.cargando.set(false);
      }
    } catch {
      this.error.set('No pudimos cargar tus eventos.');
      this.cargando.set(false);
    }
  }

  /**
   * Con qué evento abrir cuando la URL no dice ninguno: el que tiene trabajo pendiente.
   *
   * Un organizador con tres torneos al año casi siempre quiere el que está vivo, no el último que
   * creó. El orden es el del trabajo real: inscripciones abiertas, luego cerradas (que es cuando
   * se pasa lista), luego en curso, y si nada de eso hay, el primero de la lista —que el backend
   * ya devuelve por fecha.
   */
  private masRelevante(eventos: EventoResumen[]): number | null {
    const prioridad = ['inscripcion_abierta', 'inscripcion_cerrada', 'en_curso', 'publicado'];
    for (const estado of prioridad) {
      const hallado = eventos.find((e) => e.estado === estado);
      if (hallado) return hallado.id_evento;
    }
    return eventos[0]?.id_evento ?? null;
  }

  /** El `<select>` entrega texto: la plantilla no convierte tipos, eso es trabajo del componente. */
  async cambiarEvento(valor: string): Promise<void> {
    const id = Number(valor);
    if (Number.isFinite(id) && id > 0) await this.elegirEvento(id);
  }

  async elegirEvento(idEvento: number, { sinNavegar = false } = {}): Promise<void> {
    this.idEvento.set(idEvento);
    this.cerrarFormulario();
    this.filtro.set(null);
    this.texto.set('');

    if (!sinNavegar) {
      await this.router.navigate([], {
        relativeTo: this.ruta,
        queryParams: { evento: idEvento },
        replaceUrl: true,
      });
    }
    await this.cargar();
  }

  async cargar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.cargando.set(true);
    try {
      this.lista.set(await this.api.listarParticipantes(idEvento, idNegocio));
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cargar las inscripciones.'));
    } finally {
      this.cargando.set(false);
    }
  }

  // ── Alta y edición ──────────────────────────────────────────────────────

  abrirAlta(): void {
    this.formulario.set(0);
    this.form.set(formVacio());
    this.roster.set(this.esEquipos() ? [miembroVacio(0, true)] : []);
    this.borrando.set(null);
  }

  abrirEdicion(p: Participante): void {
    this.formulario.set(p.id_participante);
    this.form.set({
      nombre: p.nombre,
      telefono: p.telefono_e164,
      email: p.email ?? '',
      estado: p.estado,
      siembra: p.siembra === null ? '' : String(p.siembra),
    });
    this.roster.set(p.miembros.map((m) => ({ ...m })));
    this.borrando.set(null);
  }

  cerrarFormulario(): void {
    this.formulario.set(null);
    this.borrando.set(null);
  }

  /** Teléfono y correo, lo que haya. Vacío si el torneo no los pide. */
  contacto(p: Participante): string {
    return [p.telefono_e164, p.email].filter(Boolean).join(' · ');
  }

  /** Lo que respondió en el formulario: el rango de LoL sale con su emblema. */
  respuestas(p: Participante): { texto: string; emblema: string | null }[] {
    return Object.values(p.datos ?? {})
      .filter((v) => v !== null && v !== '' && typeof v !== 'boolean' && !esContenido(v))
      .map((v) => {
        const r = leerRango(v);
        return { texto: String(v), emblema: r ? urlEmblema(r.nivel.icono) : null };
      });
  }

  /** Los «Texto con imágenes» (la evidencia que pidió el organizador), que se leen en bloque. */
  contenidos(p: Participante): string[] {
    return Object.values(p.datos ?? {}).filter(esContenido) as string[];
  }

  campo<K extends keyof FormParticipante>(clave: K, valor: FormParticipante[K]): void {
    this.form.set({ ...this.form(), [clave]: valor });
  }

  // ── El roster ───────────────────────────────────────────────────────────

  anadirMiembro(suplente = false): void {
    const lista = this.roster();
    const hayCapitan = lista.some((m) => m.es_capitan);
    this.roster.set([...lista, miembroVacio(lista.length, !hayCapitan && !suplente, suplente)]);
  }

  quitarMiembro(indice: number): void {
    this.roster.set(this.roster().filter((_, i) => i !== indice));
  }

  nombreMiembro(indice: number, nombre: string): void {
    this.roster.set(this.roster().map((m, i) => (i === indice ? { ...m, nombre } : m)));
  }

  /** El capitán es uno: marcarlo desmarca al anterior. Dos capitanes son dos accesos. */
  marcarCapitan(indice: number): void {
    this.roster.set(this.roster().map((m, i) => ({ ...m, es_capitan: i === indice })));
  }

  marcarSuplente(indice: number, es: boolean): void {
    this.roster.set(this.roster().map((m, i) => (
      i === indice ? { ...m, es_suplente: es, es_capitan: es ? false : m.es_capitan } : m
    )));
  }

  async guardar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const abierto = this.formulario();
    if (!idNegocio || !idEvento || abierto === null) return;

    const f = this.form();
    // `textoONull` / `numeroONull` y no `.trim()` a secas: un `<input type="number">` con ngModel
    // entrega un NÚMERO aunque el modelo lo declare `string`, y el `.trim()` revienta antes de
    // que salga la petición. Ver `core/campos.ts`.
    const datos: ParticipanteEntrada = {
      nombre: String(f.nombre ?? '').trim(),
      email: textoONull(f.email),
      siembra: numeroONull(f.siembra),
    };
    if (this.esEquipos()) {
      datos.miembros = this.roster()
        .filter((m) => m.nombre.trim().length > 0)
        .map((m, i) => ({ ...m, nombre: m.nombre.trim(), orden: i }));
    }

    this.guardando.set(true);
    try {
      if (abierto === 0) {
        datos.telefono = f.telefono.trim();
        datos.estado = f.estado;
        await this.api.crearParticipante(idEvento, idNegocio, datos);
      } else {
        // El teléfono solo viaja si cambió: el backend resolvería de nuevo la persona y no hay
        // motivo para hacerlo al corregir una tilde del nombre.
        const antes = this.lista()?.participantes.find((p) => p.id_participante === abierto);
        if (antes && f.telefono.trim() !== antes.telefono_e164) datos.telefono = f.telefono.trim();
        await this.api.actualizarParticipante(idEvento, idNegocio, abierto, datos);
      }
      this.cerrarFormulario();
      this.aviso.set(null);
      this.error.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos guardar la inscripción.'));
    } finally {
      this.guardando.set(false);
    }
  }

  // ── Estados ─────────────────────────────────────────────────────────────

  /**
   * Confirmar, mandar a la lista de espera, readmitir.
   *
   * Rechazar y cancelar pasan antes por el motivo: si el participante pregunta por qué, el
   * organizador tiene que poder contestarle, y tres semanas después nadie se acuerda.
   */
  async mover(p: Participante, hasta: string): Promise<void> {
    if (hasta === 'rechazada' || hasta === 'cancelada') {
      this.motivoPara.set({ id: p.id_participante, hasta });
      this.motivo.set('');
      return;
    }
    await this.aplicar(p.id_participante, hasta);
  }

  async confirmarMotivo(): Promise<void> {
    const pendiente = this.motivoPara();
    if (!pendiente) return;
    await this.aplicar(pendiente.id, pendiente.hasta, this.motivo().trim() || undefined);
    this.motivoPara.set(null);
  }

  private async aplicar(idParticipante: number, hasta: string, motivo?: string): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.guardando.set(true);
    try {
      const actualizado = await this.api.cambiarEstadoParticipante(
        idEvento, idNegocio, idParticipante, hasta, motivo,
      );
      this.error.set(null);
      // Los avisos no son errores: «se liberó un cupo y hay 3 en la cola» es trabajo que acaba de
      // aparecer, y se le dice al organizador en vez de promocionar a nadie por su cuenta.
      this.aviso.set(actualizado.avisos?.length ? actualizado.avisos.join(' ') : null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cambiar el estado de la inscripción.'));
      // Un cupo lleno llega con la salida puesta: se ofrece la lista de espera, no un callejón.
      const sugerencia = (err as RespuestaError)?.error?.data?.sugerencia;
      if (sugerencia === 'lista_espera') {
        this.aviso.set('Puedes mandarlo a la lista de espera mientras se libera un cupo.');
      }
    } finally {
      this.guardando.set(false);
    }
  }

  // ── El enlace del capitán ──────────────────────────────────────────────────
  //
  // Se enseña **pegado a su fila** y no en un modal, por lo mismo que el motivo de un rechazo:
  // una ventana flotante tapa justo el nombre de la persona a la que se le va a mandar.
  //
  // Y se enseña una sola vez. Lo que queda guardado es el hash del token, así que esta pantalla
  // es el único sitio del mundo donde ese enlace existe en claro: si el organizador cierra sin
  // copiarlo, pulsa otra vez y sale uno nuevo (y el de antes deja de servir).

  readonly enlaceDe = signal<number | null>(null);
  readonly enlace = signal<string>('');
  readonly enlaceCopiado = signal(false);

  async generarEnlace(p: Participante): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.guardando.set(true);
    this.enlaceCopiado.set(false);
    try {
      const r = await this.api.emitirAcceso(idEvento, p.id_participante, idNegocio);
      // La URL se arma aquí: el backend devuelve la ruta y no el dominio, que depende de dónde
      // esté desplegado el portal y no de dónde esté el API.
      // `portalUrl` ya termina en `/e`. Y el token va en el **fragmento** (#), que el
      // navegador no manda nunca al servidor: así no queda en los logs de acceso ni se cuela en
      // el `Referer` del primer enlace que el capitán pulse dentro.
      this.enlace.set(`${environment.portalUrl}/${r.slug}/yo#c=${r.token}`);
      this.enlaceDe.set(p.id_participante);
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos generar el enlace.'));
    } finally {
      this.guardando.set(false);
    }
  }

  async copiarEnlace(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.enlace());
      this.enlaceCopiado.set(true);
    } catch {
      // Sin permiso de portapapeles (o sin HTTPS) queda el campo para seleccionarlo a mano.
      this.enlaceCopiado.set(false);
    }
  }

  cerrarEnlace(): void {
    this.enlaceDe.set(null);
    this.enlace.set('');
  }

  async pasarLista(p: Participante, presente: boolean): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.guardando.set(true);
    try {
      await this.api.checkin(idEvento, idNegocio, p.id_participante, presente);
      this.error.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos registrar el check-in.'));
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminar(p: Participante): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    this.guardando.set(true);
    try {
      await this.api.eliminarParticipante(idEvento, idNegocio, p.id_participante);
      this.cerrarFormulario();
      this.error.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos eliminar la inscripción.'));
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * Bajar el CSV.
   *
   * Pasa por `HttpClient` porque la ruta pide el Bearer; de ahí el `URL.createObjectURL` y el
   * `revokeObjectURL`, que no es ceremonia: sin él el blob se queda en memoria hasta recargar.
   */
  async exportar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;

    try {
      const blob = await this.api.exportarParticipantes(idEvento, idNegocio);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = `participantes-${this.evento()?.slug ?? 'evento'}.csv`;
      enlace.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos exportar la lista.'));
    }
  }

  // ── Presentación ────────────────────────────────────────────────────────

  etiqueta(estado: string): string {
    const mapa: Record<string, string> = {
      solicitada: 'Solicitada',
      confirmada: 'Confirmada',
      lista_espera: 'En espera',
      rechazada: 'Rechazada',
      cancelada: 'Cancelada',
    };
    return mapa[estado] ?? estado;
  }

  /** El texto del botón de cada acción. El backend dice cuáles existen; aquí solo se nombran. */
  textoAccion(estado: string): string {
    const mapa: Record<string, string> = {
      confirmada: 'Confirmar',
      lista_espera: 'A lista de espera',
      rechazada: 'Rechazar',
      cancelada: 'Cancelar',
      solicitada: 'Readmitir',
    };
    return mapa[estado] ?? estado;
  }

  /** El roster en una línea: «Capi, Dos, Tres · 1 suplente». */
  resumenRoster(p: Participante): string {
    if (!p.miembros.length) return 'Sin jugadores todavía';
    const titulares = p.miembros.filter((m) => !m.es_suplente).map((m) => m.nombre);
    const suplentes = p.miembros.filter((m) => m.es_suplente).length;
    const cola = suplentes === 0 ? '' : ` · ${suplentes} suplente${suplentes === 1 ? '' : 's'}`;
    return titulares.join(', ') + cola;
  }

  /** Solo se borra lo que nunca tuvo cupo; el resto se cancela, que deja rastro. */
  sePuedeBorrar(p: Participante): boolean {
    return !p.fecha_confirmacion && !p.en_competicion;
  }

  nombreEvento(e: EventoResumen): string {
    return e.nombre;
  }

  private mensaje(err: unknown, porDefecto: string): string {
    const e = err as RespuestaError;
    return e?.error?.message || porDefecto;
  }
}

interface FormParticipante {
  nombre: string;
  telefono: string;
  email: string;
  estado: string;
  siembra: string;
}

interface RespuestaError {
  error?: { message?: string; code?: string; data?: { sugerencia?: string } };
}

function formVacio(): FormParticipante {
  return { nombre: '', telefono: '', email: '', estado: 'confirmada', siembra: '' };
}

function miembroVacio(orden: number, capitan = false, suplente = false): MiembroRoster {
  return {
    nombre: '',
    es_capitan: capitan,
    es_suplente: suplente,
    telefono_e164: null,
    datos: {},
    orden,
  };
}

/** Sin tildes y en minúsculas, para que buscar «sofi» encuentre «Sofí». */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}
