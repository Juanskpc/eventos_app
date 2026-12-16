import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models';

/** Lo que el panel necesita de cada evento en la lista. */
export interface EventoResumen {
  id_evento: number;
  slug: string;
  nombre: string;
  estado: string;
  visibilidad: string;
  presencia: string;
  fecha_inicio: string | null;
  inscripcion_hasta: string | null;
  cupo_maximo: number | null;
  tipo_participante: string;
  portada_url: string | null;
  modalidad: string;
  modalidad_nombre: string;
  usa_competicion: boolean;
  juego: string | null;
  juego_otro: string | null;
  confirmados: number;
  pendientes: number;
  en_espera: number;
  es_publico: boolean;
  admite_inscripcion: boolean;
  /** Prueba = no sale en la portada de EscalApp Eventos (sigue teniendo su página). */
  es_prueba?: boolean;
}

/**
 * La ficha completa del evento: todas las columnas que el panel edita, más lo que el backend
 * calcula y que aquí **no se vuelve a calcular** — los contadores y, sobre todo, `acciones`, que
 * dice a qué estados se puede mover y qué falta para cada uno.
 */
/**
 * Un campo del formulario de inscripción, como lo guarda el organizador.
 *
 * A diferencia de la versión pública, esta **sí** lleva `id_campo`: es la del panel, y la lista
 * se guarda entera de una vez (ver `guardarFormulario`).
 */
export interface CampoEvento {
  id_campo?: number;
  clave: string;
  etiqueta: string;
  ayuda: string | null;
  tipo: 'texto' | 'numero' | 'email' | 'telefono' | 'seleccion' | 'casilla' | 'rango' | 'contenido' | 'riot_id';
  opciones: string[] | null;
  obligatorio: boolean;
  por_jugador: boolean;
  orden: number;
}

export interface AnuncioPanel {
  id_anuncio: number;
  titulo: string;
  cuerpo: string | null;
  fijado: boolean;
  fecha_creacion: string;
  autor: string | null;
}

export interface PatrocinadorPanel {
  id_patrocinador?: number;
  nombre: string;
  logo_url: string | null;
  enlace_url: string | null;
  nivel: string | null;
  orden?: number;
}

/** Lo que la vista «Página pública» necesita: los avisos, los patrocinadores y el cartel. */
export interface PaginaPanel {
  evento: {
    id_evento: number;
    slug: string;
    nombre: string;
    estado: string;
    es_publico: boolean;
    fecha_inicio: string | null;
    inscripcion_hasta: string | null;
    presencia: string;
    lugar: string | null;
    ciudad: string | null;
    premios: string | null;
    plantilla: string;
    color_primario: string | null;
    color_acento: string | null;
    logo_url: string | null;
    portada_url: string | null;
    cupo_maximo: number | null;
    tipo_participante: string;
  };
  cupos: { confirmados: number; pendientes: number; en_espera: number; con_checkin: number };
  anuncios: AnuncioPanel[];
  patrocinadores: PatrocinadorPanel[];
}

export interface EventoFicha {
  id_evento: number;
  id_negocio: number;
  slug: string;
  nombre: string;
  estado: string;
  descripcion: string | null;
  reglamento: string | null;
  premios: string | null;

  visibilidad: string;
  es_prueba?: boolean;
  presencia: string;
  lugar: string | null;
  ciudad: string | null;
  enlace_virtual: string | null;

  fecha_inicio: string | null;
  fecha_fin: string | null;
  inscripcion_desde: string | null;
  inscripcion_hasta: string | null;

  cupo_maximo: number | null;
  permite_lista_espera: boolean;
  /** true: cada inscripción pública cae en «solicitada» y el organizador decide. */
  inscripcion_aprobacion: boolean;
  /** Si el torneo admite menores de edad. Apagado por defecto. */
  admite_menores: boolean;
  /** La política de datos del ORGANIZADOR, que es el Responsable. */
  politica_url: string | null;
  /** Qué datos básicos pide la inscripción (2026-12-10). Opcionales: un backend anterior no los trae. */
  pide_movil?: 'obligatorio' | 'opcional' | 'no';
  pide_email?: 'obligatorio' | 'opcional' | 'no';
  etiqueta_nombre?: string | null;
  ayuda_nombre?: string | null;
  premios_estilo?: 'campeon' | 'puesto';
  premios_lista?: { puesto: number | null; titulo: string | null; premio: string }[] | null;

  tipo_participante: string;
  jugadores_titulares: number | null;
  jugadores_suplentes: number | null;

  id_modalidad: number;
  id_juego: number | null;
  juego_otro: string | null;

