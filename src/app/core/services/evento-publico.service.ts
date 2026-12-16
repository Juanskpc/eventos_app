import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';

/** Lo que devuelve `GET /e/:slug.json`. Solo lo que es público: ni teléfonos ni correos. */
export interface EventoPublico {
  slug: string;
  nombre: string;
  descripcion: string | null;
  reglamento: string | null;
  premios: string | null;
  /** Los premios del editor (2026-12-10). Sin lista, la página lee el texto de `premios`. */
  premios_estilo?: 'campeon' | 'puesto';
  premios_lista?: { puesto: number | null; titulo: string | null; premio: string }[] | null;
  estado: string;
  visibilidad: string;
  presencia: 'virtual' | 'presencial' | 'mixto';
  lugar: string | null;
  ciudad: string | null;
  enlace_virtual: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  inscripcion_desde: string | null;
  inscripcion_hasta: string | null;
  cupo_maximo: number | null;
  permite_lista_espera: boolean;
  tipo_participante: 'individual' | 'equipo';
  jugadores_titulares: number | null;
  jugadores_suplentes: number | null;
  reporta_resultado: 'participante' | 'staff';
  checkin_minutos_antes: number | null;
  plantilla: string;
  color_primario: string | null;
  color_acento: string | null;
  logo_url: string | null;
  portada_url: string | null;
  og_descripcion: string | null;
  modalidad: string;
  usa_competicion: boolean;
  juego: string | null;
  /** La clave del juego (LOL, VALORANT…): decide catálogo, salas y textos. */
  juego_clave?: string | null;
  /** Valorant: cómo se eligen los mapas. */
  mapa_modo?: 'veto' | 'aleatorio' | null;
  organizador: string;
  admite_inscripcion: boolean;
}

export interface CuposPublicos {
  maximo: number | null;
  confirmados: number;
  libres: number | null;
  en_espera: number;
  con_checkin: number;
  siguiente_puesto: number;
}

export interface ParticipantePublico {
  nombre: string;
  siembra: number | null;
  con_checkin: boolean;
  /** La imagen que subió, o su ícono de invocador de LoL. Null: se pintan sus iniciales. */
  avatar_url?: string | null;
  /** El rango (solo individuales): el de Riot si se pudo consultar, si no el que escribió. */
  rango?: string | null;
}

/** Una cola clasificatoria de LoL (SoloQ o Flex), de la API de Riot. */
export interface ColaRiot {
  tier: string;
  division: string | null;
  texto: string | null;
  lp: number;
  victorias: number;
  derrotas: number;
}

/** El perfil de LoL de un Riot ID («Comprobar» del formulario). */
export interface PerfilRiot {
  riot_id: string;
  plataforma: string | null;
  nivel: number | null;
  icono_url: string | null;
  solo: ColaRiot | null;
  flex: ColaRiot | null;
  /** «Diamante II»: SoloQ y, si no la juega, Flex. */
  rango: string | null;
}

export interface ComprobacionRiot {
  /** false: el servidor no tiene llave de Riot; el formulario sigue con el rango a mano. */
  disponible: boolean;
  encontrado: boolean;
  perfil: PerfilRiot | null;
}

/** Un jugador en la ficha: el individual, o cada uno del roster de un equipo. */
export interface JugadorFicha {
  nombre: string;
  es_capitan?: boolean;
  es_suplente?: boolean;
  riot_id: string | null;
  nivel: number | null;
  icono_url: string | null;
  rango: string | null;
  /** El rango salió de Riot (no es el que escribió al inscribirse). */
  rango_de_riot: boolean;
  solo: ColaRiot | null;
  flex: ColaRiot | null;
  plataforma: string | null;
}

/** Lo que se abre al pulsar un participante en el portal. */
export interface FichaParticipante {
  nombre: string;
  es_equipo: boolean;
  juego: string | null;
  siembra: number | null;
  con_checkin: boolean;
  avatar_url: string | null;
  avatar_propio: boolean;
  jugador: JugadorFicha | null;
  roster: JugadorFicha[];
  record: { ganados: number; perdidos: number; jugados: number };
  puesto_final: number | null;
  historial: {
    fase: string; ronda: number; llave: string | null; rival: string | null;
    mio: number; suyo: number; cerrado: boolean; gane: boolean | null; estado: string;
    programado_en: string | null;
  }[];
}

export interface PatrocinadorPublico {
  nombre: string;
  logo_url: string | null;
  enlace_url: string | null;
  nivel: string | null;
}

export interface AnuncioPublico {
  titulo: string;
  cuerpo: string | null;
  fijado: boolean;
  fecha_creacion: string;
}

/**
 * Un partido, como lo cuenta la página pública.
 *
 * Fíjate en lo que NO está: no hay `id_partido`, no hay `id_participante` y no hay `enlace`. El
 * ganador es un **lado** (`'a'` o `'b'`), porque desde fuera un participante es un nombre y un
 * puesto. Si alguna vez hace falta un id aquí, es que la página dejó de ser una página pública.
 */
