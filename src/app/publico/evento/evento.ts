import {
  ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, OnDestroy,
  PLATFORM_ID, computed, inject, signal,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';

import {
  AcuseInscripcion, CampoFormulario, ErrorDeCampo, ErrorInscripcion, EventoPublicoService,
  FasePublica, MapaPublico, MiembroEnviado, PaginaEvento, PartidoPublico, PatrocinadorPublico, RondaPublica, FaseProxima,
} from '../../core/services/evento-publico.service';
import { PLANTILLAS, plantillaDe, tokensDe } from './plantillas';
import { ICONOS_PREMIO } from './iconos-premio';
import { SelectorRango } from '../../core/rangos/selector-rango';
import { CampoRiot } from '../../core/riot/campo-riot';
import { leerRango, urlEmblema } from '../../core/rangos/rangos';
import { srcDe } from '../../core/contenido/contenido';
import { FichaJugador } from '../ficha/ficha-jugador';
import { CajaContenido } from '../../core/contenido/caja-contenido';
import { environment } from '../../../environments/environment';
import {
  PremioPuesto, Resultado, agendaDe, avatarDe, claveSerie, destinoDe, enJuego, huecoDe,
  letrasDeFase, piezasDePremio, premiosDe, premiosDeLista, rachaDe,
} from './cuadro';

/** Cada cuánto se vuelve a pedir la página mientras el torneo se juega. */
const REFRESCO_EN_VIVO_MS = 15_000;

/**
 * El portal público de un evento: `/e/:slug`.
 *
 * Dirección de arte y el porqué de cada composición en
 * `admin_ws/docs/eventos/08-portal-publico-diseno.md`. Lo que hay que saber para tocar este
 * archivo:
 *
 * · **Los tokens `--ev-*` se aplican al `:host`, nunca a `:root`.** Esta misma página se pinta
 *   dentro de la vista previa del panel, y unos tokens globales la teñirían entera.
 * · **Lo vivo es el cupo**, no un adorno: cuántos quedan, cuánto falta para que cierre y qué
 *   número te tocaría. Es el drama real de un torneo amateur, que se llena o no se juega.
 * · **La cuenta atrás solo corre en el navegador.** En el servidor se pinta el valor calculado una
 *   vez; un `setInterval` en SSR nunca termina de renderizar.
 */
@Component({
  selector: 'ev-evento-publico',
  host: { '(click)': 'alClic($event)', '(keydown.enter)': 'alTeclaFicha($event)', '(keydown.space)': 'alTeclaFicha($event)' },
  imports: [DatePipe, NgTemplateOutlet, RouterLink, SelectorRango, CajaContenido, CampoRiot, FichaJugador],
  templateUrl: './evento.html',
  styleUrls: ['./competicion.scss', './evento.scss', './pie.scss', './marcador.scss', './magma.scss', './arena.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventoPublico implements OnDestroy {
  private readonly ruta = inject(ActivatedRoute);
  private readonly api = inject(EventoPublicoService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly _pagina = signal<PaginaEvento | null>(null);
  private readonly _error = signal<string | null>(null);
  private readonly _ahora = signal(Date.now());
  private reloj: ReturnType<typeof setInterval> | null = null;
  private refresco: ReturnType<typeof setInterval> | null = null;
  private readonly alVolver = () => {
    if (this.doc.visibilityState === 'visible') void this.refrescarEnVivo();
  };
  private slug = '';

  readonly pagina = this._pagina.asReadonly();
  readonly error = this._error.asReadonly();

  readonly evento = computed(() => this._pagina()?.evento ?? null);
  readonly cupos = computed(() => this._pagina()?.cupos ?? null);
  readonly participantes = computed(() => this._pagina()?.participantes ?? []);
  readonly patrocinadores = computed(() => this._pagina()?.patrocinadores ?? []);
  readonly anuncios = computed(() => this._pagina()?.anuncios ?? []);

  /**
   * El cuadro. `null` mientras no haya nada sorteado, y entonces la sección no existe: una página
   * con los títulos de las rondas y los huecos vacíos promete un torneo que todavía no empezó.
   */
  readonly fases = computed(() => this._pagina()?.competicion?.fases ?? []);
  readonly proximas = computed(() => this._pagina()?.competicion?.proximas ?? []);

  /** Las fases para pintar: la abierta primero y las demás en su orden. */
  readonly fasesVista = computed(() => {
    const todas = this.fases();
    const abierta = todas.find((f) => f.abierta);
    return abierta ? [abierta, ...todas.filter((f) => f !== abierta)] : todas;
  });

  esUltimaFase(fase: FasePublica): boolean {
    const todas = this.fases();
    return todas[todas.length - 1] === fase;
  }

  /** La jornada que se despliega: la primera con algo por jugar; terminada la fase, la última. */
  jornadaViva(fase: FasePublica): number | null {
    const viva = fase.rondas.find((r) => r.partidos.some((p) => !p.cerrado));
    return (viva ?? fase.rondas[fase.rondas.length - 1])?.ronda ?? null;
  }

  /** Liga con impares: quién descansa esa jornada (el que no aparece en ningún partido). */
  descansan(fase: FasePublica, ronda: RondaPublica): string | null {
    if (fase.formato !== 'liga') return null;
    const juegan = new Set(ronda.partidos.flatMap((p) => [p.nombre_a, p.nombre_b]));
    const libres = fase.clasificacion.map((f) => f.nombre).filter((n) => !juegan.has(n));
    return libres.length ? libres.join(', ') : null;
  }
  readonly hayCuadro = computed(() => this.fases().length > 0);

  /**
   * La zona del evento. El backend manda un INSTANTE (`2026-12-06T00:00:00.000Z`), no una hora
   * de pared: el parser de `conection.js` ancla el `timestamp without time zone` de la base a
   * -05:00 al leerlo, y JSON lo serializa en UTC.
   *
   * Por eso la página formatea **en la zona del evento**, en vez de cortar la cadena y dejar que
   * el navegador la lea como local. Cortarla parecía funcionar en Bogotá y corría el torneo cinco
   * horas para cualquiera que lo mirara desde otro sitio — que es justo la gente a la que se le
   * comparte el enlace.
   */
  private readonly ZONA = 'America/Bogota';

  /** El instante que manda el backend, o `null` si no hay fecha o no se entiende. */
  private instante(valor: string | null | undefined): Date | null {
    if (!valor) return null;
    const d = new Date(valor);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  /** Formatea un instante en la hora de pared del evento. */
  private enZona(valor: string | null | undefined, opciones: Intl.DateTimeFormatOptions): string {
    const d = this.instante(valor);
    if (!d) return '';
    return new Intl.DateTimeFormat('es-CO', { ...opciones, timeZone: this.ZONA }).format(d);
  }

  /**
   * El título, partido en DOS líneas: la primera palabra en el acento y el resto debajo.
   * Se calcula aquí y no en la plantilla porque el blueprint pide dos líneas, no una por palabra.
   */
  readonly tituloLineas = computed<string[]>(() => {
    const nombre = this.evento()?.nombre?.trim() ?? '';
    if (!nombre) return [];
    const partes = nombre.split(/\s+/);
    if (partes.length === 1) return partes;
    return [partes[0], partes.slice(1).join(' ')];
  });

  /** La descripción, línea a línea, para la escalera. Cinco como mucho: es una afirmación. */
  readonly lineasIntro = computed<string[]>(() =>
    (this.evento()?.descripcion ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 5),
  );

  /**
   * Cuándo empieza, en una frase y con mayúscula inicial.
   *
   * El `DatePipe` devuelve «sábado» en minúscula, que es lo correcto en medio de una frase y
   * chirría detrás de un punto. Se arma aquí porque es la primera línea que lee el visitante.
   */
  readonly fechaTexto = computed(() => {
    const texto = this.enZona(this.evento()?.fecha_inicio, {
      weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
    });
    return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : '';
  });

  /** Dónde se juega, en una sola frase: es lo que el visitante pregunta primero. */
  readonly donde = computed(() => {
    const e = this.evento();
    if (!e) return '';
    if (e.presencia === 'virtual') return 'en línea';
    const sitio = [e.lugar, e.ciudad].filter(Boolean).join(', ');
    return sitio || (e.presencia === 'mixto' ? 'presencial y en línea' : 'presencial');
  });

  /**
   * La cuenta atrás al cierre de inscripciones.
   *
   * Devuelve texto y no milisegundos a propósito: lo que la página necesita es una frase, y
   * calcularla aquí deja el `<time>` de la plantilla con el `datetime` correcto para quien lea
   * con lector de pantalla.
   */
  readonly cuentaAtras = computed(() => {
    const hasta = this.evento()?.inscripcion_hasta;
    if (!hasta) return null;

    // Aquí no hay zona que aplicar: una cuenta atrás es un instante, y el backend ya manda el
    // instante. Lo que había antes volvía a anclar a -05:00 algo que ya venía en UTC.
    const limite = this.instante(hasta);
    if (!limite) return null;
    const falta = limite.getTime() - this._ahora();
    if (falta <= 0) return 'las inscripciones ya cerraron';

    const d = Math.floor(falta / 86_400_000);
    const h = Math.floor(falta / 3_600_000) % 24;
    const m = Math.floor(falta / 60_000) % 60;
    const s = Math.floor(falta / 1_000) % 60;
    if (d > 0) return `${d} ${d === 1 ? 'día' : 'días'} ${h} h ${m} min`;
    return `${h} h ${m} min ${String(s).padStart(2, '0')} s`;
  });

  /** El texto del cupo. `null` en el máximo significa «sin tope», no «cero». */
  readonly textoCupo = computed(() => {
    const c = this.cupos();
    if (!c) return '';
    if (c.maximo === null) return `${c.confirmados} inscritos`;
    return c.libres && c.libres > 0 ? `de ${c.maximo} cupos` : 'cupos agotados';
  });

  readonly libres = computed(() => {
    const c = this.cupos();
    if (!c) return null;
    return c.maximo === null ? c.confirmados : c.libres;
  });

  /** ¿Se llenó? Con tope y sin huecos. Sin tope nunca se llena. */
  readonly lleno = computed(() => {
    const c = this.cupos();
    return Boolean(c && c.maximo !== null && (c.libres ?? 0) <= 0);
  });

  // ── El estado, y todo lo que el estado decide ────────────────────────────────
  //
  // Esta página la abre gente muy distinta en momentos muy distintos: quien busca cupo dos
  // semanas antes, quien mira la llave mientras se juega y quien entra el lunes a ver quién
  // ganó. Lo que cambia entre los tres NO es el contenido —es el mismo evento— sino **qué va
  // primero**. De aquí sale eso: el rótulo del estado, a qué cuenta el contador, qué dice la
  // franja de acción y en qué orden se apilan las secciones.
  //
  // Todo es presentación: ni una de estas señales decide nada que el backend no haya decidido ya.

  readonly estadoEtiqueta = computed(() => {
    const mapa: Record<string, string> = {
      borrador: 'Borrador',
      publicado: 'Anunciado',
      inscripcion_abierta: this.lleno() ? 'Cupos agotados' : 'Inscripciones abiertas',
      inscripcion_cerrada: 'Inscripciones cerradas',
      en_curso: 'En curso',
      finalizado: 'Finalizado',
      cancelado: 'Cancelado',
      archivado: 'Archivado',
    };
    return mapa[this.evento()?.estado ?? ''] ?? '';
  });

  /**
   * El contador, en bloques.
   *
   * **A qué cuenta depende del momento**, y esa es la gracia: antes de que abran, a la apertura;
   * con las inscripciones abiertas, al cierre —que es lo que aprieta—; cerradas o anunciadas, al
   * pitido inicial. En curso y finalizado no hay nada que contar y devuelve `null`: un contador
   * a cero es ruido.
   *
   * Devuelve las piezas por separado y no una frase porque el ejemplo que pidió el cliente las
   * pinta como cuatro cifras, y una frase no se puede maquetar así.
   */
  readonly cuenta = computed<
    { rotulo: string; dias: number; horas: number; min: number; seg: number; hasta: string } | null
  >(() => {
    const e = this.evento();
    if (!e) return null;

    const objetivo = (() => {
      switch (e.estado) {
        case 'inscripcion_abierta':
          return e.inscripcion_hasta
            ? { rotulo: 'Las inscripciones cierran en', valor: e.inscripcion_hasta }
            : { rotulo: 'El torneo empieza en', valor: e.fecha_inicio };
        case 'publicado':
          return e.inscripcion_desde && this.instante(e.inscripcion_desde)!.getTime() > this._ahora()
            ? { rotulo: 'Las inscripciones abren en', valor: e.inscripcion_desde }
            : { rotulo: 'El torneo empieza en', valor: e.fecha_inicio };
        case 'inscripcion_cerrada':
          return { rotulo: 'El torneo empieza en', valor: e.fecha_inicio };
        default:
          return null;
      }
    })();

    if (!objetivo?.valor) return null;
    const limite = this.instante(objetivo.valor);
    if (!limite) return null;

    const falta = limite.getTime() - this._ahora();
    if (falta <= 0) return null;

    return {
      rotulo: objetivo.rotulo,
      dias: Math.floor(falta / 86_400_000),
      horas: Math.floor(falta / 3_600_000) % 24,
      min: Math.floor(falta / 60_000) % 60,
      seg: Math.floor(falta / 1_000) % 60,
      hasta: objetivo.valor,
    };
  });

  /**
   * La franja de acción: una sola cosa que hacer, la que toca ahora.
   *
   * `ancla` apunta a una sección de esta misma página; no hay navegación nueva.
   */
  readonly accion = computed<{ dicho: string; boton: string; ancla: string; fuerte: boolean } | null>(() => {
    const e = this.evento();
    if (!e) return null;
    const c = this.cupos();

    if (this.acuse()) return null;

    if (this.formularioAbierto()) {
      const libres = this.libres();
      return this.lleno()
        ? {
            fuerte: true,
            dicho: e.permite_lista_espera
              ? 'Los cupos se agotaron, pero la lista de espera sigue abierta.'
              : 'Los cupos se agotaron.',
            boton: e.permite_lista_espera ? 'Entrar a la lista de espera' : 'Ver los inscritos',
            ancla: e.permite_lista_espera ? '#inscripcion' : '#inscritos',
          }
        : {
            fuerte: true,
            dicho: libres
              ? `Quedan ${libres} ${libres === 1 ? 'cupo' : 'cupos'}. Se entra por orden de llegada.`
              : 'Las inscripciones están abiertas.',
            boton: this.esEquipo() ? 'Inscribir a mi equipo' : 'Pedir mi cupo',
            ancla: '#inscripcion',
          };
    }

    if (e.estado === 'en_curso') {
      return this.hayCuadro()
        ? { fuerte: true, dicho: 'El torneo se está jugando ahora mismo.', boton: 'Ver la competición', ancla: '#cuadro' }
        : { fuerte: true, dicho: 'El torneo se está jugando ahora mismo.', boton: 'Ver a los inscritos', ancla: '#inscritos' };
    }

    if (e.estado === 'finalizado') {
      // El campeón es el de la ÚLTIMA fase. Con liga + llave, la liga también tiene podio y su
      // primero no es el campeón del torneo (2026-12-11: el aviso decía el líder de la liga).
      const fs = this.fases();
      const campeon = fs.length ? fs[fs.length - 1].podio.find((p) => p.puesto === 1) : undefined;
      return {
        fuerte: Boolean(campeon),
        dicho: campeon ? `Campeón: ${campeon.nombre}.` : 'El torneo terminó.',
        boton: this.hayCuadro() ? 'Ver los resultados' : 'Ver a los inscritos',
        ancla: this.hayCuadro() ? '#cuadro' : '#inscritos',
      };
    }

    if (e.estado === 'inscripcion_cerrada') {
      return {
        fuerte: false,
        dicho: `Las inscripciones se cerraron con ${c?.confirmados ?? 0} ${
          (c?.confirmados ?? 0) === 1 ? 'inscrito' : 'inscritos'
        }.`,
        boton: 'Ver a los inscritos',
        ancla: '#inscritos',
      };
    }

    const motivo = this.motivoCierre();
    return motivo ? { fuerte: false, dicho: motivo, boton: 'Ver el evento', ancla: '#vista-general' } : null;
  });

  /**
   * La ficha técnica: lo que alguien pregunta antes de decidir si va.
   *
   * Estaba repartida por media página —la modalidad en el subtítulo de la portada, el aforo en
   * un contador, el check-in escondido en un párrafo— y por eso la página «no se entendía». Aquí
   * va junta, en fichas del mismo tamaño. **Un dato que no existe no pinta ficha vacía.**
   */
  readonly datos = computed<{ rotulo: string; valor: string }[]>(() => {
    const e = this.evento();
    if (!e) return [];
    const c = this.cupos();
    const fase = this.fases()[0];
    const fichas: { rotulo: string; valor: string }[] = [];
    const pon = (rotulo: string, valor: string | null | undefined) => {
      if (valor) fichas.push({ rotulo, valor });
    };

    pon('Modalidad', e.modalidad ? e.modalidad.charAt(0) + e.modalidad.slice(1).toLowerCase() : null);
    pon('Juego', e.juego);
    pon(
      'Participan',
      e.tipo_participante === 'equipo'
        ? `Equipos de ${e.jugadores_titulares ?? '—'}${
            e.jugadores_suplentes ? ` (+${e.jugadores_suplentes})` : ''
          }`
        : 'Jugadores sueltos',
    );
    if (fase) {
      // Con varias fases se nombran todas: «Todos contra todos (Bo1) → eliminación directa (Bo1,
      // final Bo3)». Antes salía solo la primera y la llave no aparecía en la ficha.
      const todas: (FasePublica | FaseProxima)[] = [...this.fases(), ...this.proximas()];
      const nombre = (f: FasePublica | FaseProxima) =>
        f.formato === 'suizo' ? 'suizo' : f.formato === 'liga' ? 'todos contra todos'
          : f.formato === 'eliminacion_doble' ? 'doble eliminación' : 'eliminación directa';
      const texto = todas.length > 1
        ? todas.map((f) => `${nombre(f)} (${this.mejorDeTexto(f)})`).join(' → ')
        : `${nombre(fase)}, al mejor de ${fase.mejor_de}`;
      pon('Formato', texto.charAt(0).toUpperCase() + texto.slice(1));
    }
    pon('Cupo', c ? (c.maximo === null ? `${c.confirmados} inscritos` : `${c.confirmados} de ${c.maximo}`) : null);
    pon('Empieza', this.fechaTexto());
    pon(
      'Termina',
      this.enZona(e.fecha_fin, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }),
    );
    pon('Dónde', this.donde());
    pon(
      'Inscripciones',
      e.inscripcion_hasta
        ? `Hasta el ${this.enZona(e.inscripcion_hasta, { day: 'numeric', month: 'long' })}`
        : this.inscripcion()?.abierta
          ? 'Abiertas'
          : null,
    );
    pon('Check-in', e.checkin_minutos_antes ? `${e.checkin_minutos_antes} minutos antes` : null);
    pon(
      'Resultados',
      e.usa_competicion
        ? e.reporta_resultado === 'staff'
          ? 'Los reporta el staff'
          : 'Los reportan los participantes'
        : null,
    );
    return fichas;
  });

  // ── Ronda 2 de la identidad (2026-12-10): la ficha con jerarquía ─────────────────────────

  /** Los cuatro datos que se preguntan primero van grandes; el resto, en una lista con iconos. */
  private static readonly DATOS_CLAVE = ['Juego', 'Formato', 'Cupo', 'Empieza'];
  readonly datosClave = computed(() =>
    EventoPublico.DATOS_CLAVE.map((r) => this.datos().find((d) => d.rotulo === r)).filter(
      (d): d is { rotulo: string; valor: string } => !!d,
    ),
  );
  readonly datosResto = computed(() =>
    this.datos().filter((d) => !EventoPublico.DATOS_CLAVE.includes(d.rotulo)),
  );
  /** El llenado del cupo, para la barra. Sin máximo no hay barra. */
  readonly cupoPct = computed(() => {
    const c = this.cupos();
    return c?.maximo ? Math.min(100, Math.round((c.confirmados * 100) / c.maximo)) : null;
  });
  /** La ficha de la fecha: «En curso» mientras se juega, la cuenta atrás antes, la fecha después. */
  readonly fechaClave = computed(() => {
    const e = this.evento();
    if (!e) return null;
    if (e.estado === 'en_curso') {
      const fin = this.enZona(e.fecha_fin, { day: 'numeric', month: 'long' });
      return { rotulo: 'Estado', valor: 'En curso', pie: fin ? `Termina el ${fin}` : null, vivo: true };
    }
    const k = this.cuenta();
    if (k && k.rotulo === 'El torneo empieza en') {
      const valor = k.dias ? `${k.dias} d ${k.horas} h` : `${k.horas} h ${k.min} min`;
      return { rotulo: 'Empieza en', valor, pie: this.fechaTexto(), vivo: false };
    }
    return { rotulo: 'Empieza', valor: this.fechaTexto() ?? '', pie: null, vivo: false };
  });

  /** Las reglas, una por línea del reglamento, con un título que sale de lo que dicen. */
  readonly reglasLista = computed(() =>
    (this.evento()?.reglamento ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((texto) => ({ texto, ...tipoRegla(texto) })),
  );

  /**
   * El orden de las secciones, por estado.
   *
   * Es el cambio que pidió el cliente: la misma página cuenta otra cosa según el momento. Con
   * cupo abierto manda la inscripción; lleno, manda el premio —que es lo que convence a alguien
   * de entrar en la lista de espera—; en juego, manda el cuadro; terminado, el podio.
   *
   * Se resuelve con `order` de CSS y no reordenando la plantilla: el HTML conserva un orden
   * natural, que es el que leen el crawler de WhatsApp y quien navega sin hoja de estilos.
   */
  private static readonly PRIORIDAD: Record<string, readonly string[]> = {
    // Desde 2026-12-10 la vista general va en el héroe, y «inscritos» y «reglas» van SIEMPRE
    // seguidos: en pantalla ancha comparten fila (`.mitad`), y separados dejarían media fila vacía.
    publicado: ['avisos', 'premios', 'sobre', 'inscripcion', 'inscritos', 'reglas', 'ambiente', 'patrocinadores'],
    inscripcion_abierta: ['avisos', 'inscripcion', 'premios', 'sobre', 'inscritos', 'reglas', 'ambiente', 'patrocinadores'],
    lleno: ['avisos', 'premios', 'inscripcion', 'inscritos', 'reglas', 'sobre', 'ambiente', 'patrocinadores'],
    inscripcion_cerrada: ['avisos', 'inscritos', 'reglas', 'premios', 'sobre', 'ambiente', 'patrocinadores', 'inscripcion'],
    en_curso: ['avisos', 'cuadro', 'partidos', 'premios', 'inscritos', 'reglas', 'sobre', 'ambiente', 'patrocinadores'],
    finalizado: ['avisos', 'cuadro', 'premios', 'partidos', 'inscritos', 'reglas', 'sobre', 'ambiente', 'patrocinadores'],
  };

  private readonly guion = computed<readonly string[]>(() => {
    const estado = this.evento()?.estado ?? '';
    const clave = estado === 'inscripcion_abierta' && this.lleno() ? 'lleno' : estado;
    return EventoPublico.PRIORIDAD[clave] ?? EventoPublico.PRIORIDAD['publicado'];
  });

  /** El `order` de una sección. Lo que no esté en el guion del estado se va al final. */
  orden(seccion: string): number {
    const i = this.guion().indexOf(seccion);
    return i === -1 ? 90 : i;
  }

  /**
   * Los saltos de la barra de navegación, en el MISMO orden en que se van a encontrar.
   *
   * Solo lo que existe: una barra que ofrece «El cuadro» en un torneo sin sorteo lleva a un
   * ancla que no está.
   */
  readonly saltos = computed<{ ancla: string; texto: string }[]>(() => {
    const e = this.evento();
    if (!e) return [];
    const hay: Record<string, boolean> = {
      cuadro: this.hayCuadro(),
      partidos: this.hayAgenda(),
      inscripcion: this.formularioAbierto() || Boolean(this.acuse()),
      premios: Boolean(e.premios || e.premios_lista?.length),
      sobre: Boolean(e.descripcion),
      inscritos: this.participantes().length > 0,
      reglas: Boolean(e.reglamento),
    };
    const texto: Record<string, string> = {
      'vista-general': 'Vista general',
      cuadro: 'Competición',
      partidos: 'Partidos',
      inscripcion: 'Inscripción',
      premios: 'Premios',
      sobre: 'El torneo',
      inscritos: 'Inscritos',
      reglas: 'Las reglas',
    };
    return this.guion()
      .filter((s) => hay[s])
      .map((s) => ({ ancla: `#${s}`, texto: texto[s] }));
  });


  // ── El cuadro ────────────────────────────────────────────────────────────────
  //
  // Son funciones y no `computed`: cada una depende del partido o la fase que la plantilla le
  // pasa, no del estado del componente. Un `computed` por partido en un cuadro de 16 serían 31
  // señales para pintar lo mismo.

  /** Quién juega este lado, o de dónde saldrá mientras el hueco esté vacío. */
  nombreLado(partido: PartidoPublico, lado: 'a' | 'b'): string {
    const nombre = lado === 'a' ? partido.nombre_a : partido.nombre_b;
    if (nombre) return nombre;
    const origen = lado === 'a' ? partido.origen_a : partido.origen_b;
    return origen || 'Por definir';
  }

  esGanador(partido: PartidoPublico, lado: 'a' | 'b'): boolean {
    return partido.ganador === lado;
  }

  /** Un bye tiene un solo lado: no es un partido con un hueco, es un pase. */
  esBye(partido: PartidoPublico): boolean {
    return partido.estado === 'bye';
  }

  /**
   * La coletilla de un partido: lo que hay que saber de él aparte del marcador.
   *
   * `en_disputa` se dice tal cual, con sus palabras: el partido está en revisión y esconderlo es
   * lo que hace que la gente pregunte en el chat.
   */
  notaPartido(partido: PartidoPublico): string {
    if (partido.estado === 'bye') return 'pasa directo';
    if (partido.estado === 'walkover') return 'no se presentó';
    if (partido.estado === 'doble_ausencia') return 'no se presentó ninguno';
    if (partido.estado === 'en_disputa') return 'en revisión';
    if (partido.estado === 'en_juego') return 'jugando ahora';
    if (partido.cerrado) return '';

    const cuando = this.horaPartido(partido);
    const donde = partido.estacion;
    if (cuando && donde) return `${cuando} · ${donde}`;
    return cuando || donde || '';
  }

  /**
   * La hora de un partido programado, en la hora del evento.
   *
   * Va en la zona del torneo y no en la del visitante: el organizador anunció «8:30 p. m.» por
   * WhatsApp y la página tiene que decir lo mismo. Traducirlo al huso de quien mira es correcto
   * para una cuenta atrás y confuso para una cita.
   */
  horaPartido(partido: PartidoPublico): string {
    return this.enZona(partido.programado_en, {
      weekday: 'short', hour: 'numeric', minute: '2-digit',
    });
  }

  /** Qué es esta fase y por dónde va, en una frase. */
  resumenFase(fase: FasePublica): string {
    const partes: string[] = [];
    partes.push(fase.formato === 'eliminacion_simple'
      ? 'Eliminación directa'
      : fase.formato === 'eliminacion_doble'
        ? 'Doble eliminación: llave superior, llave inferior y gran final'
      : fase.formato === 'liga'
        ? `Todos contra todos${fase.vueltas === 2 ? ' a ida y vuelta' : ''}, ${fase.total_rondas} ${fase.total_rondas === 1 ? 'jornada' : 'jornadas'}`
        : `Suizo a ${fase.total_rondas} ${fase.total_rondas === 1 ? 'ronda' : 'rondas'}`);
    partes.push(fase.mejor_de === 1 ? 'a un partido' : `al mejor de ${fase.mejor_de}`);
    if (fase.mejor_de_semifinal && fase.mejor_de_semifinal !== fase.mejor_de) {
      partes.push(`${fase.formato === 'eliminacion_doble' ? 'finales de llave' : 'semifinales'} al mejor de ${fase.mejor_de_semifinal}`);
    }
    if (fase.mejor_de_final && fase.mejor_de_final !== fase.mejor_de) {
      partes.push(`final al mejor de ${fase.mejor_de_final}`);
    }
    partes.push(`${fase.participantes} participantes`);

    const frase = `${partes.join(', ')}.`;
    if (fase.estado === 'finalizada') return `${frase} Terminada.`;
    if (fase.estado === 'requiere_revision') return `${frase} En revisión por el organizador.`;

    const ultima = this.rondaEnJuego(fase);
    return ultima ? `${frase} Ahora, ${ultima.toLowerCase()}.` : frase;
  }

  /** El nombre de la primera ronda que aún tiene partidos abiertos. */
  rondaEnJuego(fase: FasePublica): string | null {
    const abierta = fase.rondas.find((r) => r.partidos.some((p) => !p.cerrado));
    return abierta?.nombre ?? null;
  }

  /**
   * Las columnas de desempate de esta fase, **en el orden en que desempatan**.
   *
   * El orden importa: con los mismos puntos, el primero de la cadena es el que decide. Sale de
   * la configuración de la fase, no de las claves del JSONB —que llegan en el orden que les dé
   * PostgreSQL—, y se filtra por lo que de verdad está calculado para no pintar columnas vacías.
   */
  desempatesDe(fase: FasePublica): string[] {
    const calculados = new Set<string>();
    for (const fila of fase.clasificacion) {
      for (const clave of Object.keys(fila.desempate || {})) calculados.add(clave);
    }
    const enOrden = (fase.desempates || []).filter((c) => calculados.has(c));
    // En una liga todos jugaron contra los mismos: Buchholz y OMW% no separan a nadie y serían
    // columnas de ruido. Solo lo que está en su cadena.
    if (fase.formato === 'liga') return enOrden;
    const sobrantes = [...calculados].filter((c) => !enOrden.includes(c));
    return [...enOrden, ...sobrantes];
  }

  /** El nombre de un desempate tal como se dice. `omw` en una cabecera no es una palabra. */
  /** Los desempates de una fila en una línea («Buchholz 9 · GW 75»), para el título de los puntos. */
  desempateTexto(fase: FasePublica, fila: FasePublica['clasificacion'][number]): string | null {
    const claves = this.desempatesDe(fase);
    if (!claves.length) return null;
    return claves.map((c) => `${this.nombreDesempate(c)} ${fila.desempate?.[c] ?? '—'}`).join(' · ');
  }

  nombreDesempate(clave: string): string {
    const nombres: Record<string, string> = {
      buchholz: 'Buchholz',
      omw: 'OMW',
      gw: 'GW',
      directo: 'Directo',
      dif_partidas: 'Dif.',
    };
    return nombres[clave] ?? clave;
  }

  /** «Bo1» o «Bo1, final Bo3»: el «mejor de» de una fase, con el de la final si es otro. */
  mejorDeTexto(fase: FasePublica | FaseProxima): string {
    const partes = [`Bo${fase.mejor_de}`];
    const semi = fase.mejor_de_semifinal;
    const final = fase.mejor_de_final;
    if (semi && semi !== fase.mejor_de) partes.push(`semifinales Bo${semi}`);
    if (final && final !== fase.mejor_de) partes.push(`final Bo${final}`);
    return partes.join(', ');
  }

  /** «Victoria 3 · empate 1 · derrota 0. Pasan los 4 primeros.» La otra regla de la tabla. */
  reglaPuntos(fase: FasePublica): string {
    const p = fase.puntos;
    const partes: string[] = [];
    if (p) {
      const n = (v: number) => String(v).replace('.', ',');
      partes.push(p.empate === 0 && p.derrota === 0
        ? `Cada victoria suma ${n(p.victoria)} ${p.victoria === 1 ? 'punto' : 'puntos'}.`
        : `Victoria ${n(p.victoria)}, empate ${n(p.empate)}, derrota ${n(p.derrota)}.`);
    }
    if (fase.clasifican) {
      const siguiente = [...this.fases(), ...this.proximas()].find((f) => f.orden > fase.orden);
      partes.push(siguiente
        ? `Pasan los ${fase.clasifican} primeros a «${siguiente.nombre}».`
        : `Pasan los ${fase.clasifican} primeros.`);
    }
    return partes.join(' ');
  }

  /** «Empates: Buchholz, luego OMW.» Es la regla, y va donde se mira la tabla. */
  reglaDesempate(fase: FasePublica): string {
    // La regla es la cadena entera, aunque algún criterio (el directo) no sea una columna.
    const frase: Record<string, string> = {
      directo: 'el enfrentamiento directo', dif_partidas: 'la diferencia de partidas',
      gw: 'el porcentaje de partidas ganadas',
    };
    const cadena = fase.desempates?.length ? fase.desempates : this.desempatesDe(fase);
    const claves = cadena.map((c) => frase[c] ?? this.nombreDesempate(c));
    if (!claves.length) return '';
    if (claves.length === 1) return `Los empates los decide ${claves[0]}.`;
    return `Los empates los decide ${claves[0]}, y después ${claves.slice(1).join(', ')}.`;
  }

  // ── La identidad «arena» (2026-12-10) ───────────────────────────────────────
  //
  // Lo que el rediseño inspirado en soloqchallenge.gg necesita del cuadro: letras por serie,
  // huecos cortos («Gan. C»), a dónde va el ganador al pasar el ratón, la racha de cada uno, quién
  // juega ahora y la agenda. La lógica vive en `cuadro.ts`, que es puro y tiene sus pruebas; aquí
  // solo se ata a las señales.

  /** La letra de cada serie, una tabla por fase (mismo índice que `fases()`). */
  readonly letras = computed(() =>
    this.fases().map((f) => (f.formato === 'eliminacion_simple' ? letrasDeFase(f) : new Map<string, string>())),
  );

  /** Los nombres que están jugando ahora mismo: llevan la marca «En vivo» en todas partes. */
  readonly vivos = computed(() => enJuego(this.fases()));

  /** Próximos y resultados, la sección «Partidos». */
  readonly agenda = computed(() => agendaDe(this.fases()));

  // ── Campeones y draft en la agenda (2026-12-13) ──────────────────────────
  private readonly _campeones = signal<Map<string, { nombre?: string; imagen?: string }>>(new Map());

  campeonPub(clave: string): { nombre?: string; imagen?: string } {
    return this._campeones().get(clave) ?? { nombre: clave };
  }

  slugActual(): string {
    return this.slug;
  }

  /** El catálogo solo se pide si algún partido ya tiene campeón sorteado. */
  private cargarCampeones(p: PaginaEvento): void {
    if (this._campeones().size || !this.esNavegador) return;
    const hay = (p.competicion?.fases ?? []).some((f) =>
      (f.rondas ?? []).some((r) => (r.partidos ?? []).some((x) => (x.campeones ?? []).length)));
    const juego = p.evento.juego_clave ?? 'LOL';
    const hayMapas = (p.competicion?.fases ?? []).some((f) =>
      (f.rondas ?? []).some((r) => (r.partidos ?? []).some((x) => (x.mapas ?? []).length)));
    if (hayMapas && !this._mapas().size) {
      this.api.mapas(juego).then((l) => this._mapas.set(new Map(l.map((m) => [m.clave, m])))).catch(() => undefined);
    }
    if (!hay) return;
    this.api.campeones(juego)
      .then((l) => this._campeones.set(new Map(l.map((c) => [c.clave, c]))))
      .catch(() => undefined);
  }

  /** Los mapas de Valorant por clave, para la agenda. */
  private readonly _mapas = signal<Map<string, MapaPublico>>(new Map());
  mapaPub(clave: string | null | undefined): MapaPublico | null {
    return clave ? this._mapas().get(clave) ?? null : null;
  }
  readonly hayAgenda = computed(
    () => this.agenda().proximos.length + this.agenda().resultados.length > 0,
  );
  /** La serie que se está jugando ahora, para el héroe. La primera si hay varias. */
  readonly enVivo = computed(() => {
    const s = this.agenda().proximos[0];
    return s && s.partido.estado === 'en_juego' ? s : null;
  });

  /** Los próximos sin la serie en vivo, que ya va arriba como marcador de transmisión. */
  readonly proximosSinVivo = computed(() =>
    this.agenda().proximos.filter((s) => s !== this.enVivo()),
  );

  /**
   * Quien ya quedó fuera: perdió una serie cerrada y no tiene otra pendiente (el tercer puesto,
   * por ejemplo), o no clasificó en un suizo terminado que da paso a otra fase.
   */
  readonly eliminados = computed(() => {
    const fuera = new Set<string>();
    const pendientes = new Set<string>();
    const fases = this.fases();
    fases.forEach((f, i) => {
      if (f.formato === 'suizo') {
        if (f.estado === 'finalizada' && i < fases.length - 1 && f.clasificacion.some((c) => c.clasificado)) {
          f.clasificacion.filter((c) => !c.clasificado).forEach((c) => fuera.add(c.nombre));
        }
        return;
      }
      for (const r of f.rondas) {
        for (const p of r.partidos) {
          if (!p.cerrado) {
            if (p.nombre_a) pendientes.add(p.nombre_a);
            if (p.nombre_b) pendientes.add(p.nombre_b);
          } else if (p.ganador) {
            const pierde = p.ganador === 'a' ? p.nombre_b : p.nombre_a;
            if (pierde) fuera.add(pierde);
          }
        }
      }
    });
    pendientes.forEach((n) => fuera.delete(n));
    return fuera;
  });

  private readonly puestosFinales = computed(() => {
    const m = new Map<string, number>();
    this.fases().at(-1)?.podio.forEach((p) => m.set(p.nombre, p.puesto));
    return m;
  });

  /** El estado de un inscrito en su tarjeta. Solo lo que el JSON público permite saber. */
  estadoInscrito(nombre: string, checkin: boolean): { clase: string; texto: string } {
    const puesto = this.puestosFinales().get(nombre);
    if (puesto === 1) return { clase: 'campeon', texto: 'Campeón' };
    if (puesto) return { clase: 'podio', texto: `${puesto}.º puesto` };
    if (this.vivos().has(nombre)) return { clase: 'vivo', texto: 'En vivo' };
    if (this.eliminados().has(nombre)) return { clase: 'fuera', texto: 'Eliminado' };
    if (checkin) return { clase: 'checkin', texto: 'Check-in' };
    return { clase: 'ok', texto: 'Confirmado' };
  }

  readonly bloquesAgenda = computed(() => [
    { titulo: 'Próximos', lista: this.agenda().proximos, vacio: 'No queda nada por jugar.' },
    { titulo: 'Resultados', lista: this.agenda().resultados, vacio: 'Todavía no se ha cerrado ningún partido.' },
  ]);

  /**
   * La serie bajo el ratón (o con el foco del teclado), y lo que se ilumina con ella.
   *
   * Es una señal y no un `:hover` de CSS porque lo que se enciende es OTRA tarjeta —la serie a la
   * que va el ganador— y CSS no sabe llegar a una tarjeta de otra columna.
   */
  private readonly _foco = signal<{ fase: number; clave: string } | null>(null);

  private readonly destinoFoco = computed(() => {
    const f = this._foco();
    if (!f) return null;
    const fase = this.fases()[f.fase];
    const partido = fase?.rondas.flatMap((r) => r.partidos).find((p) => claveSerie(p) === f.clave);
    if (!fase || !partido) return null;
    return { fase: f.fase, origen: f.clave, ...destinoDe(fase, partido) };
  });

  enfocar(fase: number, partido: PartidoPublico): void {
    if (this.fases()[fase]?.formato !== 'eliminacion_simple' || this.esBye(partido)) return;
    this._foco.set({ fase, clave: claveSerie(partido) });
  }

  soltar(): void { this._foco.set(null); }

  /** ¿Hay una serie enfocada en esta fase con algún destino? Atenúa a las demás. */
  hayFoco(fase: number): boolean {
    const d = this.destinoFoco();
    return Boolean(d && d.fase === fase && (d.gana || d.pierde));
  }

  /** El papel de una serie mientras otra está enfocada. */
  papelEnFoco(fase: number, partido: PartidoPublico): 'origen' | 'gana' | 'pierde' | null {
    const d = this.destinoFoco();
    if (!d || d.fase !== fase) return null;
    const k = claveSerie(partido);
    if (k === d.origen) return 'origen';
    if (k === d.gana) return 'gana';
    if (k === d.pierde) return 'pierde';
    return null;
  }

  letraDe(fase: number, partido: PartidoPublico): string {
    return this.letras()[fase]?.get(claveSerie(partido)) ?? '';
  }

  /** «Gan. C» para un hueco, o `null` si no se puede decir de dónde sale. */
  hueco(fase: number, partido: PartidoPublico, lado: 'a' | 'b') {
    const f = this.fases()[fase];
    return f ? huecoDe(f, partido, lado, this.letras()[fase]) : null;
  }

  avatar(nombre: string | null | undefined) { return avatarDe(nombre); }

  // ── Avatares con imagen y ficha del jugador (2026-12-16) ────────────────

  /** La imagen de cada participante (la subida o su ícono de LoL), por nombre en minúsculas. */
  private readonly fotos = computed(() => {
    const m = new Map<string, string>();
    for (const p of this.participantes()) if (p.avatar_url) m.set(p.nombre.toLowerCase(), srcDe(p.avatar_url));
    return m;
  });
  /** Las que no cargaron (CommunityDragon caído, imagen borrada): vuelven a ser iniciales. */
  private readonly fotosRotas = signal<ReadonlySet<string>>(new Set());

  fotoDe(nombre: string | null | undefined): string | null {
    if (!nombre) return null;
    const k = nombre.toLowerCase();
    return this.fotosRotas().has(k) ? null : this.fotos().get(k) ?? null;
  }

  fotoRota(nombre: string | null | undefined): void {
    if (!nombre) return;
    this.fotosRotas.update((s) => new Set(s).add(nombre.toLowerCase()));
  }

  /** El emblema de un rango («Oro II») en el juego del torneo. */
  emblemaRango(rango: string | null | undefined): string | null {
    const r = leerRango(rango, this.evento()?.juego_clave);
    return r ? urlEmblema(r.nivel.icono) : null;
  }

  /** El participante cuya ficha está abierta. */
  readonly fichaAbierta = signal<string | null>(null);

  /** Lo que tiene `data-ficha` abre la ficha (lista, llave, tabla, podio, cruces). */
  private nombreFicha(ev: Event): string | null {
    const el = (ev.target as HTMLElement | null)?.closest?.('[data-ficha]');
    // Un enlace o un botón dentro de la fila hacen lo suyo.
    if (!el || (ev.target as HTMLElement).closest('a, button, input, select, textarea') ) return null;
    return el.getAttribute('data-ficha') || null;
  }

  alTeclaFicha(ev: Event): void {
    const nombre = this.nombreFicha(ev);
    if (!nombre) return;
    ev.preventDefault();
    this.fichaAbierta.set(nombre);
  }

  /** «Comprobar» encontró la cuenta: su rango llena los campos de rango del mismo ámbito. */
  alPerfilRiot(rango: string | null, jugador: number | null): void {
    if (!rango) return;
    if (jugador === null) {
      for (const c of this.camposInscripcion()) if (c.tipo === 'rango') this.escribir(c.clave, rango);
    } else {
      for (const c of this.camposJugador()) if (c.tipo === 'rango') this.escribirDatoJugador(jugador, c.clave, rango);
    }
  }

  racha(fase: FasePublica, nombre: string): Resultado[] { return rachaDe(fase, nombre); }

  /** Las rondas de la llave principal, sin el tercer puesto (que va dentro de la zona final). */
  /** Llave simple o doble: se pinta como cuadro, no como tabla. */
  esCuadro(fase: FasePublica): boolean {
    return fase.formato === 'eliminacion_simple' || fase.formato === 'eliminacion_doble';
  }

  esDoble(fase: FasePublica): boolean {
    return fase.formato === 'eliminacion_doble';
  }

  /**
   * Los cuadros de la fase. La llave simple es uno; la doble eliminación son tres —superior,
   * inferior y gran final—, cada uno con sus columnas, porque la inferior no es un árbol que se
   * cierre como el de arriba (alterna rondas que reciben a los que caen).
   */
  cuadrosDe(fase: FasePublica) {
    if (!this.esDoble(fase)) {
      return [{ clave: 'llave', titulo: null as string | null, rondas: this.rondasPrincipales(fase), filas: this.filasDe(fase), conBronce: true }];
    }
    const de = (llave: string) => fase.rondas.filter((r) => r.llave === llave);
    return [
      { clave: 'superior', titulo: 'Llave superior', rondas: de('superior') },
      { clave: 'inferior', titulo: 'Llave inferior · perdedores', rondas: de('inferior') },
      { clave: 'final', titulo: null, rondas: de('final') },
    ]
      .filter((c) => c.rondas.length)
      .map((c) => ({ ...c, filas: Math.max(1, c.rondas[0].partidos.length), conBronce: false }));
  }

  /** Dentro del cuadro «Llave superior» sobra decir «Superior ·» en cada columna. */
  nombreCorto(nombre: string): string {
    return nombre.replace(/^(Superior|Inferior) · /, '');
  }

  rondasPrincipales(fase: FasePublica) {
    return fase.rondas.filter((r) => r.llave !== 'tercero');
  }

  /** La serie por el bronce, si la fase la juega. */
  bronce(fase: FasePublica): PartidoPublico | null {
    return fase.rondas.find((r) => r.llave === 'tercero')?.partidos[0] ?? null;
  }

  /**
   * Las series de una ronda de dos en dos. Cada par es un bloque con su conector en ángulo (la
   * «llave» dibujada de verdad), y por eso el par —no la serie— es lo que se reparte el alto: así
   * cada serie de la ronda siguiente cae exactamente a la altura de las dos que la alimentan.
   */
  pares(partidos: PartidoPublico[]): PartidoPublico[][] {
    const fuera: PartidoPublico[][] = [];
    for (let i = 0; i < partidos.length; i += 2) fuera.push(partidos.slice(i, i + 2));
    return fuera;
  }

  /** El «al mejor de» de una ronda: el de su primera serie, que el organizador puede subir. */
  mejorDeRonda(partidos: PartidoPublico[], fase: FasePublica): number {
    return partidos.find((p) => p.mejor_de)?.mejor_de ?? fase.mejor_de;
  }

  /** Cuántas series tiene la primera ronda: fija el alto del cuadro. */
  filasDe(fase: FasePublica): number {
    return Math.max(1, this.rondasPrincipales(fase)[0]?.partidos.length ?? 1);
  }

  /** La cabecera de la tarjeta: la hora, «En vivo», «W.O.»… */
  cuandoSerie(partido: PartidoPublico): string {
    switch (partido.estado) {
      case 'en_juego': return 'En vivo';
      case 'bye': return 'Pase directo';
      case 'walkover': return 'W.O.';
      case 'doble_ausencia': return 'Sin rivales';
      case 'en_disputa': return 'En revisión';
    }
    const hora = this.horaCorta(partido.programado_en);
    if (hora) return hora;
    if (partido.cerrado) return 'Terminado';
    return partido.nombre_a && partido.nombre_b ? 'Por programar' : 'Por definir';
  }

  /** «sáb 12 · 7:00 p. m.», en la hora del evento (como el resto de la página). */
  horaCorta(valor: string | null | undefined): string {
    const dia = this.enZona(valor, { weekday: 'short', day: 'numeric' });
    const hora = this.enZona(valor, { hour: 'numeric', minute: '2-digit' });
    return dia ? `${dia.replace(/[.,]/g, '')} · ${hora}` : '';
  }

  /** El porcentaje de partidas ganadas, entero. `null` si todavía no jugó ninguna. */
  porcentaje(ganadas: number, perdidas: number): number | null {
    const total = ganadas + perdidas;
    return total ? Math.round((ganadas / total) * 100) : null;
  }

  /** Los premios, por puesto, sacados del texto libre del organizador. */
  readonly premiosPorPuesto = computed(() => {
    const e = this.evento();
    return e?.premios_lista?.length
      ? premiosDeLista(e.premios_lista, e.premios_estilo ?? 'campeon')
      : premiosDe(e?.premios);
  });

  /**
   * El podio de premios en el orden en que se dibuja: segundo, primero, tercero —el campeón en
   * medio y más alto— y del cuarto en adelante detrás. Cada uno con su ganador cuando lo hay.
   */
  readonly podioPremios = computed<(PremioPuesto & { ganador: string | null })[]>(() => {
    const { puestos } = this.premiosPorPuesto();
    const fases = this.fases();
    const podio = fases.length ? fases[fases.length - 1].podio : [];
    const conGanador = puestos.map((p) => ({
      ...p,
      ganador: podio.find((x) => x.puesto === p.puesto)?.nombre ?? null,
    }));
    const delante = [2, 1, 3]
      .map((n) => conGanador.find((p) => p.puesto === n))
      .filter((p): p is PremioPuesto & { ganador: string | null } => p !== undefined);
    return [...delante, ...conGanador.filter((p) => p.puesto > 3)];
  });

  /** El patrocinador que encabeza: el de nivel «Principal», o el primero de la lista. */
  readonly patrocinadorPrincipal = computed(() => {
    const lista = this.patrocinadores();
    return lista.find((p) => /principal|oficial/i.test(p.nivel ?? '')) ?? lista[0] ?? null;
  });

  /**
   * Los patrocinadores de la cinta, repetidos hasta llenarla. La cinta pinta la lista DOS veces
   * y se desliza media longitud; con tres nombres esa media longitud no llega al ancho de la
   * pantalla y se ve el hueco del bucle. Con menos de cuatro no se mueve (`cinta--quieta`).
   */
  readonly cinta = computed(() => {
    const lista = this.patrocinadores();
    if (lista.length < 4) return lista;
    const llena: PatrocinadorPublico[] = [];
    while (llena.length < 10) llena.push(...lista);
    return llena;
  });

  /** Las piezas de un premio con su icono (`piezasDePremio`). */
  piezas(texto: string) {
    return piezasDePremio(texto);
  }
  readonly iconos = ICONOS_PREMIO;

  readonly otrosPatrocinadores = computed(() => {
    const principal = this.patrocinadorPrincipal();
    return this.patrocinadores().filter((p) => p !== principal);
  });

  // ── La inscripción ───────────────────────────────────────────────────────────
  //
  // Es lo único que esta página **escribe**, y la única cosa que el visitante puede hacer aquí
  // aparte de leer. Tres decisiones que conviene no deshacer:
  //
  // · **Sin `FormsModule`.** El modelo del formulario es un diccionario por `clave` que el
  //   backend decide, así que `ngModel` no ahorra nada —habría que atarlo a `modelo[clave]` de
  //   todas formas— y mete su parte de Angular en el chunk de una página que se abre con datos
  //   móviles en un torneo. Aquí es `[value]` + `(input)` contra señales.
  // · **La validación de verdad es del servidor.** Aquí solo se para lo evidente (el nombre y el
  //   teléfono vacíos) para no gastar una ida y vuelta; el resto —los obligatorios, los tipos, las
  //   opciones— lo dice el backend, que es el único que conoce la definición del formulario.
  // · **El acuse SUSTITUYE al formulario.** Dejar el formulario puesto detrás de un «listo»
  //   invita a mandarlo otra vez, y la segunda vez el error sería «ese número ya está inscrito».

  readonly inscripcion = computed(() => this._pagina()?.inscripcion ?? null);

  /** Los datos básicos que pide este evento; sin el bloque, lo de siempre. */
  readonly basicos = computed(() => this.inscripcion()?.basicos ?? {
    movil: 'obligatorio' as const, email: 'opcional' as const,
    etiqueta_nombre: null, ayuda_nombre: null,
  });
  readonly esEquipo = computed(() => this.evento()?.tipo_participante === 'equipo');

  /** Lo que se pregunta una vez por inscripción. */
  readonly camposInscripcion = computed<CampoFormulario[]>(
    () => (this.inscripcion()?.campos ?? []).filter((c) => !c.por_jugador),
  );

  /** Lo que se pregunta a cada jugador del roster. En individual nunca hay ninguno. */
  readonly camposJugador = computed<CampoFormulario[]>(
    () => (this.inscripcion()?.campos ?? []).filter((c) => c.por_jugador),
  );

  // ── El consentimiento ──────────────────────────────────────────────────────
  //
  // Son dos preguntas distintas y conviene no fundirlas en una casilla:
  //
  // · **La autorización de tratamiento** (Ley 1581, art. 9). Siempre.
  // · **La edad**, y solo si el evento admite menores. Preguntársela a todo el mundo sería
  //   recoger un dato que no se va a usar; no preguntarla nunca sería tratar datos de menores
  //   sin su representante legal, que es lo que el art. 7 prohíbe.
  //
  // Cuando el evento NO admite menores, la segunda se convierte en una declaración de mayoría de
  // edad: es lo único que separa «no recogemos datos de menores» de «no preguntamos».

  private readonly _autoriza = signal(false);
  private readonly _mayorDeEdad = signal(false);
  /** `null` mientras no conteste: no se asume ni que es mayor ni que es menor. */
  private readonly _esMenor = signal<boolean | null>(null);
  private readonly _acudienteNombre = signal('');
  private readonly _acudienteTelefono = signal('');

  readonly autoriza = this._autoriza.asReadonly();
  readonly mayorDeEdad = this._mayorDeEdad.asReadonly();
  readonly esMenor = this._esMenor.asReadonly();
  readonly acudienteNombre = this._acudienteNombre.asReadonly();
  readonly acudienteTelefono = this._acudienteTelefono.asReadonly();

  readonly consentimiento = computed(() => this.inscripcion()?.consentimiento ?? null);
  readonly preguntaEdad = computed(() => this.consentimiento()?.admite_menores === true);
  readonly pideAcudiente = computed(() => this.preguntaEdad() && this._esMenor() === true);

  /** El texto que se está autorizando, que cambia si quien se inscribe es menor. */
  readonly textoAutorizacion = computed(() => {
    const c = this.consentimiento();
    if (!c) return '';
    return this.pideAcudiente() ? c.texto_menor : c.texto;
  });

  marcarAutoriza(valor: boolean): void { this._autoriza.set(valor); this.olvidarError('autoriza'); }
  marcarMayor(valor: boolean): void { this._mayorDeEdad.set(valor); this.olvidarError('mayor_de_edad'); }

  declararEdad(esMenor: boolean): void {
    this._esMenor.set(esMenor);
    // Cambiar de respuesta cambia el texto que se autoriza, así que la casilla se reinicia: no
    // vale dar por aceptado un texto que la persona no llegó a ver.
    this._autoriza.set(false);
    this.olvidarError('es_menor');
  }

  escribirAcudiente(cual: 'nombre' | 'telefono', valor: string): void {
    if (cual === 'nombre') this._acudienteNombre.set(valor);
    else this._acudienteTelefono.set(valor);
    this.olvidarError(`acudiente_${cual}`);
  }

  private readonly _nombre = signal('');
  private readonly _telefono = signal('');
  private readonly _email = signal('');
  private readonly _datos = signal<Record<string, unknown>>({});
  private readonly _jugadores = signal<MiembroEnviado[]>([]);
  private readonly _enviando = signal(false);
  private readonly _acuse = signal<AcuseInscripcion | null>(null);
  private readonly _errorEnvio = signal<string | null>(null);
  private readonly _erroresCampo = signal<ErrorDeCampo[]>([]);

  readonly nombre = this._nombre.asReadonly();
  readonly telefono = this._telefono.asReadonly();
  readonly email = this._email.asReadonly();
  readonly jugadores = this._jugadores.asReadonly();
  readonly enviando = this._enviando.asReadonly();
  readonly acuse = this._acuse.asReadonly();
  readonly errorEnvio = this._errorEnvio.asReadonly();

  /**
   * El token de la invitación, si se llegó con uno (`/e/<slug>?inv=…`).
   *
   * Va en la query y no en el fragmento, al revés que el enlace del capitán, y la diferencia es
   * qué protege cada uno: el del capitán **es una sesión** —quien lo tiene, actúa por él—, y este
   * solo adelanta la apertura de un formulario que mañana estará abierto para cualquiera. No vale
   * la pena esconderlo del servidor; sí vale la pena que se pueda pegar en un grupo de WhatsApp
   * sin que el fragmento se pierda por el camino.
   */
  private readonly invitacion = this.ruta.snapshot.queryParamMap.get('inv');
  /**
   * Vista previa de otra plantilla: `/e/<slug>?plantilla=magma` pinta el torneo con esa identidad sin
   * cambiar la que eligió el organizador. Sirve para comparar plantillas sobre un torneo real.
   * Una clave que no existe se ignora.
   */
  private readonly plantillaVista = (() => {
    const clave = this.ruta.snapshot.queryParamMap.get('plantilla');
    return clave && PLANTILLAS.some((p) => p.clave === clave) ? clave : null;
  })();

  readonly vieneInvitado = computed(() => Boolean(this.invitacion));

  /**
   * ¿Se pinta el formulario?
   *
   * Con una invitación en la URL se pinta **aunque la página diga que está cerrada**: la página
   * está cacheada y no sabe de tokens, así que quien decide de verdad es el POST. Lo peor que
   * puede pasar con un token inválido es que el formulario conteste «las inscripciones no están
   * abiertas», que es lo mismo que diría sin él.
   */
  readonly formularioAbierto = computed(
    () => (this.inscripcion()?.abierta === true || this.vieneInvitado())
      && this._acuse() === null,
  );

  /**
   * El motivo del cierre, con la fecha dentro cuando la hay.
   *
   * «Abren el viernes 5 a las 8:00 a. m.» y «cerraron» no son la misma frase, y la diferencia
   * decide si alguien vuelve o se va a otro torneo.
   */
  readonly motivoCierre = computed(() => {
    const i = this.inscripcion();
    if (!i || i.abierta) return null;
    if (i.code === 'INSCRIPCION_NO_ABIERTA' && i.abre) {
      const cuando = this.enZona(i.abre, {
        weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
      });
      return `Las inscripciones abren el ${cuando}.`;
    }
    return i.motivo;
  });

  /** Qué pasa al pulsar el botón. Se dice antes, no en el acuse. */
  readonly quePasaAlEnviar = computed(() => {
    const i = this.inscripcion();
    if (!i) return '';
    if (i.requiere_aprobacion) {
      return 'El organizador revisa cada inscripción antes de darte el cupo.';
    }
    const c = this.cupos();
    if (c && c.maximo !== null && (c.libres ?? 0) <= 0) {
      return this.evento()?.permite_lista_espera
        ? 'Los cupos están agotados: entras en la lista de espera.'
        : 'Los cupos están agotados.';
    }
    return 'Por orden de llegada: si hay cupo, quedas dentro al instante.';
  });

  /** El título del formulario: «tu cupo» y «el cupo de tu equipo» no son lo mismo. */
  readonly tituloFormulario = computed(
    () => (this.esEquipo() ? 'Inscribe a tu equipo' : 'Pide tu cupo'),
  );

  valorCampo(clave: string): string {
    const valor = this._datos()[clave];
    return valor === undefined || valor === null ? '' : String(valor);
  }

  marcado(clave: string): boolean {
    return this._datos()[clave] === true;
  }

  escribir(clave: string, valor: string | boolean): void {
    this._datos.update((d) => ({ ...d, [clave]: valor }));
    this.olvidarError(clave);
  }

  escribirNombre(valor: string): void { this._nombre.set(valor); this.olvidarError('nombre'); }
  escribirTelefono(valor: string): void { this._telefono.set(valor); this.olvidarError('telefono'); }
  escribirEmail(valor: string): void {
    this._email.set(valor);
    this.olvidarError('email');
    // Otro correo, otro código: el que llegó al anterior ya no vale para este.
    if (this._codigoPara() && this._codigoPara() !== valor.trim().toLowerCase()) {
      this._codigoPara.set(null);
      this._codigo.set('');
    }
  }

  // ── El código del correo (torneos por equipos, 2026-12-14) ──────────────────────────────
  private readonly _codigo = signal('');
  private readonly _codigoPara = signal<string | null>(null);
  private readonly _pidiendoCodigo = signal(false);
  private readonly _esperaCodigo = signal(0);
  private relojCodigo: ReturnType<typeof setInterval> | null = null;
  readonly codigo = this._codigo.asReadonly();
  readonly codigoPara = this._codigoPara.asReadonly();
  readonly pidiendoCodigo = this._pidiendoCodigo.asReadonly();
  readonly esperaCodigo = this._esperaCodigo.asReadonly();
  readonly verificaEmail = computed(() => this.basicos().verifica_email === true);

  escribirCodigo(valor: string): void {
    this._codigo.set(valor.replace(/\D/g, '').slice(0, 6));
    this.olvidarError('codigo_email');
  }

  async pedirCodigo(): Promise<void> {
    const correo = this._email().trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) {
      this._erroresCampo.update((l) => [...l.filter((e) => e.clave !== 'email'),
        { clave: 'email', por_jugador: false, jugador: null, mensaje: 'Escribe bien tu correo para mandarte el código.' }]);
      return;
    }
    this._pidiendoCodigo.set(true);
    try {
      const r = await this.api.pedirCodigoCorreo(this.slug, correo);
      this._codigoPara.set(correo);
      this._codigo.set('');
      this.contarEspera(r.espera);
    } catch (err: unknown) {
      const espera = (err as { espera?: number }).espera;
      if (espera) {
        // Ya se lo mandamos hace un momento: que escriba ese.
        this._codigoPara.set(correo);
        this.contarEspera(espera);
      } else {
        this._erroresCampo.update((l) => [...l.filter((e) => e.clave !== 'email'),
          { clave: 'email', por_jugador: false, jugador: null, mensaje: (err as Error).message }]);
      }
    } finally {
      this._pidiendoCodigo.set(false);
    }
  }

  private contarEspera(segundos: number): void {
    if (this.relojCodigo) clearInterval(this.relojCodigo);
    this._esperaCodigo.set(segundos);
    this.relojCodigo = setInterval(() => {
      const quedan = this._esperaCodigo() - 1;
      this._esperaCodigo.set(Math.max(0, quedan));
      if (quedan <= 0 && this.relojCodigo) { clearInterval(this.relojCodigo); this.relojCodigo = null; }
    }, 1000);
  }

  escribirJugador(i: number, valor: string): void {
    this._jugadores.update((lista) => lista.map((m, j) => (j === i ? { ...m, nombre: valor } : m)));
  }

  escribirDatoJugador(i: number, clave: string, valor: string | boolean): void {
    this._jugadores.update((lista) => lista.map(
      (m, j) => (j === i ? { ...m, datos: { ...m.datos, [clave]: valor } } : m),
    ));
    this.olvidarError(clave);
  }

  valorJugador(i: number, clave: string): string {
    const valor = this._jugadores()[i]?.datos[clave];
    return valor === undefined || valor === null ? '' : String(valor);
  }

  /**
   * Añadir un jugador más.
   *
   * El tope lo pone el evento: titulares + suplentes. Se permite llegar al tope y no pasarlo,
   * porque pasarlo lo rechazaría el backend con un error que no hace falta provocar.
   */
  anadirJugador(): void {
    const e = this.evento();
    if (!e) return;
    const tope = (e.jugadores_titulares ?? 0) + (e.jugadores_suplentes ?? 0);
    if (tope > 0 && this._jugadores().length >= tope) return;
    const titulares = this._jugadores().filter((m) => !m.es_suplente).length;
    this._jugadores.update((lista) => [
      ...lista,
      { nombre: '', es_suplente: titulares >= (e.jugadores_titulares ?? titulares + 1), datos: {} },
    ]);
  }

  /** El primero no se quita: es el capitán, y el capitán es quien se está inscribiendo. */
  quitarJugador(i: number): void {
    if (i === 0) return;
    this._jugadores.update((lista) => lista.filter((_, j) => j !== i));
  }

  readonly puedeAnadirJugador = computed(() => {
    const e = this.evento();
    if (!e || !this.esEquipo()) return false;
    const tope = (e.jugadores_titulares ?? 0) + (e.jugadores_suplentes ?? 0);
    return tope === 0 || this._jugadores().length < tope;
  });

  /** «Titular 2» o «Suplente 1», que es como lo llama el capitán al escribirlo. */
  puestoJugador(i: number): string {
    const lista = this._jugadores();
    if (i === 0) return 'Tú, el capitán';
    const suplente = lista[i]?.es_suplente === true;
    const mismos = lista.slice(0, i + 1).filter((m) => m.es_suplente === suplente).length;
    return suplente ? `Suplente ${mismos}` : `Titular ${mismos}`;
  }

  /** El error de un campo, si el backend devolvió alguno. */
  errorDe(clave: string, jugador?: string | null): string | null {
    const encontrado = this._erroresCampo().find(
      (e) => e.clave === clave && (jugador === undefined || e.jugador === jugador),
    );
    return encontrado?.mensaje ?? null;
  }

  /**
   * Lleva la pantalla al primer campo que falló.
   *
   * Se toca el DOM a mano, que es raro en esta casa, y tiene motivo: en un formulario de doce
   * campos el que falla puede quedar fuera de la pantalla, y un «revisa lo marcado» sin decir
   * dónde deja a la persona desplazándose a ciegas en un móvil.
   */
  private irAlPrimerFallo(): void {
    if (!this.esNavegador) return;
    queueMicrotask(() => {
      const host = this.host.nativeElement as HTMLElement;
      const malo = host.querySelector('.campo__dato--mal, .campo__mal');
      malo?.closest('.campo, .jugador')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (malo instanceof HTMLElement && 'focus' in malo) malo.focus({ preventScroll: true });
    });
  }

  private olvidarError(clave: string): void {
    if (!this._erroresCampo().length) return;
    this._erroresCampo.update((lista) => lista.filter((e) => e.clave !== clave));
  }

  async enviar(): Promise<void> {
    if (this._enviando()) return;
    this._errorEnvio.set(null);
    this._erroresCampo.set([]);

    const nombre = this._nombre().trim();
    const telefono = this._telefono().trim();
    const locales: ErrorDeCampo[] = [];
    if (nombre.length < 2) {
      locales.push({
        clave: 'nombre', por_jugador: false, jugador: null,
        mensaje: this.esEquipo() ? 'El equipo necesita un nombre.' : 'Pon tu nombre de jugador.',
      });
    }
    const pide = this.basicos();
    if (pide.movil !== 'no' && (pide.movil === 'obligatorio' || telefono)
        && telefono.replace(/\D/g, '').length < 7) {
      locales.push({
        clave: 'telefono', por_jugador: false, jugador: null,
        mensaje: telefono ? 'Ese móvil no parece completo.' : 'Falta tu número de móvil.',
      });
    }
    if (pide.email === 'obligatorio' && !this._email().trim()) {
      locales.push({ clave: 'email', por_jugador: false, jugador: null, mensaje: 'Falta tu correo.' });
    } else if (this.verificaEmail() && this._codigo().length !== 6) {
      locales.push({
        clave: 'codigo_email', por_jugador: false, jugador: null,
        mensaje: this._codigoPara() ? 'Escribe el código de 6 cifras que te llegó.' : 'Pide el código y escríbelo aquí.',
      });
    }
    if (this.preguntaEdad() && this._esMenor() === null) {
      locales.push({
        clave: 'es_menor', por_jugador: false, jugador: null,
        mensaje: 'Dinos si eres mayor de edad.',
      });
    }
    if (!this._autoriza()) {
      locales.push({
        clave: 'autoriza', por_jugador: false, jugador: null,
        mensaje: this.pideAcudiente()
          ? 'Falta la autorización de tu acudiente.'
          : 'Tienes que autorizar el tratamiento de tus datos.',
      });
    }
    if (locales.length) {
      this._erroresCampo.set(locales);
      this.irAlPrimerFallo();
      return;
    }

    this._enviando.set(true);
    try {
      const acuse = await this.api.inscribirse(this.slug, {
        nombre,
        telefono: this.basicos().movil === 'no' ? null : telefono || null,
        email: this.basicos().email === 'no' ? null : this._email().trim() || null,
        codigo_email: this.verificaEmail() ? this._codigo() : null,
        datos: this._datos(),
        miembros: this.esEquipo()
          ? this._jugadores().filter((m) => m.nombre.trim().length > 0)
          : [],
        autoriza: this._autoriza(),
        invitacion: this.invitacion,
        mayor_de_edad: this.preguntaEdad() ? undefined : this._mayorDeEdad(),
        es_menor: this.preguntaEdad() ? this._esMenor() === true : undefined,
        acudiente_nombre: this.pideAcudiente() ? this._acudienteNombre().trim() : null,
        acudiente_telefono: this.pideAcudiente() ? this._acudienteTelefono().trim() : null,
      });
      this._acuse.set(acuse);
      // La página cambió: hay un inscrito más y un cupo menos. Se vuelve a pedir en vez de
      // sumar uno a mano, que mentiría en cuanto dos personas se inscriban a la vez.
      await this.recargar();
    } catch (err: unknown) {
      if (err instanceof ErrorInscripcion) {
        this._erroresCampo.set(err.errores);
        /*
         * El banner NO repite el error del campo. El backend manda el primero como mensaje
         * general —tiene sentido para un cliente que no pinta campos—, pero aquí sale ya pegado
         * a su casilla, y leerlo dos veces es ruido justo cuando alguien está corrigiendo.
         */
        this._errorEnvio.set(
          err.errores.length ? 'Revisa lo que está marcado.' : err.message,
        );
        if (err.errores.length) this.irAlPrimerFallo();
      } else {
        this._errorEnvio.set('No pudimos registrar la inscripción. Inténtalo otra vez.');
      }
    } finally {
      this._enviando.set(false);
    }
  }

  constructor() {
    const slug = this.ruta.snapshot.paramMap.get('slug') ?? '';
    void this.cargar(slug);

    if (this.esNavegador) {
      this.reloj = setInterval(() => this._ahora.set(Date.now()), 1000);
      this.refresco = setInterval(() => void this.refrescarEnVivo(), REFRESCO_EN_VIVO_MS);
      this.doc.addEventListener('visibilitychange', this.alVolver);
    }
  }

  // ── Rediseño del 2026-12-10 ───────────────────────────────────────────────

  /**
   * Las anclas de la página (`href="#inscripcion"`) se resuelven contra `<base href="/">`, así
   * que el navegador iba a `eventos.escalapp.cloud/#inscripcion` —el PANEL, que pide sesión— en
   * vez de bajar por esta misma página. Se atrapan aquí todas a la vez: un `href` nuevo con `#`
   * funciona sin acordarse de nada.
   */
  alClic(ev: MouseEvent): void {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    const ficha = this.nombreFicha(ev);
    if (ficha) {
      this.fichaAbierta.set(ficha);
      return;
    }
    const a = (ev.target as HTMLElement | null)?.closest?.('a[href^="#"]');
    if (!a) return;
    ev.preventDefault();
    const id = (a.getAttribute('href') ?? '').slice(1);
    const destino = id ? this.doc.getElementById(id) : null;
    const vista = this.doc.defaultView;
    if (destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else vista?.scrollTo({ top: 0, behavior: 'smooth' });
    vista?.history.replaceState(null, '', vista.location.pathname + vista.location.search + (id ? '#' + id : ''));
  }

  /** Dos cifras siempre: «07», como un marcador. */
  dos(n: number): string {
    return String(n).padStart(2, '0');
  }

  /** El reloj grande de la inscripción: solo mientras cuenta al cierre. */
  readonly relojCierre = computed(() => {
    const k = this.cuenta();
    return k && this.evento()?.estado === 'inscripcion_abierta' && this.evento()?.inscripcion_hasta ? k : null;
  });

  /** Las casillas del medidor de cupo: una por plaza cuando caben (hasta 64). */
  readonly casillasCupo = computed(() => {
    const c = this.cupos();
    if (!c?.maximo || c.maximo > 64) return [];
    return Array.from({ length: c.maximo }, (_, i) => i < c.confirmados);
  });

  /** Lo ocupado, en porcentaje, para el medidor continuo. */
  readonly porcentajeCupo = computed(() => {
    const c = this.cupos();
    return c?.maximo ? Math.min(100, Math.round((c.confirmados / c.maximo) * 100)) : 0;
  });

  /** Los huecos de la lista vacía de inscritos: dibujan el cupo antes de que llegue nadie. */
  readonly huecosVacios = computed(() => {
    const c = this.cupos();
    const n = c?.maximo ? Math.min(c.maximo, 16) : 8;
    return Array.from({ length: n }, (_, i) => i + 1);
  });

  /** El podio (1.º a 3.º) y, aparte, los demás puestos en una fila centrada. */
  readonly podioArriba = computed(() => this.podioPremios().filter((p) => p.puesto <= 3));
  readonly podioResto = computed(() => this.podioPremios().filter((p) => p.puesto > 3));

  /** ¿Inscritos y reglas comparten fila? Solo si hay reglas: si no, los inscritos van enteros. */
  readonly parejaReglas = computed(() => Boolean(this.evento()?.reglamento));

  /** El icono de cada dato de la vista general (trazos de 24 px). */
  iconoDato(rotulo: string): string {
    const iconos: Record<string, string> = {
      Modalidad: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4',
      Juego: 'M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.4 2l1.1-1.5h7l1.1 1.5A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5z',
      Participan: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
      Formato: 'M4 4h5v6H4zM4 14h5v6H4zM9 7h4v10H9M13 12h7',
      Cupo: 'M20 7h-9M14 17H5M17 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM7 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
      Empieza: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
      Termina: 'M8 2v4M16 2v4M3 10h18M9 16l2 2 4-4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
      'Dónde': 'M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
      Inscripciones: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
      'Check-in': 'M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
      Resultados: 'M3 3v18h18M7 15l4-4 3 3 5-6',
    };
    return iconos[rotulo] ?? 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v4M12 16h.01';
  }

  // ── El pie: compartir ──────────────────────────────────────────────────

  /** El enlace público del evento, el que se comparte. Sale del entorno: funciona en el servidor. */
  readonly enlacePublico = computed(() => {
    const e = this.evento();
    return e ? environment.portalUrl + '/' + e.slug : '';
  });

  readonly enlaceWhatsApp = computed(() => {
    const e = this.evento();
    return e ? 'https://wa.me/?text=' + encodeURIComponent(e.nombre + ' — ' + this.enlacePublico()) : '';
  });

  private readonly _copiado = signal(false);
  readonly copiado = this._copiado.asReadonly();

  async copiarEnlace(): Promise<void> {
    try {
      await this.doc.defaultView?.navigator.clipboard.writeText(this.enlacePublico());
      this._copiado.set(true);
      setTimeout(() => this._copiado.set(false), 2200);
    } catch {
      /* Sin permiso de portapapeles: el enlace sigue a la vista en el botón de WhatsApp. */
    }
  }

  readonly anio = new Date().getFullYear();

  ngOnDestroy(): void {
    if (this.relojCodigo) clearInterval(this.relojCodigo);
    if (this.reloj) clearInterval(this.reloj);
    if (this.refresco) clearInterval(this.refresco);
    this.doc.removeEventListener('visibilitychange', this.alVolver);
    this.doc.body.removeAttribute('data-ev-claro');
  }

  private async cargar(slug: string): Promise<void> {
    this.slug = slug;
    try {
      const pagina = await this.api.porSlug(slug);
      this._pagina.set(pagina);
      this.cargarCampeones(pagina);
      this.aplicarPlantilla(pagina);
      this.prepararRoster(pagina);
    } catch {
      this._error.set('No encontramos ese evento.');
    }
  }

  /**
   * El torneo en vivo se actualiza solo: el cuadro, los marcadores y la serie EN VIVO del héroe.
   *
   * Solo mientras el evento está `en_curso` y la pestaña se ve: antes y después no cambia nada
   * que valga una petición, y una pestaña olvidada no debe gastar. Es una consulta normal y no un
   * SSE porque la respuesta pública ya está cacheada en el servidor Y se invalida en cada escritura
   * del staff (`publicoService.invalidarEvento`): lo que llega es lo último, sin conexión abierta
   * por visitante. Sin «cargando»: lo de pantalla se sustituye cuando llega lo nuevo.
   */
  private async refrescarEnVivo(): Promise<void> {
    if (this.evento()?.estado !== 'en_curso' || this.doc.visibilityState !== 'visible') return;
    await this.recargar();
  }

  /** Lo que ya se sabe del evento, sin tocar lo que la persona haya escrito. */
  private async recargar(): Promise<void> {
    try {
      const pagina = await this.api.porSlug(this.slug, { fresco: true });
      this._pagina.set(pagina);
      this.cargarCampeones(pagina);
    } catch {
      // Si falla, lo que hay en pantalla sigue siendo cierto: el acuse ya está dado. Borrarlo
      // por un fallo de red sería la peor respuesta posible a una inscripción que SÍ se guardó.
    }
  }

  /**
   * Las filas del roster que el formulario pinta de entrada: tantas como titulares pida el
   * evento, con la primera marcada como el capitán.
   *
   * Nacen vacías y visibles en vez de con un botón «añadir jugador»: un equipo de cinco tiene
   * que ver cinco huecos para saber que hacen falta cinco nombres. Lo que sí se puede es mandar
   * el equipo a medias —completar el roster dos días después es lo normal— y el acuse lo dice.
   */
  private prepararRoster(pagina: PaginaEvento): void {
    if (pagina.evento.tipo_participante !== 'equipo') return;
    const cuantos = Math.max(1, Math.min(pagina.evento.jugadores_titulares ?? 1, 12));
    this._jugadores.set(
      Array.from({ length: cuantos }, () => ({ nombre: '', es_suplente: false, datos: {} })),
    );
  }

  /**
   * Pinta los tokens de la plantilla en el `:host`.
   *
   * Y marca el `<body>` cuando la plantilla es clara, solo para que el fondo de la página no dé un
   * destello oscuro antes de que el componente monte. El `<body>` no recibe ningún token.
   */
  private aplicarPlantilla(pagina: PaginaEvento): void {
    const e = pagina.evento;
    const clave = this.plantillaVista ?? e.plantilla;
    const tokens = tokensDe(clave, e.color_primario, e.color_acento);
    const host = this.host.nativeElement as HTMLElement;
    // Las plantillas no traen todas los mismos tokens: sin limpiar, al pasar de un evento en
    // «Nocturna» a otro en «EscalApp» se quedarían pegados la derrota rosa o el duotono lima.
    for (const nombre of Array.from(host.style)) {
      if (nombre.startsWith('--ev-')) host.style.removeProperty(nombre);
    }
    for (const [nombre, valor] of Object.entries(tokens)) {
      host.style.setProperty(nombre, valor);
    }
    // Si el campo es claro, la hoja apaga los resplandores: un halo sobre blanco no es luz, es
    // suciedad. Es una marca de PRESENTACIÓN y por eso va en el host, no en un signal.
    const oscura = plantillaDe(clave).oscura;
    host.setAttribute('data-campo', oscura ? 'oscuro' : 'claro');
    if (!oscura) {
      this.doc.body.setAttribute('data-ev-claro', '1');
    }
  }
}

/** El título y el icono de una regla, deducidos de su texto. Si no encaja, «Regla». */
function tipoRegla(texto: string): { titulo: string; icono: string } {
  const t = texto.toLowerCase();
  if (/\bgana\b|victoria/.test(t))
    return { titulo: 'Cómo se gana', icono: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4' };
  if (/toleranc|puntual|no llegue/.test(t))
    return { titulo: 'Puntualidad', icono: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2' };
  if (/suizo|playoff|mejor de|ronda|eliminaci/.test(t))
    return { titulo: 'Formato', icono: 'M4 4h5v6H4zM4 14h5v6H4zM9 7h4v10H9M13 12h7' };
  if (/staff|report|resultado|árbitr/.test(t))
    return { titulo: 'Resultados', icono: 'M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9' };
  if (/contra|mapa|borrador|partida|carril|sala/.test(t))
    return { titulo: 'La partida', icono: 'M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.4 2l1.1-1.5h7l1.1 1.5A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5z' };
  return { titulo: 'Regla', icono: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' };
}
