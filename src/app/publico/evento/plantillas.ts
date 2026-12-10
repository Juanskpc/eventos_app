/**
 * Registro ÚNICO de plantillas del portal público.
 *
 * Mismo patrón que `carta-diseno.ts` en la carta virtual del restaurante, y por el mismo motivo:
 * si la lista vive en dos sitios, el día que se añada una plantilla alguien se olvidará de uno.
 * El evento guarda solo la **clave** (`evento.plantilla`); todo lo demás está aquí.
 *
 * Los colores NO se escriben en el componente: se aplican como tokens `--ev-*` sobre el `:host`,
 * nunca sobre `:root`, porque esta misma página se pinta dentro de la vista previa del panel.
 */

export interface Plantilla {
  clave: string;
  nombre: string;
  /** Qué clase de evento pide esta identidad. Solo para el selector del panel. */
  descripcion: string;
  /** `true` cuando el campo de la página es oscuro: lo lee el `<body>` para no dar un flash. */
  oscura: boolean;
  tokens: Record<string, string>;
}

/**
 * «Nocturna» es la de arranque: fondo casi negro, acento lima y los verdes y rosas con los que
 * todo el mundo lee victorias y derrotas. Es una plantilla de **tokens oscuros**, no el modo
 * oscuro resucitado: no toca `data-theme` ni ningún servicio de tema.
 */
const NOCTURNA: Plantilla = {
  clave: 'nocturna',
  nombre: 'Nocturna',
  descripcion: 'Oscura y de alto contraste. Para torneos y eventos de noche.',
  oscura: true,
  tokens: {
    '--ev-fondo': '#0B0B0B',
    '--ev-fondo-2': '#141414',
    '--ev-tinta': '#FFFFFF',
    '--ev-tinta-2': 'rgba(255, 255, 255, 0.74)',
    '--ev-acento': '#E9FF1F',
    '--ev-sobre-acento': '#000000',
    '--ev-papel': '#E7E7E7',
    '--ev-sobre-papel': '#000000',
    '--ev-papel-2': '#4a4a4a',
    '--ev-acento-2': '#A06DFF',
  },
};

/**
 * «Arena» es la misma composición con el campo claro: un congreso, una feria, un torneo de día.
 * Se cambia la paleta, no la página — que es justo lo que un sistema de plantillas tiene que
 * permitir y lo que un editor visual libre acaba impidiendo.
 */
const ARENA: Plantilla = {
  clave: 'arena',
  nombre: 'Arena',
  descripcion: 'Clara y sobria. Para eventos académicos, ferias y torneos de día.',
  oscura: false,
  tokens: {
    '--ev-fondo': '#EDEDEA',
    '--ev-fondo-2': '#E2E2DE',
    '--ev-tinta': '#111111',
    '--ev-tinta-2': 'rgba(17, 17, 17, 0.70)',
    '--ev-acento': '#1D4ED8',
    '--ev-sobre-acento': '#FFFFFF',
    '--ev-papel': '#111111',
    '--ev-sobre-papel': '#FFFFFF',
    '--ev-papel-2': '#9a9a9a',
    '--ev-acento-2': '#7C3AED',
    '--ev-gana': '#059669',
    '--ev-pierde': '#E11D48',
    '--ev-plata': '#6B7280',
    '--ev-bronce': '#B45309',
  },
};

export const PLANTILLAS: readonly Plantilla[] = [NOCTURNA, ARENA];

/** La plantilla de una clave. Una clave desconocida cae en «Nocturna» en vez de romper la página. */
export function plantillaDe(clave: string | null | undefined): Plantilla {
  return PLANTILLAS.find((p) => p.clave === clave) ?? NOCTURNA;
}

/**
 * Los tokens de la plantilla, con los dos colores que el organizador puede pisar desde el panel.
 *
 * Solo esos dos: dejar tocar los nueve convierte el selector en un editor de temas, y un editor de
 * temas en manos de cualquiera produce páginas ilegibles. Lo que se ofrece es elegir plantilla y
 * teñirla, no rehacerla.
 */
export function tokensDe(
  clave: string | null | undefined,
  primario?: string | null,
  acento?: string | null,
): Record<string, string> {
  const base = { ...plantillaDe(clave).tokens };
  if (primario) base['--ev-fondo'] = primario;
  if (acento) base['--ev-acento'] = acento;
  return base;
}