export interface PartidoPublico {
  ronda: number;
  orden_en_ronda: number;
  llave: string | null;
  nombre_a: string | null;
  nombre_b: string | null;
  /** «Ganador de Cuartos de final 2»: lo que se pinta mientras el hueco no tiene dueño. */
  origen_a: string | null;
  origen_b: string | null;
  marcador_a: number;
  marcador_b: number;
  mejor_de: number;
  estado: 'pendiente' | 'programado' | 'en_juego' | 'finalizado' | 'walkover' | 'doble_ausencia'
    | 'en_disputa' | 'bye';
  cerrado: boolean;
  ganador: 'a' | 'b' | null;
  programado_en: string | null;
  estacion: string | null;
  /** Campeones sorteados por juego (claves). */
  campeones?: { numero: number; a: string; b: string }[];
  /** Salas de draft del partido, para «Ver draft en vivo». */
  drafts?: { numero: number; id_draft: number; estado: string }[];
  sorteos?: { numero: number; id_sorteo: number; estado: string }[];
  /** Valorant: la sala de veto de la serie y los mapas que ya salieron (con el lado de A). */
  veto?: { id_veto: number; estado: string } | null;
  mapas?: { numero: number; clave: string; inicio_a: LadoInicio | null }[];
  /** Hay un reclamo abierto sobre el resultado. */
  en_revision?: boolean;
}

export interface RondaPublica {
  ronda: number;
  llave: string | null;
  /** «Semifinales», «Tercer puesto», «Ronda 3». Lo deduce el backend, no la pantalla. */
  nombre: string;
  partidos: PartidoPublico[];
}

export interface FilaClasificacionPublica {
  nombre: string;
  siembra: number | null;
  victorias: number;
  derrotas: number;
  empates: number;
  partidas_ganadas: number;
  partidas_perdidas: number;
  puntos: number;
  /** `undefined` cuando esa fase no calcula ese desempate: no todas usan los mismos. */
  desempate: Record<string, number | undefined>;
  posicion_final: number | null;
  clasificado: boolean;
  eliminado_en_ronda: number | null;
}

export interface FaseProxima {
  orden: number;
  nombre: string;
  formato: 'eliminacion_simple' | 'eliminacion_doble' | 'suizo' | 'liga';
  mejor_de: number;
  mejor_de_semifinal?: number | null;
  mejor_de_final?: number | null;
}

export interface FasePublica {
  orden: number;
  nombre: string;
  formato: 'eliminacion_simple' | 'eliminacion_doble' | 'suizo' | 'liga';
  estado: 'pendiente' | 'en_curso' | 'finalizada' | 'requiere_revision';
  mejor_de: number;
  tercer_puesto: boolean;
  total_rondas: number;
  participantes: number;
  /** La cadena de desempates, en orden. Es una regla del torneo, y ordena las columnas. */
  desempates: string[];
  /** Cuánto vale cada resultado en la tabla (suizo y liga). `null` en una llave. */
  puntos?: { victoria: number; empate: number; derrota: number } | null;
  /** Llave: el «mejor de» propio de semifinales y final, si lo tienen. */
  mejor_de_semifinal?: number | null;
  mejor_de_final?: number | null;
  /** Liga: 1 (ida) o 2 (ida y vuelta). */
  vueltas?: number | null;
  /** Cuántos pasan a la fase siguiente. `null` en la última. */
  clasifican?: number | null;
  clasificacion: FilaClasificacionPublica[];
  rondas: RondaPublica[];
  /** Solo con la fase terminada. A medias estaría anunciando un campeón que no existe. */
  podio: { puesto: number; nombre: string }[];
  /** La que se está jugando. La marca el backend; exactamente una de todas. */
  abierta?: boolean;
}

/** `null` cuando no hay nada sorteado: una fase sin partidos no es un cuadro vacío. */
export interface CompeticionPublica {
  fases: FasePublica[];
  /** Las fases creadas y sin sortear: solo lo que son, sin cuadro (2026-12-11). */
  proximas?: FaseProxima[];
}

/**
 * Un campo del formulario de inscripción, tal como lo publica el backend.
 *
 * Igual que el resto del payload público, **no trae ids**: un campo se identifica por su
 * `clave`, que es la misma con la que viaja la respuesta. `por_jugador` es la que decide dónde
 * se pinta — una vez para la inscripción, o una vez por cada jugador del roster.
 */
export interface CampoFormulario {
  clave: string;
  etiqueta: string;
  ayuda: string | null;
  tipo: 'texto' | 'numero' | 'email' | 'telefono' | 'seleccion' | 'casilla' | 'rango' | 'contenido' | 'riot_id';
  /** Solo en `seleccion`; `null` en los demás. */
  opciones: string[] | null;
  obligatorio: boolean;
  por_jugador: boolean;
}

/**
 * La puerta de la inscripción.
 *
 * `abierta` la decide el backend con el estado del evento **y** la ventana de fechas. Puede
 * venir `true` hasta un minuto después del cierre, porque la respuesta está cacheada; lo que
 * decide de verdad es el POST, que vuelve a evaluarla.
 */