  reporta_resultado: string;
  minutos_confirmacion: number;
  checkin_minutos_antes: number | null;
  /** true: el rival confirma el reporte. false (de serie): un reporte cierra y se reclama con evidencia. */
  confirmacion_rival?: boolean;
  /** Avisos por correo a los capitanes con el correo comprobado. */
  avisos_correo?: boolean;
  /** LoL: aleatorio / eleccion (1v1), draft / libre (equipos). null = no aplica. */
  seleccion_campeon?: SeleccionCampeon | null;
  campeon_roles?: RolCampeon[] | null;
  campeon_espejo?: boolean;
  /** Re-roll por jugador y por juego en el sorteo de campeón (0..5). */
  campeon_rerolls?: number;
  /** Valorant: cómo se eligen los mapas (veto en sala o al azar) y cuáles entran. */
  mapa_modo?: 'veto' | 'aleatorio' | null;
  mapa_pool?: string[] | null;

  plantilla: string;
  color_primario: string | null;
  color_acento: string | null;
  logo_url: string | null;
  portada_url: string | null;
  og_descripcion: string | null;

  es_publico: boolean;
  admite_inscripcion: boolean;

  participantes: {
    confirmados: number;
    pendientes: number;
    en_espera: number;
    con_checkin: number;
  };
  /** Qué puede hacer el organizador ahora mismo y, si no puede, qué le falta. */
  acciones: Array<{
    estado: string;
    permitida: boolean;
    motivo: string | null;
    falta: string[];
  }>;
}

/** Un jugador del roster. En un torneo individual esta lista está vacía, no ausente. */
export interface MiembroRoster {
  id_miembro?: number;
  nombre: string;
  es_capitan: boolean;
  es_suplente: boolean;
  telefono_e164: string | null;
  datos: Record<string, unknown>;
  orden: number;
}

export interface Participante {
  id_participante: number;
  nombre: string;
  estado: string;
  motivo: string | null;
  telefono_e164: string;
  email: string | null;
  checkin_en: string | null;
  /** De dónde salió: la escribió el staff («panel») o el propio participante («publico»). */
  origen?: 'panel' | 'publico';
  /** Cuándo entró el capitán con su enlace. `null` = nunca lo abrió. */
  ultimo_acceso_en?: string | null;
  /** Lo que declaró al inscribirse. `null` = no se le preguntó. */
  es_menor?: boolean | null;
  acudiente_nombre?: string | null;
  acudiente_telefono?: string | null;
  autorizacion_en?: string | null;
  siembra: number | null;
  datos: Record<string, unknown>;
  fecha_solicitud: string;
  fecha_confirmacion: string | null;
  id_persona_negocio: string | null;
  miembros_total: number;
  titulares: number;
  suplentes: number;
  en_competicion: boolean;
  miembros: MiembroRoster[];
  /** Los estados a los que esta inscripción puede pasar. Sale del módulo puro del backend. */
  acciones: string[];
  ocupa_cupo: boolean;
  roster_completo: boolean;
  /** Solo en la respuesta de un cambio de estado: lo que hay que saber después de hacerlo. */
  avisos?: string[];
}

/** El contexto del evento que la pantalla de participantes necesita para decidir qué ofrecer. */
export interface EventoDeParticipantes {
  id_evento: number;
  slug: string;
  nombre: string;
  estado: string;
  tipo_participante: string;
  jugadores_titulares: number | null;
  jugadores_suplentes: number | null;
  cupo_maximo: number | null;
  permite_lista_espera: boolean;
  fecha_inicio: string | null;
  checkin_minutos_antes: number | null;
  admite_gestion: boolean;
  /** Que el evento PIDA check-in y que la ventana esté abierta son dos cosas distintas. */
  checkin: { configurado: boolean; abre: string | null; abierta: boolean };
}

export interface CuposEvento {
  confirmados: number;
  pendientes: number;
  en_espera: number;
  con_checkin: number;
  cupo_maximo: number | null;
  /** `null` = sin tope. No es cero ni un número grande. */
  libres: number | null;
}

export interface ListaParticipantes {
  evento: EventoDeParticipantes;
  cupos: CuposEvento;
  participantes: Participante[];
}

/** Lo que el panel manda al inscribir o editar. */
export interface ParticipanteEntrada {
  nombre?: string;
  telefono?: string;
  email?: string | null;
  estado?: string;
  siembra?: number | null;
  datos?: Record<string, unknown>;
  miembros?: Array<Partial<MiembroRoster>>;
}

// ── Competición ─────────────────────────────────────────────────────────

