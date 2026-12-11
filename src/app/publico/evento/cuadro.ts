/**
 * Lo que el portal deduce del cuadro para PINTARLO, sin tocar el backend.
 *
 * Módulo puro (sin Angular, sin DOM), como `cicloVida` o `rondas.js` en el backend: recibe la fase
 * que ya manda `/e/:slug.json` y devuelve lo que la plantilla necesita. Todo se puede probar sin
 * levantar nada (`cuadro.spec.ts`).
 *
 * Nace del rediseño «arena» del 2026-12-10, inspirado en el cuadro de soloqchallenge.gg: cada
 * serie lleva una LETRA (A, B, C…), los huecos dicen «Gan. C» en vez de «Ganador de Cuartos de
 * final 3», y al pasar por una serie se ilumina a dónde va el ganador. Las tres cosas salen de la
 * forma de la llave, que es fija: la serie `o` de la ronda `r` alimenta la `ceil(o / 2)` de la
 * ronda `r + 1`, y el tercer puesto recibe a los dos perdedores de semifinales. Es la misma regla
 * del motor (`motor/eliminacionSimple.js`); aquí solo se lee.
 */

import type { FasePublica, PartidoPublico } from '../../core/services/evento-publico.service';

/** Identidad estable de una serie dentro de su fase. La llave del tercer puesto comparte ronda. */
export function claveSerie(p: Pick<PartidoPublico, 'ronda' | 'orden_en_ronda' | 'llave'>): string {
  return `${p.ronda}-${p.orden_en_ronda}-${p.llave || ''}`;
}

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A, B… Z, AA, AB… Un cuadro de 64 tiene 63 series. */
function letra(i: number): string {
  return i < ABC.length ? ABC[i] : ABC[Math.floor(i / ABC.length) - 1] + ABC[i % ABC.length];
}

/**
 * La letra de cada serie, en el orden en que se juegan: por ronda y, dentro de la ronda, de
 * arriba abajo. El tercer puesto va después de la final (es lo último que se dibuja).
 *
 * **Un bye no lleva letra**: no es un partido, es un pase, y una letra suelta en la columna
 * haría creer que falta una serie.
 */
export function letrasDeFase(fase: FasePublica): Map<string, string> {
  const series = fase.rondas
    .flatMap((r) => r.partidos)
    .filter((p) => p.estado !== 'bye')
    .sort(
      (a, b) =>
        a.ronda - b.ronda
        || Number(a.llave === 'tercero') - Number(b.llave === 'tercero')
        || a.orden_en_ronda - b.orden_en_ronda,
    );
  return new Map(series.map((p, i) => [claveSerie(p), letra(i)]));
}

/** La última ronda de la llave principal: la de la final. */
function rondaFinal(fase: FasePublica): number {
  return Math.max(0, ...fase.rondas.filter((r) => r.llave !== 'tercero').map((r) => r.ronda));
}

/**
 * A dónde va quien gana esta serie y, si es semifinal con tercer puesto, quien pierde.
 *
 * Solo para la llave: en un suizo nadie «va» a ningún sitio, se empareja ronda a ronda.
 */
export function destinoDe(
  fase: FasePublica,
  p: PartidoPublico,
): { gana: string | null; pierde: string | null } {
  if (fase.formato !== 'eliminacion_simple' || p.llave === 'tercero') {
    return { gana: null, pierde: null };
  }
  const final = rondaFinal(fase);
  if (p.ronda >= final) return { gana: null, pierde: null };

  const gana = claveSerie({ ronda: p.ronda + 1, orden_en_ronda: Math.ceil(p.orden_en_ronda / 2), llave: null });
  const tercero = fase.rondas.find((r) => r.llave === 'tercero')?.partidos[0];
  const pierde = tercero && p.ronda === final - 1 ? claveSerie(tercero) : null;
  return { gana, pierde };
}

/**
 * El hueco de una serie que todavía no tiene nombre, dicho corto: `{ que: 'Gan.', letra: 'C' }`.
 *
 * El backend manda «Ganador de Cuartos de final 3», que en una tarjeta de 200 px se corta a la
 * mitad. Con la letra de la serie de origen cabe entero, y la letra está en esa misma tarjeta.
 */
