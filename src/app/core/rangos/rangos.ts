/**
 * Los rangos de League of Legends (2026-12-13). Misma lista que `rangosLol.js` del backend: se
 * guarda el TEXTO («Diamante I»), que es lo que lee el organizador en el CSV.
 *
 * Los emblemas son los mini-crests del cliente del juego, copiados a `public/img/rangos/` para no
 * depender de un servidor ajeno en mitad de un torneo.
 */

export interface Nivel {
  nombre: string;
  icono: string;
  conDivision: boolean;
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

export const SIN_CLASIFICAR: Nivel = { nombre: 'Sin clasificar', icono: 'unranked', conDivision: false };

export const DIVISIONES = ['IV', 'III', 'II', 'I'];

export function urlEmblema(icono: string): string {
  return `/img/rangos/${icono}.svg`;
}

/** «Diamante I» → su nivel y su división. null si no es un rango conocido. */
export function leerRango(valor: unknown): { nivel: Nivel; division: string | null } | null {
  const t = String(valor ?? '').trim().toLowerCase();
  if (!t) return null;
  if (t === SIN_CLASIFICAR.nombre.toLowerCase()) return { nivel: SIN_CLASIFICAR, division: null };
  // Los de varias palabras primero: «gran maestro» no puede leerse como «maestro».
  const ordenados = [...NIVELES].sort((a, b) => b.nombre.length - a.nombre.length);
  for (const nivel of ordenados) {
    const n = nivel.nombre.toLowerCase();
    if (!t.startsWith(n)) continue;
    const resto = t.slice(n.length).trim().toUpperCase();
    if (!nivel.conDivision) return resto ? null : { nivel, division: null };
    return DIVISIONES.includes(resto) ? { nivel, division: resto } : null;
  }
  return null;
}