/** Una fase del torneo. `partidos`, `cerrados` y los demás contadores solo vienen en la lista. */
export interface Fase {
  id_fase: number;
  id_evento: number;
  orden: number;
  nombre: string;
  formato: string;
  mejor_de: number;
  clasifican: number | null;
  rondas: number | null;
  tercer_puesto: boolean;
  siembra: string;
  /** Texto, no número: es un `BIGINT` y en JSON perdería precisión. */
  semilla: string | null;
  desempates: string[] | null;
  estado: string;
  /** Puntos, vueltas y «mejor de» de semifinal y final (2026-12-10). */
  config?: {
    puntos?: { victoria?: number; empate?: number; derrota?: number };
    vueltas?: number;
    mejor_de_semifinal?: number;
    mejor_de_final?: number;
  };
  /** Los puntos con los que cuenta la tabla, ya resueltos (los suyos o los del formato). */
  puntos?: { victoria: number; empate: number; derrota: number };

  partidos?: number;
  cerrados?: number;
  en_disputa?: number;
  ronda_maxima?: number;
  participantes?: number;
}

/** Una fila de la tabla. En una llave, `puntos` son victorias y `desempate` va vacío. */
export interface FilaClasificacion {
  id_participante: number;
  nombre: string;
  siembra: number | null;
  puntos: number;
  victorias: number;
  derrotas: number;
  empates: number;
  partidas_ganadas: number;
  partidas_perdidas: number;
  desempate: Record<string, number>;
  /** `null` mientras el puesto no esté decidido. No es un 0 ni un 1 provisional. */
  posicion_final: number | null;
  clasificado: boolean;
  eliminado_en_ronda: number | null;
}

export interface PartidoEvento {
  id_partido: number;
  id_fase: number;
  ronda: number;
  orden_en_ronda: number;
  llave: string | null;
  estado: string;
  mejor_de: number;
  marcador_a: number;
  marcador_b: number;
  id_participante_a: number | null;
  id_participante_b: number | null;
  nombre_a: string | null;
  nombre_b: string | null;
  /** Lo que se pinta mientras el hueco está vacío: «Ganador de Cuartos de final 2». */
  origen_a: string | null;
  origen_b: string | null;
  id_ganador: number | null;
  programado_en: string | null;
  estacion: string | null;
  enlace: string | null;
  nota_staff: string | null;
  reportado_en: string | null;
  confirmado_en: string | null;
  /** Calculados por el backend: el nombre de la ronda depende de cuántas tiene la fase. */
  nombre_ronda: string;
  cerrado: boolean;
  confirmacion: { vence: string; vencida: boolean; minutos_restantes: number } | null;
  fase_nombre?: string;
  formato?: string;
  /** Campeones sorteados por juego (claves de Data Dragon). */
  campeones?: { numero: number; a: string; b: string }[] | null;
  /** Salas de draft abiertas, por juego de la serie. */
  drafts?: { numero: number; id_draft: number; estado: string }[] | null;
  sorteos?: { numero: number; id_sorteo: number; estado: string }[] | null;
  /** Valorant: la sala de veto de la serie y los mapas sorteados (modo aleatorio). */
  veto?: { id_veto: number; estado: string } | null;
  mapas?: { numero: number; clave: string }[] | null;
  reclamos_abiertos?: number;
}

export type SeleccionCampeon = 'aleatorio' | 'eleccion' | 'draft' | 'libre';
export type RolCampeon = 'top' | 'jungla' | 'mid' | 'adc' | 'soporte'
  | 'duelista' | 'iniciador' | 'controlador' | 'centinela';

/** Un mapa del catálogo (Valorant). */
export interface MapaCatalogo {
  clave: string;
  nombre: string;
  tipo: 'competitivo' | 'escaramuza';
  sitios: string | null;
  imagen: string;
  miniatura: string;
}

export interface Campeon {
  clave: string;
  nombre: string;
  titulo: string | null;
  roles: RolCampeon[];
  imagen: string;
  splash: string;
  retrato: string;
}

export interface ReclamoPanel {
  id_reclamo: number;
  id_partido: number;
  fase: string;
  ronda: number;
  nombre_a: string | null;
  nombre_b: string | null;
  mejor_de: number;
  reclamante: string;
  reclama_lado: 'a' | 'b';
  resultado_actual: { a: number; b: number; estado: string };
  propone: { a: number; b: number } | null;
  texto: string;
  imagenes: string[];
  estado: 'abierto' | 'corregido' | 'descartado';
  respuesta: string | null;
  creado_en: string;
  resuelto_en: string | null;
}

export interface PartidoDeRetiro {
  id_partido: number;
  ronda: number;
  fase: string;
  formato: string;
  rival: string | null;
}

export interface RondaConPartidos {
  ronda: number;
  llave: string | null;
  nombre: string;
  partidos: PartidoEvento[];
}

/** Qué se puede hacer ahora mismo, y qué falta cuando no. Lo decide el backend. */
export interface AccionesFase {
  generar: { puede: boolean; falta: string[] };
  siguiente_ronda: { puede: boolean; falta: string[]; visible: boolean };
  reiniciar: { puede: boolean; partidos_a_borrar: number };
  partidos_abiertos: number;
  partidos_en_disputa: number;
  ronda_maxima: number;
}

