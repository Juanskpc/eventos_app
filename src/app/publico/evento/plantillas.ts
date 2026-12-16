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
 * «Nocturna» es la de arranque y la de Juan David: fondo casi negro, acento lima-amarillo y los
 * verdes y rosas con los que todo el mundo lee victorias y derrotas. Es una plantilla de **tokens
 * oscuros**, no el modo oscuro resucitado: no toca `data-theme` ni ningún servicio de tema.
 *
 * Los diez primeros son sus valores originales (los de antes de `4e13138`), y gana/pierde/plata/
 * bronce son los del respaldo que tenía `evento.scss` entonces. El resto lo pidió después la piel
 * Magma y aquí se rellena en la familia del amarillo, para que no se cuele un color Magma:
 *
 * · `--ev-acento-texto`: el amarillo ya se lee como letra chica sobre negro (≈18:1), va tal cual.
 * · `--ev-placa`: la placa desplazada detrás del campeón, un oliva oscuro sacado del acento.
 * · `--ev-rescoldo`: el metal del campeón, el acento aclarado.
 * · `--ev-frio`: la victoria (la G de la forma, el check-in), el verde de siempre.
 * · `--ev-derrota`: la P de la forma, el rosa de siempre (en Magma cae en la placa ladrillo).
 * · `--ev-duotono`: las fotos de ambiente en duotono negro → lima, no negro → rescoldo.
 */
const NOCTURNA: Plantilla = {
  clave: 'nocturna',
  nombre: 'Nocturna',
  descripcion: 'Negro y amarillo, de alto contraste. Para torneos y eventos de noche.',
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
    '--ev-gana': '#34D399',
    '--ev-pierde': '#FB7185',
    '--ev-plata': '#C9CED6',
    '--ev-bronce': '#D08A4E',
    '--ev-acento-texto': 'var(--ev-acento)',
    '--ev-placa': 'color-mix(in srgb, var(--ev-acento) 38%, #000000)',
    '--ev-rescoldo': 'color-mix(in srgb, var(--ev-acento) 55%, #FFFFFF)',
    '--ev-frio': '#34D399',
    '--ev-sobre-frio': '#000000',
    '--ev-derrota': '#FB7185',
    '--ev-sobre-derrota': '#000000',
    '--ev-duotono': 'url(#ev-duotono-lima)',
  },
};

/**
 * «EscalApp» lleva la identidad **Magma** de EscalApp (2026-12-10): campo noche, tarjetas
 * basalto y el magma solo donde hay intención (el botón, lo que se juega ahora, el ganador).
 * Hasta el 2026-12-11 estos valores vivían en `nocturna`; se separaron para que el organizador
 * elija entre la amarilla y esta.
 *
 * `--ev-acento-texto` es el acento cuando tiene que leerse como TEXTO pequeño: el magma puro solo
 * llega a 4,5:1 sobre noche a partir de 24 px, así que en letra chica sube hacia el rescoldo. Se
 * deriva con `color-mix` del acento, para que siga al color que elija el organizador.
 */
const MAGMA: Plantilla = {
  clave: 'magma',
  nombre: 'EscalApp',
  descripcion: 'Noche y magma, con la identidad de EscalApp. Para torneos y eventos de noche.',
  oscura: true,
  tokens: {
    '--ev-fondo': '#0F1113',
    '--ev-fondo-2': '#1E2124',
    '--ev-tinta': '#ECEDED',
    '--ev-tinta-2': '#A2A8AD',
    '--ev-acento': '#E8401F',
    '--ev-sobre-acento': '#0F1113',
    '--ev-acento-texto': 'color-mix(in srgb, var(--ev-acento) 40%, #FFFFFF)',
    '--ev-papel': '#1E2124',
    '--ev-sobre-papel': '#ECEDED',
    '--ev-papel-2': '#5B6167',
    '--ev-acento-2': '#A2A8AD',
    '--ev-placa': '#8F2410',
    '--ev-gana': '#8CC2B2',
    '--ev-pierde': '#A2A8AD',
    '--ev-plata': '#C9CED3',
    '--ev-bronce': '#D29B6E',
  },
};

/**
 * «Arena» es la misma composición con el campo claro (ceniza), para un congreso, una feria, un
 * torneo de día. Se cambia la paleta, no la página. En claro el acento de texto baja al
 * magma-600 (#B02D12): el magma puro no se lee como letra sobre ceniza.
 */
const ARENA: Plantilla = {
  clave: 'arena',
  nombre: 'Arena',
  descripcion: 'Clara, con la identidad de EscalApp. Para eventos académicos, ferias y torneos de día.',
  oscura: false,
  tokens: {
    '--ev-fondo': '#ECEDED',
    '--ev-fondo-2': '#FFFFFF',
    '--ev-tinta': '#0F1113',
    '--ev-tinta-2': '#4A5056',
    '--ev-acento': '#E8401F',
    '--ev-sobre-acento': '#0F1113',
    '--ev-acento-texto': 'color-mix(in srgb, var(--ev-acento) 66%, #000000)',
    '--ev-papel': '#1E2124',
    '--ev-sobre-papel': '#ECEDED',
    '--ev-papel-2': '#A2A8AD',
    '--ev-acento-2': '#5B6167',
    '--ev-placa': '#8F2410',
    '--ev-gana': '#3B6A5D',
    '--ev-pierde': '#5B6167',
    '--ev-plata': '#5B6167',
    '--ev-bronce': '#8A5A2E',
  },
};

export const PLANTILLAS: readonly Plantilla[] = [NOCTURNA, MAGMA, ARENA];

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

/**
 * Pinta la identidad de un torneo en el `:host` de una pantalla que no es su página: el espacio
 * del capitán y las salas de sorteo, draft y veto (2026-12-15). Antes esas pantallas llevaban
 * Magma fijo y el torneo se veía de dos colores según por dónde se entrara.
 *
 * `soloOscura`: las salas se diseñaron para proyectarse en oscuro; con una plantilla clara
 * («Arena») se quedan con el campo de «Nocturna» y toman solo el acento del torneo.
 *
 * Se recuerda por slug en `sessionStorage` para que la siguiente pantalla del mismo torneo
 * arranque ya con sus colores, sin un destello de la plantilla por defecto.
 */
export function pintarIdentidad(
  host: HTMLElement,
  slug: string,
  ev?: { plantilla?: string | null; color_primario?: string | null; color_acento?: string | null } | null,
  soloOscura = false,
): void {
  let id = ev ?? null;
  const clave = `eventos_identidad_${slug}`;
  try {
    if (id) sessionStorage.setItem(clave, JSON.stringify(id));
    else id = JSON.parse(sessionStorage.getItem(clave) || 'null');
  } catch {
    /* Sin sessionStorage (modo privado estricto): se pinta lo que haya. */
  }
  const clara = !plantillaDe(id?.plantilla).oscura;
  const tokens = soloOscura && clara
    ? tokensDe('nocturna', null, id?.color_acento)
    : tokensDe(id?.plantilla, id?.color_primario, id?.color_acento);
  for (const [nombre, valor] of Object.entries(tokens)) host.style.setProperty(nombre, valor);
  host.setAttribute('data-campo', soloOscura || !clara ? 'oscuro' : 'claro');
}