/** Cómo pide la inscripción un dato básico. */
export type ModoDato = 'obligatorio' | 'opcional' | 'no';

export interface DatosBasicos {
  movil: ModoDato;
  email: ModoDato;
  /** El correo se comprueba con un código antes de inscribir (torneos por equipos). */
  verifica_email?: boolean;
  /** El rótulo del nombre («Riot ID (Nombre#TAG)»). Null = el de siempre. */
  etiqueta_nombre: string | null;
  ayuda_nombre: string | null;
}

export interface InscripcionPublica {
  abierta: boolean;
  code: string | null;
  motivo: string | null;
  abre: string | null;
  cierra: string | null;
  /** Si el organizador revisa cada solicitud. Se dice ANTES de llenar el formulario. */
  requiere_aprobacion: boolean;
  campos: CampoFormulario[];
  /**
   * Qué datos básicos pide ESTE evento (2026-12-10). Opcional en el tipo: un backend anterior no
   * lo manda, y entonces vale lo de siempre (móvil obligatorio, correo opcional).
   */
  basicos?: DatosBasicos;
  /**
   * Lo que hay que autorizar, **con el texto ya escrito por el backend**.
   *
   * No se compone en la pantalla a propósito: lo que se enseña y lo que se guarda tienen que ser
   * el mismo texto y la misma versión, y dos copias se desincronizan en la primera corrección de
   * una coma. Entonces nadie puede decir qué aceptó esa persona.
   */
  consentimiento: {
    version: string;
    texto: string;
    texto_menor: string;
    admite_menores: boolean;
    politica_url: string | null;
  };
}

/** Lo que se manda al inscribirse. Un jugador del roster, con sus respuestas. */
export interface MiembroEnviado {
  nombre: string;
  es_suplente: boolean;
  datos: Record<string, unknown>;
}

export interface InscripcionEnviada {
  nombre: string;
  telefono: string | null;
  email: string | null;
  /** El código de 6 cifras que comprobó el correo (torneos por equipos). */
  codigo_email?: string | null;
  datos: Record<string, unknown>;
  miembros: MiembroEnviado[];
  /** La autorización de tratamiento. Sin ella el backend no guarda nada. */
  autoriza: boolean;
  /** El token de la invitación del organizador, si se llegó por ahí. */
  invitacion?: string | null;
  /** Solo en eventos de mayores: la declaración de mayoría de edad. */
  mayor_de_edad?: boolean;
  /** Solo en eventos que admiten menores. */
  es_menor?: boolean;
  acudiente_nombre?: string | null;
  acudiente_telefono?: string | null;
}

/**
 * El acuse de recibo. **Sin ids**, y las tres frases son tres situaciones distintas: estar
 * dentro, estar en una cola, y estar esperando que alguien te mire.
 */
export interface AcuseInscripcion {
  estado: 'confirmada' | 'lista_espera' | 'solicitada';
  nombre: string;
  en_cupo: boolean;
  puesto: number | null;
  mensaje: string;
  roster_completo: boolean;
  cupos: {
    maximo: number | null;
    confirmados: number;
    libres: number | null;
    en_espera: number;
  };
}

/** Un error del formulario, pegado a su campo. */
export interface ErrorDeCampo {
  clave: string;
  por_jugador: boolean;
  jugador: string | null;
  mensaje: string;
}

export class ErrorInscripcion extends Error {
  constructor(
    mensaje: string,
    readonly code: string | null,
    readonly errores: ErrorDeCampo[] = [],
  ) {
    super(mensaje);
  }
}

export interface PaginaEvento {
  evento: EventoPublico;
  cupos: CuposPublicos;
  participantes: ParticipantePublico[];
  patrocinadores: PatrocinadorPublico[];
  anuncios: AnuncioPublico[];
  competicion: CompeticionPublica | null;
  inscripcion: InscripcionPublica;
  /** Si hay algo pasando ahora mismo. De esto dependen las cabeceras de caché del backend. */
  en_vivo: boolean;
}

/**
 * Un partido **contado desde el lado del capitán**: «tú contra Fulano», no «A contra B».
 *
 * Lleva una cosa que la página pública no tiene y es el motivo de todo esto: `enlace`, el lobby
 * donde se juega. Y no lleva ningún id de participante: el único id que viaja es el del partido,
 * que es lo que hace falta para reportarlo.
 */