export interface ListaFases {
  evento: {
    id_evento: number;
    nombre: string;
    estado: string;
    tipo_participante: string;
    reporta_resultado: string;
    minutos_confirmacion: number;
    puede_generar: boolean;
    slug?: string;
    seleccion_campeon?: SeleccionCampeon | null;
    mapa_modo?: 'veto' | 'aleatorio' | null;
    juego?: string | null;
  };
  formatos: string[];
  fases: Fase[];
}

export interface DetalleFase {
  fase: Fase;
  evento: {
    id_evento: number;
    nombre: string;
    estado: string;
    reporta_resultado: string;
    minutos_confirmacion: number;
  };
  clasificacion: FilaClasificacion[];
  rondas: RondaConPartidos[];
  acciones: AccionesFase;
  avisos?: string[];
  semilla?: number | null;
}

/** Lo que el panel manda al crear o configurar una fase. */
export interface FaseEntrada {
  formato?: string;
  nombre?: string | null;
  orden?: number;
  mejor_de?: number;
  clasifican?: number | null;
  rondas?: number | null;
  tercer_puesto?: boolean;
  siembra?: string;
  desempates?: string[] | null;
  puntos_victoria?: number | null;
  puntos_empate?: number | null;
  puntos_derrota?: number | null;
  vueltas?: number | null;
  mejor_de_semifinal?: number | null;
  mejor_de_final?: number | null;
}

export interface Modalidad {
  id_modalidad: number;
  clave: string;
  nombre: string;
  descripcion: string | null;
  icono: string | null;
  usa_competicion: boolean;
}

export interface Juego {
  id_juego: number;
  clave: string;
  nombre: string;
  icono: string | null;
  jugadores_por_lado: number;
}

/**
 * El API del panel del organizador.
 *
 * Todas las llamadas mandan `id_negocio`: el backend verifica la pertenencia (ADR-002) **y**
 * filtra por él en cada consulta. Son dos cosas distintas y las dos hacen falta — sin la segunda,
 * mandar el negocio propio con el id de un evento ajeno colaría.
 */
@Injectable({ providedIn: 'root' })
export class EventoApiService {
  private readonly http = inject(HttpClient);

