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
 * «Nocturna» es la de arranque, y desde 2026-12-10 lleva la identidad **Magma** de EscalApp:
 * campo noche, tarjetas basalto y el magma solo donde hay intención (el botón, lo que se juega
 * ahora, el ganador). Es una plantilla de **tokens oscuros**, no el modo oscuro resucitado: no
 * toca `data-theme` ni ningún servicio de tema.
 *
 * `--ev-acento-texto` es el acento cuando tiene que leerse como TEXTO pequeño: el magma puro solo
 * llega a 4,5:1 sobre noche a partir de 24 px, así que en letra chica sube hacia el rescoldo. Se
 * deriva con `color-mix` del acento, para que siga al color que elija el organizador.
 */
const NOCTURNA: Plantilla = {
  clave: 'nocturna',
  nombre: 'Nocturna',
  descripcion: 'Noche y magma, la identidad de EscalApp. Para torneos y eventos de noche.',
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
  descripcion: 'Ceniza y magma. Para eventos académicos, ferias y torneos de día.',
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