export function huecoDe(
  fase: FasePublica,
  p: PartidoPublico,
  lado: 'a' | 'b',
  letras: Map<string, string>,
): { que: string; letra: string } | null {
  if (fase.formato !== 'eliminacion_simple' || p.ronda <= 1) return null;
  const indice = lado === 'a' ? 0 : 1;

  if (p.llave === 'tercero') {
    const semi = claveSerie({ ronda: rondaFinal(fase) - 1, orden_en_ronda: indice + 1, llave: null });
    const l = letras.get(semi);
    return l ? { que: 'Perd.', letra: l } : null;
  }
  const origen = claveSerie({ ronda: p.ronda - 1, orden_en_ronda: p.orden_en_ronda * 2 - 1 + indice, llave: null });
  const l = letras.get(origen);
  return l ? { que: 'Gan.', letra: l } : null;
}

// ── La racha ─────────────────────────────────────────────────────────────────────

/** `v` victoria · `d` derrota · `e` empate · `b` pase sin rival. */
export type Resultado = 'v' | 'd' | 'e' | 'b';

/**
 * Los últimos resultados de un participante en la fase, del más viejo al más nuevo.
 *
 * Se cuenta por NOMBRE porque la respuesta pública no lleva ni un id (doc 13): el nombre es
 * único dentro del evento, así que basta.
 */
export function rachaDe(fase: FasePublica, nombre: string, cuantos = 5): Resultado[] {
  const fuera: Resultado[] = [];
  const partidos = fase.rondas
    .flatMap((r) => r.partidos)
    .filter((p) => p.cerrado && (p.nombre_a === nombre || p.nombre_b === nombre))
    .sort((a, b) => a.ronda - b.ronda);
  for (const p of partidos) {
    if (p.estado === 'bye') { fuera.push('b'); continue; }
    const lado = p.nombre_a === nombre ? 'a' : 'b';
    if (!p.ganador) fuera.push('e');
    else fuera.push(p.ganador === lado ? 'v' : 'd');
  }
  return fuera.slice(-cuantos);
}

/** Los nombres que están jugando ahora mismo, en cualquier fase. Para la marca «EN VIVO». */
export function enJuego(fases: FasePublica[]): Set<string> {
  const vivos = new Set<string>();
  for (const f of fases) {
    for (const r of f.rondas) {
      for (const p of r.partidos) {
        if (p.estado !== 'en_juego') continue;
        if (p.nombre_a) vivos.add(p.nombre_a);
        if (p.nombre_b) vivos.add(p.nombre_b);
      }
    }
  }
  return vivos;
}

// ── La agenda ────────────────────────────────────────────────────────────────────

export interface SerieAgenda {
  partido: PartidoPublico;
  fase: string;
  ronda: string;
}

/**
 * Próximos y resultados, como la columna «Partidos» de la referencia.
 *
 * · **Próximos**: lo que se está jugando primero, después lo programado por hora y al final lo
 *   que ya tiene rivales pero no hora. Un partido con un hueco no es «próximo»: todavía no se sabe
 *   quién lo juega.
 * · **Resultados**: lo cerrado, lo más reciente arriba. La respuesta pública no trae la hora de
 *   cierre, así que «reciente» es «fase y ronda más altas».
 */
export function agendaDe(fases: FasePublica[], tope = 6): { proximos: SerieAgenda[]; resultados: SerieAgenda[] } {
  const todas: (SerieAgenda & { orden: number })[] = [];
  for (const f of fases) {
    for (const r of f.rondas) {
      for (const p of r.partidos) {
        if (p.estado === 'bye') continue;
        todas.push({ partido: p, fase: f.nombre, ronda: r.nombre, orden: f.orden * 1000 + p.ronda });
      }
    }
  }

  const peso = (p: PartidoPublico) => (p.estado === 'en_juego' ? 0 : p.programado_en ? 1 : 2);
  const proximos = todas
    .filter((s) => !s.partido.cerrado && s.partido.nombre_a && s.partido.nombre_b)
    .sort(
      (a, b) =>
        peso(a.partido) - peso(b.partido)
        || String(a.partido.programado_en ?? '').localeCompare(String(b.partido.programado_en ?? ''))
        || a.orden - b.orden
        || a.partido.orden_en_ronda - b.partido.orden_en_ronda,
    );
  const resultados = todas
    .filter((s) => s.partido.cerrado)
    .sort((a, b) => b.orden - a.orden || a.partido.orden_en_ronda - b.partido.orden_en_ronda);

  const quita = ({ orden: _o, ...s }: SerieAgenda & { orden: number }): SerieAgenda => s;
  return { proximos: proximos.slice(0, tope).map(quita), resultados: resultados.slice(0, tope).map(quita) };
}