export interface PartidoDelCapitan {
  id_partido: number;
  /** De qué lado juega. Es un lado, no un id: con esto se manda el marcador. */
  soy_a: boolean;
  fase: string;
  nombre_ronda: string;
  estado: string;
  cerrado: boolean;
  mejor_de: number;
  rival: string;
  rival_definido: boolean;
  mi_marcador: number;
  su_marcador: number;
  gane: boolean;
  perdi: boolean;
  programado_en: string | null;
  estacion: string | null;
  /** El lobby. Solo lo ve quien juega. */
  enlace: string | null;
  puede_reportar: boolean;
  puede_confirmar: boolean;
  espera_al_rival: boolean;
  reporte_del_rival: { mi_marcador: number; su_marcador: number; fecha: string } | null;
  confirmacion: { vence: string; vencida: boolean; minutos_restantes: number } | null;
  /** El último reclamo que abrió sobre este partido, y cómo terminó. */
  reclamo?: { estado: 'abierto' | 'corregido' | 'descartado'; respuesta: string | null; creado_en: string; resuelto_en: string | null } | null;
  puede_reclamar?: boolean;
  drafts?: { numero: number; id_draft: number; estado: string }[];
  sorteos?: { numero: number; id_sorteo: number; estado: string }[];
  campeones?: { numero: number; mio: CampeonPublico; suyo: CampeonPublico }[];
  /** Valorant: la sala de veto y los mapas, con el lado con el que EMPIEZA este capitán. */
  veto?: { id_veto: number; estado: string } | null;
  mapas?: (MapaPublico & { numero: number; mi_inicio: LadoInicio | null })[];
}

/** Con qué lado empieza un equipo en un mapa de Valorant. */
export type LadoInicio = 'ataque' | 'defensa';

/** Un mapa del catálogo (hoy, Valorant). */
export interface MapaPublico {
  clave: string;
  nombre?: string;
  tipo?: 'competitivo' | 'escaramuza';
  sitios?: string | null;
  imagen?: string;
  miniatura?: string;
}

/** La sala de veto de mapas de una serie de Valorant (2026-12-14). */
export type LadoVeto = 'a' | 'b';
export type TipoPasoVeto = 'ban' | 'pick' | 'lado' | 'decisor';
export interface VistaVeto {
  id_veto: number;
  version: number;
  ahora: string;
  evento: { slug: string; nombre: string; individual?: boolean } & IdentidadEvento;
  partido: { fase: string; ronda: number };
  equipos: Record<LadoVeto, { nombre: string; siembra: number | null }>;
  prioridad: 'siembra' | 'moneda' | 'staff';
  mi_lado: LadoVeto | null;
  mi_previa: string | null;
  catalogo: MapaPublico[];
  patrocinadores: { nombre: string; logo_url: string | null; enlace_url: string | null; nivel: string | null }[];
  estado: 'espera' | 'en_curso' | 'terminado' | 'cancelado';
  listo_a: boolean;
  listo_b: boolean;
  segundos: number;
  paso: number;
  total: number;
  mejor_de: number;
  pool: string[];
  libres: string[];
  pasos: { paso: number; lado: LadoVeto | null; tipo: TipoPasoVeto; mapa: number | null }[];
  acciones: { paso: number; lado: LadoVeto | null; tipo: TipoPasoVeto; mapa: number | null; clave: string | null; auto: boolean }[];
  mapas: { numero: number; clave: string | null; elegido_por: LadoVeto | null; decisor: boolean;
    elige_lado: LadoVeto | null; lado: LadoInicio | null; lado_auto: boolean }[];
  bans: { lado: LadoVeto; clave: string | null; auto: boolean; paso: number }[];
  turno: { paso: number; lado: LadoVeto; tipo: TipoPasoVeto; mapa: number | null; vence_en: string;
    restante_ms: number; cierra_en: string } | null;
}

/** Un campeón del catálogo (Data Dragon). Solo `clave` es seguro: lo demás puede faltar. */
export interface CampeonPublico {
  clave: string;
  nombre?: string;
  titulo?: string | null;
  roles?: string[];
  imagen?: string;
  splash?: string;
  retrato?: string;
  /** Valorant: los colores del fondo del agente. */
  colores?: string[];
}

export type LadoDraft = 'azul' | 'rojo';

/** La sala de sorteo de campeón de un juego 1v1 (2026-12-13). */
export interface VistaSorteo {
  id_sorteo: number;
  version: number;
  ahora: string;
  evento: { slug: string; nombre: string; juego?: string } & IdentidadEvento;
  partido: { fase: string; ronda: number; mejor_de: number; numero: number };
  jugadores: { a: { nombre: string; rango: string | null }; b: { nombre: string; rango: string | null } };
  mi_lado: 'a' | 'b' | null;
  patrocinadores: { nombre: string; logo_url: string | null; enlace_url: string | null; nivel: string | null }[];
  estado: 'espera' | 'sorteado' | 'cerrado';
  listo_a: boolean;
  listo_b: boolean;
  confirmo_a: boolean;
  confirmo_b: boolean;
  rerolls: number;
  usados_a: number;
  usados_b: number;
  espejo: boolean;
  segundos: number;
  vence_en: string | null;
  restante_ms: number | null;
  campeon_a: CampeonPublico | null;
  campeon_b: CampeonPublico | null;
  /** Sin espejo y con la sala abierta, el campeón del rival no se ve hasta que los dos elijan. */
  oculto_a?: boolean;
  oculto_b?: boolean;
  historial: { lado: 'a' | 'b' | 'ambos'; clave: string; motivo: 'sorteo' | 'reroll'; por?: 'a' | 'b'; en: string; campeon: CampeonPublico | null }[];
}

export interface EleccionDraft { clave: string | null; auto: boolean; paso: number }

