/**
 * Los rangos de cada juego (LoL 2026-12-13, Valorant 2026-12-14). Misma lista que `rangosLol.js`
 * del backend: se guarda el TEXTO («Diamante I», «Inmortal 2»), que es lo que lee el organizador
 * en el CSV.
 *
 * Los dos juegos comparten nombres (Hierro, Oro…) pero no las divisiones: LoL las escribe en
 * romanos de IV a I y Valorant en cifras de 1 a 3. Por eso un texto guardado dice solo de qué
 * juego es, sin guardar el juego aparte.
 *
 * Los emblemas se copiaron a `public/img/rangos/` (los de Valorant, de valorant-api.com, en
 * `val/<tier>.png`) para no depender de un servidor ajeno en mitad de un torneo.
 */

export type JuegoRango = 'LOL' | 'VALORANT';

export interface Nivel {
  nombre: string;
  icono: string;
  conDivision: boolean;
  /** Valorant: el número de tier de la división 1 (los emblemas cambian por división). */
  tier?: number;
}

export const NIVELES: Nivel[] = [
  { nombre: 'Hierro', icono: 'iron', conDivision: true },
  { nombre: 'Bronce', icono: 'bronze', conDivision: true },
  { nombre: 'Plata', icono: 'silver', conDivision: true },
  { nombre: 'Oro', icono: 'gold', conDivision: true },
  { nombre: 'Platino', icono: 'platinum', conDivision: true },
  { nombre: 'Esmeralda', icono: 'emerald', conDivision: true },
  { nombre: 'Diamante', icono: 'diamond', conDivision: true },
  { nombre: 'Maestro', icono: 'master', conDivision: false },
  { nombre: 'Gran Maestro', icono: 'grandmaster', conDivision: false },
  { nombre: 'Retador', icono: 'challenger', conDivision: false },
];

export const NIVELES_VALORANT: Nivel[] = [
  'Hierro', 'Bronce', 'Plata', 'Oro', 'Platino', 'Diamante', 'Ascendente', 'Inmortal',
].map((nombre, i) => ({ nombre, icono: `val/${3 + i * 3}`, conDivision: true, tier: 3 + i * 3 }))
  .concat([{ nombre: 'Radiante', icono: 'val/27', conDivision: false, tier: 27 }]);

export const SIN_CLASIFICAR: Nivel = { nombre: 'Sin clasificar', icono: 'unranked', conDivision: false };
const SIN_CLASIFICAR_VAL: Nivel = { nombre: 'Sin clasificar', icono: 'val/0', conDivision: false };

export const DIVISIONES = ['IV', 'III', 'II', 'I'];
export const DIVISIONES_VALORANT = ['1', '2', '3'];

export function nivelesDe(juego: string | null | undefined): Nivel[] {
  return juego === 'VALORANT' ? NIVELES_VALORANT : NIVELES;
}
export function divisionesDe(juego: string | null | undefined): string[] {
  return juego === 'VALORANT' ? DIVISIONES_VALORANT : DIVISIONES;
}
export function sinClasificarDe(juego: string | null | undefined): Nivel {
  return juego === 'VALORANT' ? SIN_CLASIFICAR_VAL : SIN_CLASIFICAR;
}

export function urlEmblema(icono: string): string {
  return icono.startsWith('val/') ? `/img/rangos/${icono}.png` : `/img/rangos/${icono}.svg`;
}

function leerDe(
  t: string, niveles: Nivel[], divisiones: string[],
): { nivel: Nivel; division: string | null } | null {
  // Los de varias palabras primero: «gran maestro» no puede leerse como «maestro».
  const ordenados = [...niveles].sort((a, b) => b.nombre.length - a.nombre.length);
  for (const nivel of ordenados) {
    const n = nivel.nombre.toLowerCase();
    if (!t.startsWith(n)) continue;
    const resto = t.slice(n.length).trim().toUpperCase();
    if (!nivel.conDivision) return resto ? null : { nivel, division: null };
    if (!divisiones.includes(resto)) return null;
    // En Valorant el emblema es el de esa división exacta.
    const conIcono = nivel.tier ? { ...nivel, icono: `val/${nivel.tier + divisiones.indexOf(resto)}` } : nivel;
    return { nivel: conIcono, division: resto };
  }
  return null;
}

/** «Diamante I» o «Inmortal 2» → su nivel y su división. null si no es un rango conocido. */
export function leerRango(
  valor: unknown, juego?: string | null,
): { nivel: Nivel; division: string | null } | null {
  const t = String(valor ?? '').trim().toLowerCase();
  if (!t) return null;
  if (t === SIN_CLASIFICAR.nombre.toLowerCase()) return { nivel: sinClasificarDe(juego), division: null };
  return leerDe(t, NIVELES, DIVISIONES) ?? leerDe(t, NIVELES_VALORANT, DIVISIONES_VALORANT);
}