// ── Los premios ──────────────────────────────────────────────────────────────────

export interface PremioPuesto {
  puesto: number;
  /** «Campeón», «Subcampeón», «Tercer puesto», «4.º puesto». */
  titulo: string;
  premio: string;
}

/** «1», «1.º», «1°», «1er», «1ro»… seguido o no de «puesto»/«lugar». */
const NUMERO = (n: number) => `${n}(\\.?[º°]|\\.|er|ro|do|to)?( puesto| lugar)?`;

const PALABRAS: [RegExp, number][] = [
  [new RegExp(`^(campe[oó]na?|primer[oa]?( puesto| lugar)?|${NUMERO(1)})$`, 'i'), 1],
  [new RegExp(`^(subcampe[oó]na?|segundo( puesto| lugar)?|${NUMERO(2)})$`, 'i'), 2],
  [new RegExp(`^(tercer[oa]?( puesto| lugar)?|${NUMERO(3)})$`, 'i'), 3],
  [new RegExp(`^(cuarto( puesto| lugar)?|${NUMERO(4)})$`, 'i'), 4],
];

function tituloDe(puesto: number): string {
  return ['', 'Campeón', 'Subcampeón', 'Tercer puesto', 'Cuarto puesto'][puesto] ?? `${puesto}.º puesto`;
}

/**
 * Los premios del texto libre del organizador, por puesto.
 *
 * `premios` es un campo de texto y así se queda: no hace falta una tabla para que la página pinte
 * un podio. Si el organizador escribe una línea por puesto («Campeón: $500.000», «2.º puesto:
 * audífonos»), salen tarjetas; lo que no empieza por un puesto va aparte como «Además». Si no hay
 * ninguna línea con puesto, devuelve `puestos` vacío y la página pinta el texto como siempre.
 */
export function premiosDe(texto: string | null | undefined): { puestos: PremioPuesto[]; ademas: string[] } {
  const puestos: PremioPuesto[] = [];
  const ademas: string[] = [];
  for (const cruda of (texto ?? '').split(/\r?\n/)) {
    const linea = cruda.trim().replace(/^[-•·*]\s*/, '');
    if (!linea) continue;
    const m = /^([^:–—-]{2,24}?)\s*[:–—-]\s*(.+)$/.exec(linea);
    const puesto = m ? PALABRAS.find(([re]) => re.test(m[1].trim()))?.[1] : undefined;
    if (m && puesto && !puestos.some((p) => p.puesto === puesto)) {
      puestos.push({ puesto, titulo: tituloDe(puesto), premio: m[2].trim() });
    } else {
      ademas.push(linea);
    }
  }
  puestos.sort((a, b) => a.puesto - b.puesto);
  return { puestos, ademas: puestos.length ? ademas : [] };
}

// ── Los premios estructurados (el editor del panel, 2026-12-10) ─────────────────

/** Cómo se nombran los puestos: «Campeón, Subcampeón…» o «1.er puesto, 2.º puesto…». */
export type EstiloPremios = 'campeon' | 'puesto';

/** Una fila del editor: un puesto, o un premio especial (`puesto` null) con su título. */
export interface PremioItem {
  puesto: number | null;
  titulo: string | null;
  premio: string;
}

/** El nombre de un puesto en el estilo elegido. */
export function nombrePuesto(puesto: number, estilo: EstiloPremios = 'campeon'): string {
  if (estilo === 'puesto') {
    const sufijo = puesto === 1 || puesto === 3 ? 'er' : 'º';
    return `${puesto}.${sufijo} puesto`;
  }
  return ['Campeón', 'Subcampeón', 'Tercer lugar', 'Cuarto lugar'][puesto - 1] ?? `${puesto}.º lugar`;
}

/** La lista del editor en la forma que pinta el podio: puestos y, aparte, los especiales. */
export function premiosDeLista(
  lista: PremioItem[] | null | undefined, estilo: EstiloPremios = 'campeon',
): { puestos: PremioPuesto[]; ademas: string[] } {
  const puestos: PremioPuesto[] = [];
  const ademas: string[] = [];
  for (const p of lista ?? []) {
    const premio = (p.premio ?? '').trim();
    if (!premio) continue;
    if (p.puesto) puestos.push({ puesto: p.puesto, titulo: nombrePuesto(p.puesto, estilo), premio });
    else if (p.titulo?.trim()) ademas.push(`${p.titulo.trim()}: ${premio}`);
  }
  puestos.sort((a, b) => a.puesto - b.puesto);
  return { puestos, ademas };
}

