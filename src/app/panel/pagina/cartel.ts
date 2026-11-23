import { tokensDe } from '../../publico/evento/plantillas';

/**
 * El cartel del evento: una imagen para compartir, dibujada en el navegador.
 *
 * ## Por qué en el navegador y no en el servidor
 *
 * Generar una imagen en el backend pide un renderizador —Puppeteer, `node-canvas`, ImageMagick—
 * en un VPS de 1 vCPU y 1 GB que ya lleva PostgreSQL, Node y Caddy. Un Chrome headless arrancando
 * para hacer un PNG es, él solo, más memoria que todo lo demás junto.
 *
 * Aquí no hace falta: el `<canvas>` del navegador del organizador dibuja lo mismo, el archivo no
 * viaja por la red y el servidor no se entera. El coste es que el cartel se hace donde está el
 * organizador, que es justo donde está decidiendo compartirlo.
 *
 * ## Por qué tres formatos y no uno
 *
 * Un cartel que se comparte vive en tres sitios con tres recortes distintos, y el que sirve para
 * los tres no sirve para ninguno:
 *
 *   · **Historia** 1080×1920 — Instagram y WhatsApp. Es por donde se comparte de verdad.
 *   · **Publicación** 1080×1350 — el feed, y lo que se imprime en una hoja.
 *   · **Enlace** 1200×630 — la tarjeta que pinta WhatsApp al pegar la URL.
 *
 * Es el mismo dibujo con otra caja: la composición se calcula sobre proporciones, no sobre
 * píxeles, así que añadir un cuarto formato es una línea.
 *
 * ## Lo que el cartel dice, y en qué orden
 *
 * Lo que alguien necesita para decidir en dos segundos si le interesa: **qué es, cuándo, dónde y
 * cómo entrar**. En ese orden y con ese peso. El nombre ocupa el tercio de arriba porque es lo
 * único que se lee en una miniatura; la URL va abajo, grande y sola, porque es lo que hay que
 * poder teclear desde la foto que alguien le reenvió a otro.
 */

export interface FormatoCartel {
  clave: 'historia' | 'publicacion' | 'enlace';
  nombre: string;
  para: string;
  ancho: number;
  alto: number;
}

export const FORMATOS: readonly FormatoCartel[] = [
  { clave: 'historia', nombre: 'Historia', para: 'WhatsApp e Instagram', ancho: 1080, alto: 1920 },
  { clave: 'publicacion', nombre: 'Publicación', para: 'Feed y para imprimir', ancho: 1080, alto: 1350 },
  { clave: 'enlace', nombre: 'Tarjeta del enlace', para: 'Al pegar la URL', ancho: 1200, alto: 630 },
];

export interface DatosCartel {
  nombre: string;
  juego: string | null;
  cuando: string | null;
  donde: string | null;
  /** «Quedan 7 de 16 cupos», «16 equipos», lo que el organizador quiera destacar. */
  cupos: string | null;
  premios: string | null;
  organizador: string;
  /** Sin `https://`: en un cartel la mitad del ancho no se gasta en un protocolo. */
  url: string;
  plantilla: string | null;
  colorPrimario: string | null;
  colorAcento: string | null;
}

/** La tipografía de la marca. Si no cargó, el navegador cae en su palo seco y el cartel sale igual. */
const FUENTE = 'General Sans, Inter, system-ui, sans-serif';

/**
 * Dibuja el cartel en un canvas ya dimensionado.
 *
 * Se le pasa el canvas en vez de crearlo para que la misma función sirva a la vista previa de la
 * pantalla y a la descarga: un solo dibujo, no dos que se parecen.
 */