export interface VistaDraft {
  id_draft: number;
  version: number;
  /** Hora del servidor: el reloj del navegador puede ir desfasado y la cuenta atrás no. */
  ahora: string;
  evento: { slug: string; nombre: string } & IdentidadEvento;
  partido: { fase: string; ronda: number; mejor_de: number; numero: number };
  equipos: Record<LadoDraft, { nombre: string; jugadores: string[]; rangos?: (string | null)[] }>;
  /** El lado del capitán que mira, o null (público). */
  mi_lado: LadoDraft | null;
  /** El campeón que este capitán tocó en su turno sin confirmarlo: se aplica si el turno vence. */
  mi_previa?: string | null;
  patrocinadores: { nombre: string; logo_url: string | null; enlace_url: string | null; nivel: string | null }[];
  estado: 'espera' | 'en_curso' | 'terminado' | 'cancelado';
  listo_azul: boolean;
  listo_rojo: boolean;
  segundos: number;
  paso: number;
  total: number;
  turno: { paso: number; lado: LadoDraft; tipo: 'ban' | 'pick'; fase: number; vence_en: string; restante_ms: number } | null;
  azul: { bans: EleccionDraft[]; picks: EleccionDraft[] };
  rojo: { bans: EleccionDraft[]; picks: EleccionDraft[] };
}

export interface EspacioCapitan {
  evento: {
    slug: string;
    nombre: string;
    estado: string;
    fecha_inicio: string | null;
    presencia: 'virtual' | 'presencial' | 'mixto';
    lugar: string | null;
    ciudad: string | null;
    enlace_virtual: string | null;
    reglamento: string | null;
    reporta_resultado: 'participante' | 'staff';
    minutos_confirmacion: number;
    /** false: un reporte cierra el partido y el rival puede reclamar con evidencia. */
    confirmacion_rival?: boolean;
    seleccion_campeon?: 'aleatorio' | 'eleccion' | 'draft' | 'libre' | null;
    juego?: string | null;
    mapa_modo?: 'veto' | 'aleatorio' | null;
    campeon_rerolls?: number;
    tipo_participante: 'individual' | 'equipo';
    jugadores_titulares: number | null;
    jugadores_suplentes: number | null;
    es_publico: boolean;
    /** La identidad del torneo (la de su página pública). */
    plantilla?: string | null;
    color_primario?: string | null;
    color_acento?: string | null;
  };
  /** El último id de cada conversación del chat. `general` null = no está dentro del torneo. */
  chat?: { general: number | null; partidos: Record<string, number> };
  yo: {
    nombre: string;
    estado: string;
    motivo: string | null;
    siembra: number | null;
    con_checkin: boolean;
    email: string | null;
    /** La imagen que subió para la página del torneo. */
    avatar_url?: string | null;
    datos: Record<string, unknown>;
    miembros: { nombre: string; es_capitan: boolean; es_suplente: boolean; datos: Record<string, unknown> }[];
    roster_completo: boolean;
  };
  formulario: CampoFormulario[];
  checkin: { pide: boolean; abre: string | null; abierta: boolean };
  partidos: PartidoDelCapitan[];
}

/** La identidad del torneo (plantilla + los dos colores del organizador), la de su página. */
export interface IdentidadEvento {
  plantilla?: string | null;
  color_primario?: string | null;
  color_acento?: string | null;
}

/** Un mensaje del chat del capitán, contado desde quien lo lee. */
export interface MensajeChat {
  id: number;
  autor: string;
  texto: string;
  fecha: string;
  mio: boolean;
  /** Lo escribió el organizador o su staff. */
  staff: boolean;
}

export class ErrorCapitan extends Error {
  constructor(mensaje: string, readonly code: string | null) {
    super(mensaje);
  }
}

interface Respuesta<T> { success: boolean; message: string; data: T }

/**
 * El portal del evento.
 *
 * Pega contra `/e/:slug.json`, que es **público**: no manda `Authorization` ni cookies. Eso no es
 * un detalle — el backend sirve esa respuesta desde una copia en memoria compartida por todos los
 * visitantes, y una petición con credenciales la haría intraducible a caché.
 *
 * Tampoco reintenta ni refresca solo: durante un torneo el que manda es el ETag del servidor, y
 * quien quiera datos frescos recarga. El refresco en vivo de la llave llegará por SSE, que ya
 * existe en la casa, cuando exista la llave.
 */
@Injectable({ providedIn: 'root' })
export class EventoPublicoService {
  private readonly http = inject(HttpClient);