/**
 * La lista convertida al texto de siempre. Se guarda también en `premios`: la vista previa del
 * enlace y cualquier pantalla que lea texto siguen funcionando sin saber del editor.
 */
export function textoDePremios(lista: PremioItem[], estilo: EstiloPremios = 'campeon'): string {
  const { puestos, ademas } = premiosDeLista(lista, estilo);
  return [...puestos.map((p) => `${p.titulo}: ${p.premio}`), ...ademas].join('\n');
}

/** El texto libre de antes, convertido en filas del editor: así nadie pierde lo que escribió. */
export function listaDesdeTexto(texto: string | null | undefined): PremioItem[] {
  const { puestos, ademas } = premiosDe(texto);
  const filas: PremioItem[] = puestos.map((p) => ({ puesto: p.puesto, titulo: null, premio: p.premio }));
  const sueltas = puestos.length ? ademas : (texto ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const l of sueltas) {
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(l);
    filas.push(m ? { puesto: null, titulo: m[1].trim(), premio: m[2].trim() } : { puesto: null, titulo: 'Además', premio: l });
  }
  return filas;
}

// ── Las piezas de un premio ──────────────────────────────────────────────────────

/** Qué icono lleva cada pieza de un premio. Lo que no se reconoce es un regalo. */
export type TipoPremio = 'dinero' | 'juego' | 'periferico' | 'ropa' | 'trofeo' | 'regalo';

const TIPOS_PREMIO: [RegExp, TipoPremio][] = [
  [/\$|\b(cop|usd|pesos?|d[oó]lares?|efectivo|dinero|bono)\b|\d{1,3}(\.\d{3})+/i, 'dinero'],
  [/\b(skins?|rp|v-?bucks|gemas|diamantes|pase|battle ?pass|juegos?|steam|gift ?card|tarjeta de regalo|cr[eé]ditos?)\b/i, 'juego'],
  [/\b(mouse|rat[oó]n|teclados?|aud[ií]fonos|headset|diadema|mousepad|pad|monitor|control|joystick|silla|perif[eé]ricos?)\b/i, 'periferico'],
  [/\b(camisetas?|jersey|buzos?|gorras?|hoodie|sudadera|ropa|kit)\b/i, 'ropa'],
  [/\b(trofeos?|medallas?|copa|placa|diploma)\b/i, 'trofeo'],
];

/**
 * Parte un premio en sus piezas y le pone a cada una su icono: «$600.000 y una skin a elección»
 * son dos piezas, dinero y juego. Se corta por « y », «+» y «, »; la coma pegada a un número no
 * corta (`$1,500`). La pieza conserva el texto tal cual lo escribió el organizador.
 */
export function piezasDePremio(texto: string | null | undefined): { tipo: TipoPremio; texto: string }[] {
  return (texto ?? '')
    .split(/\s+y\s+|\s*\+\s*|,\s+/i)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({ tipo: TIPOS_PREMIO.find(([re]) => re.test(t))?.[1] ?? 'regalo', texto: t }));
}

// ── El avatar ────────────────────────────────────────────────────────────────────

/**
 * Las iniciales y un tono para el cuadrito de cada participante.
 *
 * No hay fotos de los jugadores (ni deben pedirse: es un dato personal más), y una fila sin nada
 * a la izquierda del nombre se lee como una lista de texto, no como un cuadro de eSports. El tono
 * sale del nombre, así que el mismo jugador tiene el mismo color en la tabla, el cuadro y la
 * agenda. Es un ángulo de matiz, no un color: la hoja lo mezcla con los tokens de la plantilla.
 */
export function avatarDe(nombre: string | null | undefined): { iniciales: string; tono: number } {
  const limpio = (nombre ?? '').replace(/#.*$/, '').trim();
  const palabras = limpio.split(/[\s_.-]+/).filter(Boolean);
  const iniciales = (
    palabras.length > 1 ? palabras[0][0] + palabras[1][0] : limpio.slice(0, 2)
  ).toUpperCase() || '?';
  let h = 0;
  for (const c of limpio) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { iniciales, tono: h % 360 };
}