export function dibujarCartel(
  canvas: HTMLCanvasElement,
  formato: FormatoCartel,
  datos: DatosCartel,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { ancho: W, alto: H } = formato;
  canvas.width = W;
  canvas.height = H;

  const tokens = tokensDe(datos.plantilla, datos.colorPrimario, datos.colorAcento);
  const fondo = tokens['--ev-fondo'] ?? '#0B0B0B';
  const tinta = tokens['--ev-tinta'] ?? '#FFFFFF';
  const acento = tokens['--ev-acento'] ?? '#E9FF1F';
  const sobreAcento = tokens['--ev-sobre-acento'] ?? '#000000';
  // `--ev-tinta-2` viene en rgba() y sobre un canvas eso se dibuja bien, pero depende del fondo;
  // para el cartel se usa la tinta con alfa, que es predecible.
  const tinta2 = conAlfa(tinta, 0.66);

  const apaisado = W > H;
  const margen = Math.round(W * (apaisado ? 0.06 : 0.08));
  const util = W - margen * 2;

  ctx.fillStyle = fondo;
  ctx.fillRect(0, 0, W, H);

  /*
   * Una banda de acento a sangre arriba. Es lo que hace que la miniatura se reconozca antes de
   * leer nada, y lo que ata el cartel a la página: el mismo campo de color plano, radio 0.
   */
  const banda = Math.round(H * (apaisado ? 0.055 : 0.035));
  ctx.fillStyle = acento;
  ctx.fillRect(0, 0, W, banda);

  /*
   * ── La composición: DOS BLOQUES ANCLADOS, no un texto que cae ────────────
   *
   * El nombre se pega al alto y los datos se pegan al pie, y el aire queda en medio. Dejar que
   * todo fluyera desde arriba producía, en una historia de 9:16, un cartel con el texto apretado
   * en el tercio superior y media imagen de negro muerto debajo. Dos anclas convierten ese vacío
   * en el espacio del cartel; una sola lo convierte en un hueco.
   */

  const altoPie = Math.round(H * (apaisado ? 0.24 : 0.17));
  const yPie = H - altoPie;

  // ── Arriba: lo que se lee en una miniatura ────────────────────────────────
  let y = banda + Math.round(H * (apaisado ? 0.10 : 0.07));

  const eyebrow = [datos.juego, datos.organizador].filter(Boolean).join(' · ').toUpperCase();
  if (eyebrow) {
    ctx.fillStyle = acento;
    ctx.font = `700 ${Math.round(W * 0.028)}px ${FUENTE}`;
    ctx.textBaseline = 'top';
    ctx.letterSpacing = '0.08em';
    ctx.fillText(recortar(ctx, eyebrow, util), margen, y);
    ctx.letterSpacing = '0em';
    y += Math.round(W * 0.028 * 2.2);
  }

  /*
   * El nombre ocupa lo que le quepa. En una historia hay sitio para 160 px y hay que usarlo: es
   * lo único que se lee cuando la imagen pasa en un chat a tamaño de sello.
   */
  const maxLineas = apaisado ? 2 : 3;
  const { lineas, tamano } = ajustarTitulo(
    ctx, datos.nombre, util, maxLineas,
    Math.round(W * (apaisado ? 0.095 : 0.165)),
    Math.round(W * 0.045),
  );
  ctx.fillStyle = tinta;
  ctx.font = `700 ${tamano}px ${FUENTE}`;
  ctx.letterSpacing = '-0.035em';
  const alturaLinea = Math.round(tamano * 0.92);
  for (const linea of lineas) {
    ctx.fillText(linea, margen, y);
    y += alturaLinea;
  }
  ctx.letterSpacing = '0em';

  // ── Abajo, pegado al pie: cuándo, dónde y el premio ───────────────────────
  //
  // Se dibuja desde el pie hacia arriba (textBaseline bottom) para que la última línea
  // quede siempre a la misma distancia del campo de acento, tenga dos líneas o cuatro.
  const lineasPie: { texto: string; tamano: number; color: string; peso: string }[] = [];
  const tamanoDato = Math.round(W * (apaisado ? 0.032 : 0.042));
  for (const texto of [datos.cuando, datos.donde]) {
    if (texto) lineasPie.push({ texto, tamano: tamanoDato, color: tinta, peso: '600' });
  }
  if (datos.premios) {
    lineasPie.push({
      texto: datos.premios, tamano: Math.round(tamanoDato * 0.8), color: tinta2, peso: '500',
    });
  }

  ctx.textBaseline = 'bottom';
  let yDato = yPie - Math.round(H * 0.045);
  for (let i = lineasPie.length - 1; i >= 0; i -= 1) {
    const l = lineasPie[i];
    ctx.fillStyle = l.color;
    ctx.font = `${l.peso} ${l.tamano}px ${FUENTE}`;
    ctx.fillText(recortar(ctx, l.texto, util), margen, yDato);
    yDato -= Math.round(l.tamano * 1.45);
  }
  ctx.textBaseline = 'top';

  /*
   * ── El pie: el cupo y la dirección ────────────────────────────────────────
   *
   * Un campo de acento a sangre. Lo que no puede faltar nunca es la URL: es lo único accionable
   * de una imagen que alguien reenvía, y tiene que poder teclearse desde la foto.
   */
  ctx.fillStyle = acento;
  ctx.fillRect(0, yPie, W, altoPie);

  let yTexto = yPie + Math.round(altoPie * 0.26);
  if (datos.cupos) {
    ctx.fillStyle = conAlfa(sobreAcento, 0.72);
    ctx.font = `700 ${Math.round(W * 0.028)}px ${FUENTE}`;
    ctx.letterSpacing = '0.05em';
    ctx.fillText(recortar(ctx, datos.cupos.toUpperCase(), util), margen, yTexto);
    ctx.letterSpacing = '0em';
    yTexto += Math.round(W * 0.028 * 1.8);
  }

  ctx.fillStyle = sobreAcento;
  const tamanoUrl = ajustarUna(ctx, datos.url, util, Math.round(W * 0.052), Math.round(W * 0.026), '700');
  ctx.font = `700 ${tamanoUrl}px ${FUENTE}`;
  ctx.letterSpacing = '-0.02em';
  ctx.fillText(datos.url, margen, yTexto);
  ctx.letterSpacing = '0em';
}

