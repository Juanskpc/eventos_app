/**
 * Normalizar lo que sale de un formulario antes de mandarlo al API.
 *
 * ## Por qué esto existe y no es un `trim()` suelto en cada pantalla
 *
 * **`<input type="number">` con `ngModel` entrega un NÚMERO, no texto**, aunque el modelo del
 * componente lo declare como `string`: TypeScript no está en el navegador para impedirlo. Un
 * `valor.trim()` escrito confiando en el tipo revienta con «trim is not a function» la primera vez
 * que alguien toca el campo — y revienta *antes* de la petición, así que el usuario ve «no pudimos
 * guardar» sin que nada haya salido del equipo. Pasó en la ficha del evento con el cupo máximo.
 *
 * Las dos funciones aceptan lo que venga y deciden por el valor, no por el tipo declarado.
 */

/** Texto limpio, o `null` si no quedó nada. `null` **vacía** el campo en el backend. */
export function textoONull(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const limpio = String(valor).trim();
  return limpio.length ? limpio : null;
}

/** Entero, o `null`. Un campo vacío es `null`, no cero: son cosas distintas. */
export function numeroONull(valor: unknown): number | null {
  if (valor === null || valor === undefined) return null;
  const limpio = String(valor).trim();
  if (!limpio.length) return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}