  async catalogo(): Promise<{ modalidades: Modalidad[]; juegos: Juego[] }> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<{ modalidades: Modalidad[]; juegos: Juego[] }>>(
        `${environment.apiUrl}/catalogo`,
      ),
    );
    return res.data;
  }

  async listar(idNegocio: number, incluirArchivados = false): Promise<EventoResumen[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<EventoResumen[]>>(
        `${environment.apiUrl}?id_negocio=${idNegocio}&archivados=${incluirArchivados}`,
      ),
    );
    return res.data ?? [];
  }

  async crear(idNegocio: number, modalidad: string, nombre: string): Promise<EventoResumen> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<EventoResumen>>(environment.apiUrl, {
        id_negocio: idNegocio, modalidad, nombre,
      }),
    );
    return res.data;
  }

  /**
   * Mueve el ciclo de vida. El backend contesta **qué falta** cuando no se puede
   * (`data.falta`), así que el error se le enseña al organizador tal cual: «Para publicar falta
   * la fecha de inicio y el enlace de la sala».
   */
  async cambiarEstado(idEvento: number, idNegocio: number, estado: string): Promise<EventoResumen> {
    const res = await firstValueFrom(
      this.http.patch<ApiResponse<EventoResumen>>(`${environment.apiUrl}/${idEvento}/estado`, {
        id_negocio: idNegocio, estado,
      }),
    );
    return res.data;
  }

  /** La ficha completa, con los contadores y las transiciones posibles desde donde está. */
  async detalle(idEvento: number, idNegocio: number): Promise<EventoFicha> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<EventoFicha>>(
        `${environment.apiUrl}/${idEvento}?id_negocio=${idNegocio}`,
      ),
    );
    return res.data;
  }

  /**
   * Guardar la ficha.
   *
   * Lo que no viaja **no se toca** (el backend distingue «no vino» de `null`), así que el panel
   * manda solo los campos que la pantalla pinta. El estado no entra aquí: se mueve por su ruta.
   */
  async actualizar(
    idEvento: number, idNegocio: number, datos: Record<string, unknown>,
  ): Promise<EventoFicha> {
    const res = await firstValueFrom(
      this.http.put<ApiResponse<EventoFicha>>(`${environment.apiUrl}/${idEvento}`, {
        id_negocio: idNegocio, ...datos,
      }),
    );
    return res.data;
  }

  /** Los campos del formulario de inscripción de este evento, en su orden. */
  async formulario(idEvento: number, idNegocio: number): Promise<CampoEvento[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<{ campos: CampoEvento[] }>>(
        `${environment.apiUrl}/${idEvento}/formulario?id_negocio=${idNegocio}`,
      ),
    );
    return res.data.campos;
  }

  /**
   * Guardar el formulario **entero**.
   *
   * Se manda la lista completa, no un campo a la vez: el editor es una lista donde se añade, se
   * quita y se reordena, y casar fila por fila obligaría a distinguir «renombré este» de «borré
   * uno y creé otro». Lo que se conserva es la `clave`, que es con lo que están guardadas las
   * respuestas de quienes ya se inscribieron.
   *
   * `avisos` trae lo que el organizador debería saber antes de irse de la pantalla: por ejemplo,
   * que quitó un campo que doce inscripciones ya habían contestado.
   */
  async guardarFormulario(
    idEvento: number, idNegocio: number, campos: CampoEvento[],
  ): Promise<{ campos: CampoEvento[]; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.put<ApiResponse<{ campos: CampoEvento[]; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/formulario`,
        { id_negocio: idNegocio, campos },
      ),
    );
    return res.data;
  }

    /**
   * Emite —o regenera— el enlace de invitación del evento. El token sale en claro una sola vez.
   */
  async invitar(
    idEvento: number, idNegocio: number,
  ): Promise<{ token: string; slug: string; ruta: string }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ token: string; slug: string; ruta: string }>>(
        `${environment.apiUrl}/${idEvento}/invitacion`, { id_negocio: idNegocio },
      ),
    );
    return res.data;
  }

  async retirarInvitacion(idEvento: number, idNegocio: number): Promise<void> {
    await firstValueFrom(
      this.http.delete<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/invitacion?id_negocio=${idNegocio}`,
      ),
    );
  }

  // ── La página pública ────────────────────────────────────────────────────

  async pagina(idEvento: number, idNegocio: number): Promise<PaginaPanel> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<PaginaPanel>>(
        `${environment.apiUrl}/${idEvento}/pagina?id_negocio=${idNegocio}`,
      ),
    );
    return res.data;
  }

  async crearAnuncio(
    idEvento: number, idNegocio: number, datos: { titulo: string; cuerpo: string | null; fijado: boolean },
  ): Promise<{ id_anuncio: number; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ id_anuncio: number; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/anuncios`, { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }

  async actualizarAnuncio(
    idEvento: number, idNegocio: number, idAnuncio: number,
    datos: { titulo: string; cuerpo: string | null; fijado: boolean },
  ): Promise<void> {
    await firstValueFrom(
      this.http.put<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/anuncios/${idAnuncio}`,
        { id_negocio: idNegocio, ...datos },
      ),
    );
  }

  async eliminarAnuncio(idEvento: number, idNegocio: number, idAnuncio: number): Promise<void> {
    await firstValueFrom(
      this.http.delete<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/anuncios/${idAnuncio}?id_negocio=${idNegocio}`,
      ),
    );
  }

  /** La lista entera de patrocinadores. Ver `paginaService.guardarPatrocinadores`. */
  async guardarPatrocinadores(
    idEvento: number, idNegocio: number, patrocinadores: PatrocinadorPanel[],
  ): Promise<PaginaPanel> {
    const res = await firstValueFrom(
      this.http.put<ApiResponse<PaginaPanel>>(
        `${environment.apiUrl}/${idEvento}/patrocinadores`,
        { id_negocio: idNegocio, patrocinadores },
      ),
    );
    return res.data;
  }

    async eliminar(idEvento: number, idNegocio: number): Promise<void> {
    await firstValueFrom(
      this.http.delete<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}?id_negocio=${idNegocio}`,
      ),
    );
  }

  // ── Participantes ─────────────────────────────────────────────────────

  /**
   * La lista, el contexto del evento y los contadores **en una sola petición**.
   *
   * No son tres llamadas porque no son tres cosas: el botón «Confirmar» depende del cupo y el de
   * check-in de la ventana. Pedirlos por separado solo conseguiría que la pantalla se contradiga
   * a sí misma mientras carga.
   */
  async listarParticipantes(
    idEvento: number,
    idNegocio: number,
    filtros: { estado?: string | null; texto?: string | null } = {},
  ): Promise<ListaParticipantes> {
    const params = new URLSearchParams({ id_negocio: String(idNegocio) });
    if (filtros.estado) params.set('estado', filtros.estado);
    if (filtros.texto) params.set('texto', filtros.texto);

    const res = await firstValueFrom(
      this.http.get<ApiResponse<ListaParticipantes>>(
        `${environment.apiUrl}/${idEvento}/participantes?${params.toString()}`,
      ),
    );
    return res.data;
  }

  async crearParticipante(
    idEvento: number, idNegocio: number, datos: ParticipanteEntrada,
  ): Promise<Participante> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<Participante>>(
        `${environment.apiUrl}/${idEvento}/participantes`, { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }

  async actualizarParticipante(
    idEvento: number, idNegocio: number, idParticipante: number, datos: ParticipanteEntrada,
  ): Promise<Participante> {
    const res = await firstValueFrom(
      this.http.put<ApiResponse<Participante>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}`,
        { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }

  /**
   * Confirmar, rechazar, mandar a la lista de espera, cancelar.
   *
   * Cuando no se puede, el backend dice por qué **y qué hacer**: un cupo lleno llega con
   * `data.sugerencia = 'lista_espera'`, que es lo que deja ofrecer el botón correcto en vez de un
   * texto largo. Y cuando sí se puede pero hay algo que saber (se liberó un cupo y hay cola), la
   * respuesta trae `avisos`.
   */
  async cambiarEstadoParticipante(
    idEvento: number, idNegocio: number, idParticipante: number, estado: string, motivo?: string,
  ): Promise<Participante> {
    const res = await firstValueFrom(
      this.http.patch<ApiResponse<Participante>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}/estado`,
        { id_negocio: idNegocio, estado, motivo: motivo || null },
      ),
    );
    return res.data;
  }

  async checkin(
    idEvento: number, idNegocio: number, idParticipante: number, presente: boolean,
  ): Promise<Participante> {
    const res = await firstValueFrom(
      this.http.patch<ApiResponse<Participante>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}/checkin`,
        { id_negocio: idNegocio, presente },
      ),
    );
    return res.data;
  }

  async eliminarParticipante(
    idEvento: number, idNegocio: number, idParticipante: number,
  ): Promise<void> {
    await firstValueFrom(
      this.http.delete<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}?id_negocio=${idNegocio}`,
      ),
    );
  }

  /**
   * El CSV.
   *
   * Se descarga con `HttpClient` y no con un `<a href>`, porque la ruta **pide el Bearer** y una
   * navegación del navegador no lo lleva: el enlace directo bajaría un 401 guardado como
   * `participantes.csv`, que es la peor forma posible de contar un error.
   */
  /**
   * Emite —o regenera— el enlace del capitán de una inscripción.
   *
   * `POST` y no `GET` porque **crea** un token nuevo y deja sin valor el anterior. El token en
   * claro viene en esta respuesta y en ninguna otra: lo que queda en la base es su hash.
   */
  async emitirAcceso(
    idEvento: number, idParticipante: number, idNegocio: number,
  ): Promise<{ token: string; ruta: string; slug: string; participante: { nombre: string } }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ token: string; ruta: string; slug: string; participante: { nombre: string } }>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}/acceso`,
        { id_negocio: idNegocio },
      ),
    );
    return res.data;
  }

  async exportarParticipantes(idEvento: number, idNegocio: number): Promise<Blob> {
    return await firstValueFrom(
      this.http.get(
        `${environment.apiUrl}/${idEvento}/participantes/exportar?id_negocio=${idNegocio}`,
        { responseType: 'blob' },
      ),
    );
  }

  // ── Competición ───────────────────────────────────────────────────────

  async listarFases(idEvento: number, idNegocio: number): Promise<ListaFases> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<ListaFases>>(
        `${environment.apiUrl}/${idEvento}/fases?id_negocio=${idNegocio}`,
      ),
    );
    return res.data;
  }

  /**
   * La fase entera: configuración, clasificación, partidos por ronda y `acciones`.
   *
   * Una sola petición y no cuatro, por lo mismo que en Participantes: el botón «Ronda siguiente»
   * depende de si la actual está cerrada, y el nombre de cada ronda, de cuántas hay. Pedirlo por
   * partes solo conseguiría que la pantalla se contradiga mientras carga.
   */
  async detalleFase(idEvento: number, idNegocio: number, idFase: number): Promise<DetalleFase> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<DetalleFase>>(
        `${environment.apiUrl}/${idEvento}/fases/${idFase}?id_negocio=${idNegocio}`,
      ),
    );
    return res.data;
  }

  async crearFase(
    idEvento: number, idNegocio: number, datos: FaseEntrada,
  ): Promise<{ fase: Fase }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ fase: Fase }>>(
        `${environment.apiUrl}/${idEvento}/fases`, { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }

  async actualizarFase(
    idEvento: number, idNegocio: number, idFase: number, datos: FaseEntrada,
  ): Promise<{ fase: Fase }> {
    const res = await firstValueFrom(
      this.http.put<ApiResponse<{ fase: Fase }>>(
        `${environment.apiUrl}/${idEvento}/fases/${idFase}`, { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }

  /**
   * El sorteo. Es `POST` y no `PUT` porque **no es idempotente**: sortear dos veces no da lo
   * mismo. La respuesta trae la fase ya generada, los avisos y la semilla.
   */
  async generarFase(
    idEvento: number, idNegocio: number, idFase: number, soloConCheckin = false,
  ): Promise<DetalleFase> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<DetalleFase>>(
        `${environment.apiUrl}/${idEvento}/fases/${idFase}/generar`,
        { id_negocio: idNegocio, solo_con_checkin: soloConCheckin },
      ),
    );
    return res.data;
  }

  async siguienteRonda(
    idEvento: number, idNegocio: number, idFase: number,
  ): Promise<DetalleFase> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<DetalleFase>>(
        `${environment.apiUrl}/${idEvento}/fases/${idFase}/siguiente-ronda`,
        { id_negocio: idNegocio },
      ),
    );
    return res.data;
  }

  /** Borra partidos: con resultados de verdad el backend exige `confirmar`. */
  async reiniciarFase(
    idEvento: number, idNegocio: number, idFase: number, confirmar = false,
  ): Promise<DetalleFase> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<DetalleFase>>(
        `${environment.apiUrl}/${idEvento}/fases/${idFase}/reiniciar`,
        { id_negocio: idNegocio, confirmar },
      ),
    );
    return res.data;
  }

  async eliminarFase(
    idEvento: number, idNegocio: number, idFase: number, confirmar = false,
  ): Promise<void> {
    await firstValueFrom(
      this.http.delete<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/fases/${idFase}`
        + `?id_negocio=${idNegocio}&confirmar=${confirmar}`,
      ),
    );
  }

  // ── Resultados ────────────────────────────────────────────────────────

  async reportarResultado(
    idEvento: number, idNegocio: number, idPartido: number, marcadorA: number, marcadorB: number,
  ): Promise<{ partido: PartidoEvento; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ partido: PartidoEvento; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/reporte`,
        { id_negocio: idNegocio, marcador_a: marcadorA, marcador_b: marcadorB },
      ),
    );
    return res.data;
  }

  async confirmarResultado(
    idEvento: number, idNegocio: number, idPartido: number, acepta = true, motivo?: string,
  ): Promise<{ partido: PartidoEvento; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ partido: PartidoEvento; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/confirmacion`,
        { id_negocio: idNegocio, acepta, motivo: motivo || null },
      ),
    );
    return res.data;
  }

  /** Walkover (con `lado`, quién avanza) o doble ausencia (sin lado: no avanza nadie). */
  async incidenciaPartido(
    idEvento: number, idNegocio: number, idPartido: number,
    tipo: string, lado: string | null, motivo: string | null,
  ): Promise<{ partido: PartidoEvento; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ partido: PartidoEvento; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/incidencia`,
        { id_negocio: idNegocio, tipo, lado, motivo },
      ),
    );
    return res.data;
  }

  /** El motivo es **obligatorio**: es lo que se le enseña a quien reclame. */
  async corregirResultado(
    idEvento: number, idNegocio: number, idPartido: number,
    marcadorA: number, marcadorB: number, motivo: string,
  ): Promise<{ partido: PartidoEvento; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ partido: PartidoEvento; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/correccion`,
        { id_negocio: idNegocio, marcador_a: marcadorA, marcador_b: marcadorB, motivo },
      ),
    );
    return res.data;
  }

  /**
   * Empezar una serie (`enJuego`, lo normal) o detenerla. Es lo que pone «EN VIVO» en la página
   * pública: sin esto una serie solo llegaba a `en_juego` con un reporte a medias.
   */
  async empezarPartido(
    idEvento: number, idNegocio: number, idPartido: number, enJuego = true,
  ): Promise<{ partido: PartidoEvento }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ partido: PartidoEvento }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/inicio`,
        { id_negocio: idNegocio, en_juego: enJuego },
      ),
    );
    return res.data;
  }

  // ── Baja en pleno torneo, reclamos, campeones y draft (2026-12-13) ─────

  async verRetiro(idEvento: number, idNegocio: number, idParticipante: number): Promise<PartidoDeRetiro[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<{ partidos: PartidoDeRetiro[] }>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}/retiro?id_negocio=${idNegocio}`,
      ),
    );
    return res.data.partidos;
  }

  async retirar(
    idEvento: number, idNegocio: number, idParticipante: number, motivo: string | null,
  ): Promise<{ partidos_perdidos: number; avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ partidos_perdidos: number; avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/participantes/${idParticipante}/retiro`,
        { id_negocio: idNegocio, motivo },
      ),
    );
    return res.data;
  }

  async listarReclamos(idEvento: number, idNegocio: number): Promise<ReclamoPanel[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<ReclamoPanel[]>>(
        `${environment.apiUrl}/${idEvento}/reclamos?id_negocio=${idNegocio}`,
      ),
    );
    return res.data;
  }

  async resolverReclamo(
    idEvento: number, idNegocio: number, idReclamo: number,
    datos: { decision: 'corregido' | 'descartado'; respuesta: string; marcador_a?: number; marcador_b?: number },
  ): Promise<{ avisos: string[] }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ avisos: string[] }>>(
        `${environment.apiUrl}/${idEvento}/reclamos/${idReclamo}/resolucion`,
        { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }

  /** El catálogo de campeones (Data Dragon, sincronizado en la base). Se pide una vez. */
  private campeonesCache: Promise<Campeon[]> | null = null;
  private campeonesPorJuego = new Map<string, Promise<Campeon[]>>();
  campeones(juego = 'LOL'): Promise<Campeon[]> {
    if (juego === 'LOL') {
      this.campeonesCache ??= firstValueFrom(
        this.http.get<ApiResponse<{ campeones: Campeon[] }>>(`${environment.apiUrl}/catalogo/campeones`),
      ).then((r) => r.data.campeones).catch((e) => { this.campeonesCache = null; throw e; });
      return this.campeonesCache;
    }
    let p = this.campeonesPorJuego.get(juego);
    if (!p) {
      p = firstValueFrom(
        this.http.get<ApiResponse<{ campeones: Campeon[] }>>(`${environment.apiUrl}/catalogo/campeones`, { params: { juego } }),
      ).then((r) => r.data.campeones).catch((e) => { this.campeonesPorJuego.delete(juego); throw e; });
      this.campeonesPorJuego.set(juego, p);
    }
    return p;
  }

  /** Los mapas de un juego (Valorant). Se piden una vez por juego. */
  private mapasCache = new Map<string, Promise<MapaCatalogo[]>>();
  mapas(juego = 'VALORANT'): Promise<MapaCatalogo[]> {
    let p = this.mapasCache.get(juego);
    if (!p) {
      p = firstValueFrom(
        this.http.get<ApiResponse<{ mapas: MapaCatalogo[] }>>(`${environment.apiUrl}/catalogo/campeones`, { params: { juego } }),
      ).then((r) => r.data.mapas ?? []).catch((e) => { this.mapasCache.delete(juego); throw e; });
      this.mapasCache.set(juego, p);
    }
    return p;
  }

  async sortearCampeon(
    idEvento: number, idNegocio: number, idPartido: number, numero: number,
  ): Promise<void> {
    await firstValueFrom(
      this.http.post<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/campeones`,
        { id_negocio: idNegocio, numero },
      ),
    );
  }

  /** Abre (o devuelve) la sala de sorteo de un juego. */
  async abrirSorteo(
    idEvento: number, idNegocio: number, idPartido: number, numero: number,
  ): Promise<{ id_sorteo: number }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ id_sorteo: number }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/sorteo`,
        { id_negocio: idNegocio, numero },
      ),
    );
    return res.data;
  }

  /** Devuelve la sala a «espera» y borra el campeón de ese juego. */
  async reiniciarSorteo(idEvento: number, idNegocio: number, idSorteo: number): Promise<void> {
    await firstValueFrom(
      this.http.post<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/sorteos/${idSorteo}/reiniciar`,
        { id_negocio: idNegocio },
      ),
    );
  }

  async abrirDraft(
    idEvento: number, idNegocio: number, idPartido: number, numero: number,
  ): Promise<{ id_draft: number }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ id_draft: number }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/draft`,
        { id_negocio: idNegocio, numero },
      ),
    );
    return res.data;
  }

  async abrirVeto(idEvento: number, idNegocio: number, idPartido: number): Promise<{ id_veto: number }> {
    const res = await firstValueFrom(
      this.http.post<ApiResponse<{ id_veto: number }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}/veto`, { id_negocio: idNegocio },
      ),
    );
    return res.data;
  }

  async administrarVeto(
    idEvento: number, idNegocio: number, idVeto: number, accion: 'reiniciar' | 'intercambiar',
  ): Promise<void> {
    await firstValueFrom(
      this.http.post<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/vetos/${idVeto}/${accion}`, { id_negocio: idNegocio },
      ),
    );
  }

  async administrarDraft(
    idEvento: number, idNegocio: number, idDraft: number, accion: 'reiniciar' | 'intercambiar',
  ): Promise<void> {
    await firstValueFrom(
      this.http.post<ApiResponse<unknown>>(
        `${environment.apiUrl}/${idEvento}/drafts/${idDraft}/${accion}`,
        { id_negocio: idNegocio },
      ),
    );
  }

  async programarPartido(
    idEvento: number, idNegocio: number, idPartido: number, datos: Record<string, unknown>,
  ): Promise<{ partido: PartidoEvento }> {
    const res = await firstValueFrom(
      this.http.patch<ApiResponse<{ partido: PartidoEvento }>>(
        `${environment.apiUrl}/${idEvento}/partidos/${idPartido}`,
        { id_negocio: idNegocio, ...datos },
      ),
    );
    return res.data;
  }
}