/** El canvas como PNG, listo para descargar. */
export function aPng(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png');
}

/** El nombre del archivo. Lo va a ver el organizador en su carpeta de descargas. */
export function nombreArchivo(slug: string, formato: FormatoCartel): string {
  return `${slug}-${formato.clave}.png`;
}

// ── Internas: medir texto es la mitad del trabajo ────────────────────────────

/**
 * El mayor tamaño con el que el título cabe en `maxLineas`, y cómo queda partido.
 *
 * Se baja de dos en dos píxeles hasta que entra. Es fuerza bruta y es lo correcto: medir texto
 * exige el contexto del canvas y no hay fórmula; lo que hay son veinte iteraciones de `measureText`
 * que tardan menos de un milisegundo.
 */
function ajustarTitulo(
  ctx: CanvasRenderingContext2D,
  texto: string,
  ancho: number,
  maxLineas: number,
  tamanoMax: number,
  tamanoMin: number,
): { lineas: string[]; tamano: number } {
  const limpio = String(texto || '').trim() || 'Evento';
  for (let tamano = tamanoMax; tamano >= tamanoMin; tamano -= 2) {
    ctx.font = `700 ${tamano}px ${FUENTE}`;
    const lineas = partir(ctx, limpio, ancho);
    if (lineas.length <= maxLineas) return { lineas, tamano };
  }
  ctx.font = `700 ${tamanoMin}px ${FUENTE}`;
  return { lineas: partir(ctx, limpio, ancho).slice(0, maxLineas), tamano: tamanoMin };
}

/** Lo mismo para una sola línea que no se puede partir (la URL). */
function ajustarUna(
  ctx: CanvasRenderingContext2D,
  texto: string,
  ancho: number,
  tamanoMax: number,
  tamanoMin: number,
  peso: string,
): number {
  for (let tamano = tamanoMax; tamano >= tamanoMin; tamano -= 2) {
    ctx.font = `${peso} ${tamano}px ${FUENTE}`;
    if (ctx.measureText(texto).width <= ancho) return tamano;
  }
  return tamanoMin;
}

/** Parte en líneas por palabras. Una palabra más ancha que la caja se queda sola y se recorta. */
function partir(ctx: CanvasRenderingContext2D, texto: string, ancho: number): string[] {
  const palabras = texto.split(/\s+/);
  const lineas: string[] = [];
  let actual = '';
  for (const palabra of palabras) {
    const prueba = actual ? `${actual} ${palabra}` : palabra;
    if (ctx.measureText(prueba).width <= ancho || !actual) actual = prueba;
    else { lineas.push(actual); actual = palabra; }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** Recorta con puntos suspensivos lo que no quepa en una línea. */
function recortar(ctx: CanvasRenderingContext2D, texto: string, ancho: number): string {
  if (ctx.measureText(texto).width <= ancho) return texto;
  let corto = texto;
  while (corto.length > 1 && ctx.measureText(`${corto}…`).width > ancho) {
    corto = corto.slice(0, -1);
  }
  return `${corto}…`;
}

/**
 * Un color con alfa, aceptando `#rgb`, `#rrggbb` y `rgb()`.
 *
 * El canvas no entiende `color-mix()` ni las variables CSS, así que los tokens de la plantilla
 * hay que resolverlos a mano. Lo que llega siempre es uno de esos tres.
 */
function conAlfa(color: string, alfa: number): string {
  const c = String(color || '').trim();
  if (c.startsWith('#')) {
    const hex = c.length === 4
      ? c.slice(1).split('').map((x) => x + x).join('')
      : c.slice(1);
    const n = Number.parseInt(hex.slice(0, 6), 16);
    if (Number.isNaN(n)) return c;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) {
    const [r, g, b] = m[1].split(',').map((x) => Number.parseFloat(x));
    return `rgba(${r}, ${g}, ${b}, ${alfa})`;
  }
  return c;
}