  /**
   * La página de un evento.
   *
   * `fresco` existe por una trampa que solo se ve mirándolo: la respuesta pública viaja con
   * `Cache-Control: public, max-age=60`, así que **el navegador la sirve de su propia caché sin
   * preguntarle al servidor**. Eso es justo lo que queremos para el visitante que recarga, y justo
   * lo que no queremos después de inscribirse: el contador de cupos se quedaría en el número de
   * hace un minuto, contradiciendo al acuse que el propio formulario acaba de dar.
   *
   * Se resuelve con un parámetro distinto en la URL, no con una cabecera `no-cache`: una cabecera
   * a medida en una petición a otro origen dispara un preflight de CORS, y esta ruta es pública y
   * sin credenciales precisamente para no tener nada de eso.
   */
  async porSlug(slug: string, { fresco = false } = {}): Promise<PaginaEvento> {
    const base = `${environment.publicoUrl}/${encodeURIComponent(slug)}.json`;
    const url = fresco ? `${base}?t=${Date.now()}` : base;
    const res = await firstValueFrom(this.http.get<Respuesta<PaginaEvento>>(url));
    return res.data;
  }

  /**
   * Inscribirse. **Sin token**: es la única escritura de este portal.
   *
   * El error se vuelve a lanzar como `ErrorInscripcion` con `code` y la lista de campos que
   * fallaron, porque la pantalla tiene que poder pintar el error **pegado a su campo**. Un
   * formulario de doce datos que enseña una sola frase arriba deja a la persona buscando cuál de
   * los doce está mal, y en un móvil eso es desplazarse a ciegas.
   */
  async inscribirse(slug: string, cuerpo: InscripcionEnviada): Promise<AcuseInscripcion> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/inscripcion`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<AcuseInscripcion>>(url, cuerpo),
      );
      return res.data;
    } catch (err: unknown) {
      const e = err as { error?: { message?: string; code?: string; data?: { errores?: ErrorDeCampo[] } } };
      throw new ErrorInscripcion(
        e?.error?.message || 'No pudimos registrar la inscripción. Inténtalo otra vez.',
        e?.error?.code ?? null,
        e?.error?.data?.errores ?? [],
      );
    }
  }

  /**
   * Pide el código que comprueba el correo del capitán. Devuelve cuántos segundos hay que esperar
   * para pedir otro. Lanza `Error` con el mensaje del backend (correo mal escrito, demasiados…).
   */
  async pedirCodigoCorreo(slug: string, email: string): Promise<{ minutos: number; espera: number }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/codigo-correo`;
    try {
      const res = await firstValueFrom(this.http.post<Respuesta<{ minutos: number; espera: number }>>(url, { email }));
      return res.data;
    } catch (err: unknown) {
      const e = err as { error?: { message?: string; code?: string; data?: { espera?: number } } };
      const fallo = new Error(e?.error?.message || 'No pudimos mandar el código. Inténtalo otra vez.') as Error & { espera?: number };
      // «Espera N s»: el código anterior sigue valiendo y la pantalla deja escribirlo.
      if (e?.error?.code === 'CODIGO_RECIENTE') fallo.espera = Number(e.error.data?.espera) || 60;
      throw fallo;
    }
  }

  /** «Perdí mi enlace»: el backend lo manda al correo verificado. Misma respuesta exista o no. */
  async recuperarEnlace(slug: string, email: string): Promise<string> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/recuperar-enlace`;
    try {
      const res = await firstValueFrom(this.http.post<Respuesta<{ mensaje: string }>>(url, { email }));
      return res.data?.mensaje || res.message;
    } catch (err: unknown) {
      const e = err as { error?: { message?: string } };
      throw new Error(e?.error?.message || 'No pudimos mandar el correo. Inténtalo otra vez.');
    }
  }

  // ── El espacio del capitán ───────────────────────────────────────────────
  //
  // Todo lo de aquí abajo manda `Authorization: Bearer <sesión de capitán>`, que **no es** el
  // token del panel: está firmado con otro secreto y no abre nada del organizador.

  /** Cambia el token del enlace por una sesión. */
  async entrarComoCapitan(slug: string, token: string): Promise<{ sesion: string; espacio: EspacioCapitan }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/acceso`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ sesion: string; espacio: EspacioCapitan }>>(url, { c: token }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'Ese enlace no sirve. Pídele al organizador que te mande uno nuevo.');
    }
  }

  /** El chat: sin `idPartido`, el general; con él, el de ese enfrentamiento. */
  async leerChat(
    slug: string, sesion: string, idPartido: number | null, despues: number | null,
  ): Promise<{ mensajes: MensajeChat[]; puede_escribir: boolean }> {
    const params: Record<string, string> = {};
    if (idPartido) params['partido'] = String(idPartido);
    if (despues) params['despues'] = String(despues);
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/chat.json`;
    try {
      const res = await firstValueFrom(
        this.http.get<Respuesta<{ mensajes: MensajeChat[]; puede_escribir: boolean }>>(url, { headers: cabecera(sesion), params }),
      );
      return res.data;
    } catch (err) {
      throw aErrorCapitan(err, 'No pudimos cargar el chat.');
    }
  }

  async escribirChat(slug: string, sesion: string, idPartido: number | null, texto: string): Promise<MensajeChat> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/chat`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ mensaje: MensajeChat }>>(url, { id_partido: idPartido, texto }, { headers: cabecera(sesion) }),
      );
      return res.data.mensaje;
    } catch (err) {
      throw aErrorCapitan(err, 'No pudimos enviar el mensaje.');
    }
  }

  async miEspacio(slug: string, sesion: string): Promise<EspacioCapitan> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo.json`;
    try {
      const res = await firstValueFrom(
        this.http.get<Respuesta<EspacioCapitan>>(url, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos cargar tu espacio.');
    }
  }

  /**
   * Reportar.
   *
   * El marcador viaja por LADOS del partido (`marcador_a`/`marcador_b`) y la pantalla piensa en
   * «el mío» y «el suyo»: la traducción la hace el componente, que sabe de qué lado está porque
   * el backend ya le contó el partido desde su punto de vista. Un `id_participante` no entra ni
   * sale de aquí.
   */
  async reportar(
    slug: string, sesion: string, idPartido: number, marcadorA: number, marcadorB: number,
  ): Promise<{ espacio: EspacioCapitan; avisos?: string[] }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/partidos/${idPartido}/reporte`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ espacio: EspacioCapitan; avisos?: string[] }>>(
          url, { marcador_a: marcadorA, marcador_b: marcadorB }, { headers: cabecera(sesion) },
        ),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos guardar el resultado.');
    }
  }

  // ── Campeones, reclamos y draft (2026-12-13) ─────────────────────────────

  private catalogos = new Map<string, Promise<{ campeones: CampeonPublico[]; mapas: MapaPublico[] }>>();

  /** El catálogo de un juego (personajes y mapas). Una vez por visita: cambia con cada parche. */
  private catalogoDe(juego: string): Promise<{ campeones: CampeonPublico[]; mapas: MapaPublico[] }> {
    const j = (juego || 'LOL').toUpperCase();
    let p = this.catalogos.get(j);
    if (!p) {
      p = firstValueFrom(
        this.http.get<Respuesta<{ campeones: CampeonPublico[]; mapas?: MapaPublico[] }>>(
          `${environment.publicoUrl}/_/campeones.json`, { params: { juego: j } }),
      ).then((r) => ({ campeones: r.data.campeones, mapas: r.data.mapas ?? [] }))
        .catch((e) => { this.catalogos.delete(j); throw e; });
      this.catalogos.set(j, p);
    }
    return p;
  }

  /** Los personajes de un juego: campeones de LoL (por defecto) o agentes de Valorant. */
  campeones(juego = 'LOL'): Promise<CampeonPublico[]> {
    return this.catalogoDe(juego).then((c) => c.campeones);
  }

  /** Los mapas de un juego (Valorant). */
  mapas(juego = 'VALORANT'): Promise<MapaPublico[]> {
    return this.catalogoDe(juego).then((c) => c.mapas);
  }

  // ── Veto de mapas (Valorant, 2026-12-14) ─────────────────────────────────

  async abrirVeto(slug: string, sesion: string, idPartido: number): Promise<{ id_veto: number }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/partidos/${idPartido}/veto`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ id_veto: number }>>(url, {}, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos abrir la sala de veto.');
    }
  }

  async verVeto(slug: string, idVeto: number, sesion: string | null): Promise<VistaVeto> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/veto/${idVeto}.json`;
    try {
      const res = await firstValueFrom(
        this.http.get<Respuesta<VistaVeto>>(url, sesion ? { headers: cabecera(sesion) } : {}),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos cargar la sala de veto.');
    }
  }

  async moverVeto(
    slug: string, sesion: string, idVeto: number, accion: 'listo' | 'accion' | 'marcar',
    cuerpo: { clave?: string | null; listo?: boolean } = {},
  ): Promise<VistaVeto> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/veto/${idVeto}/${accion}`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<VistaVeto>>(url, cuerpo, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos registrar la decisión.');
    }
  }

  /** Abre (o devuelve) la sala de sorteo de un juego: el campeón sale cuando los dos están listos. */
  async abrirSorteo(slug: string, sesion: string, idPartido: number, numero: number): Promise<{ id_sorteo: number }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/partidos/${idPartido}/campeones`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ id_sorteo: number }>>(url, { numero }, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos abrir el sorteo.');
    }
  }

  async verSorteo(slug: string, idSorteo: number, sesion: string | null): Promise<VistaSorteo> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/sorteo/${idSorteo}.json`;
    try {
      const res = await firstValueFrom(
        this.http.get<Respuesta<VistaSorteo>>(url, sesion ? { headers: cabecera(sesion) } : {}),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos cargar el sorteo.');
    }
  }

  async moverSorteo(
    slug: string, sesion: string, idSorteo: number, accion: 'listo' | 'reroll' | 'confirmar', listo = true,
  ): Promise<VistaSorteo> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/sorteo/${idSorteo}/${accion}`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<VistaSorteo>>(url, { listo }, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos registrarlo.');
    }
  }

  /** El reclamo va en multipart: el texto, el marcador que propone y hasta tres capturas. */
  async reclamar(
    slug: string, sesion: string, idPartido: number,
    datos: { texto: string; mi_marcador: number | null; su_marcador: number | null; imagenes: File[] },
  ): Promise<{ espacio: EspacioCapitan }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/partidos/${idPartido}/reclamo`;
    const fd = new FormData();
    fd.append('texto', datos.texto);
    if (datos.mi_marcador !== null) fd.append('mi_marcador', String(datos.mi_marcador));
    if (datos.su_marcador !== null) fd.append('su_marcador', String(datos.su_marcador));
    for (const f of datos.imagenes) fd.append('imagenes', f, f.name);
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ espacio: EspacioCapitan }>>(url, fd, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos enviar el reclamo.');
    }
  }

  async abrirDraft(slug: string, sesion: string, idPartido: number, numero: number): Promise<{ id_draft: number }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/partidos/${idPartido}/draft`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ id_draft: number }>>(url, { numero }, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos abrir la sala de draft.');
    }
  }

  /** La sala. Con sesión de capitán dice de qué lado juega; sin ella es la vista del público. */
  async verDraft(slug: string, idDraft: number, sesion: string | null): Promise<VistaDraft> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/draft/${idDraft}.json`;
    try {
      const res = await firstValueFrom(
        this.http.get<Respuesta<VistaDraft>>(url, sesion ? { headers: cabecera(sesion) } : {}),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos cargar la sala de draft.');
    }
  }

  async listoDraft(slug: string, sesion: string, idDraft: number, listo = true): Promise<VistaDraft> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/draft/${idDraft}/listo`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<VistaDraft>>(url, { listo }, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos marcarte como listo.');
    }
  }

  // ── Ficha del jugador, Riot ID y avatar (2026-12-16) ─────────────────────

  /** La ficha de un participante confirmado, por su nombre. */
  async ficha(slug: string, nombre: string): Promise<FichaParticipante> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/participante.json`;
    try {
      const res = await firstValueFrom(this.http.get<Respuesta<FichaParticipante>>(url, { params: { nombre } }));
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos cargar a ese participante.');
    }
  }

  /** «Comprobar» del Riot ID: el perfil de LoL, si el servidor tiene llave de Riot. */
  async comprobarRiot(slug: string, riotId: string): Promise<ComprobacionRiot> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/riot.json`;
    try {
      const res = await firstValueFrom(this.http.get<Respuesta<ComprobacionRiot>>(url, { params: { id: riotId } }));
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos consultar ese Riot ID.');
    }
  }

  /** Sube el avatar del participante (se recorta a 256×256 en el servidor). */
  async subirAvatar(slug: string, sesion: string, archivo: File): Promise<string | null> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/avatar`;
    const fd = new FormData();
    fd.append('imagen', archivo);
    try {
      const res = await firstValueFrom(this.http.post<Respuesta<{ avatar_url: string }>>(url, fd, { headers: cabecera(sesion) }));
      return res.data.avatar_url;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos guardar la imagen.');
    }
  }

  async quitarAvatar(slug: string, sesion: string): Promise<void> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/avatar`;
    try {
      await firstValueFrom(this.http.delete<Respuesta<unknown>>(url, { headers: cabecera(sesion) }));
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos quitar la imagen.');
    }
  }

  /** Sube una imagen del campo «Texto con imágenes» y devuelve su ruta (`/uploads/...`). */
  async subirImagenInscripcion(slug: string, archivo: File): Promise<string> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/inscripcion/imagen`;
    const fd = new FormData();
    fd.append('imagen', archivo);
    try {
      const res = await firstValueFrom(this.http.post<Respuesta<{ url: string }>>(url, fd));
      return res.data.url;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos subir la imagen.');
    }
  }

  /** Guarda el campeón tocado sin confirmar: si el turno vence, se bloquea o se elige ese. */
  async marcarDraft(slug: string, sesion: string, idDraft: number, clave: string | null): Promise<void> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/draft/${idDraft}/marcar`;
    await firstValueFrom(this.http.post<Respuesta<VistaDraft>>(url, { clave }, { headers: cabecera(sesion) }));
  }

  async accionDraft(slug: string, sesion: string, idDraft: number, clave: string): Promise<VistaDraft> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/draft/${idDraft}/accion`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<VistaDraft>>(url, { clave }, { headers: cabecera(sesion) }),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos registrar la jugada.');
    }
  }

  async confirmar(
    slug: string, sesion: string, idPartido: number, acepta: boolean,
  ): Promise<{ espacio: EspacioCapitan; avisos?: string[] }> {
    const url = `${environment.publicoUrl}/${encodeURIComponent(slug)}/yo/partidos/${idPartido}/confirmacion`;
    try {
      const res = await firstValueFrom(
        this.http.post<Respuesta<{ espacio: EspacioCapitan; avisos?: string[] }>>(
          url, { acepta }, { headers: cabecera(sesion) },
        ),
      );
      return res.data;
    } catch (err: unknown) {
      throw aErrorCapitan(err, 'No pudimos registrar tu respuesta.');
    }
  }
}

function cabecera(sesion: string): Record<string, string> {
  return { Authorization: `Bearer ${sesion}` };
}

function aErrorCapitan(err: unknown, porDefecto: string): ErrorCapitan {
  const e = err as { error?: { message?: string; code?: string } };
  return new ErrorCapitan(e?.error?.message || porDefecto, e?.error?.code ?? null);
}
