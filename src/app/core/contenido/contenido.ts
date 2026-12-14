/**
 * El campo «Texto con imágenes» del formulario de inscripción (2026-12-14).
 *
 * Lo que se guarda es TEXTO con dos marcas, nunca HTML (lo valida también el backend,
 * `camposFormulario.contenido`):
 *
 *   **negrilla**
 *   ![](/uploads/eventos/inscripciones/<id_evento>/<36 hex>.png)   ← una imagen, sola en su línea
 *
 * Este archivo traduce en los dos sentidos: de la caja editable a ese texto (`aTexto`) y de ese
 * texto a piezas que una plantilla pinta sin `innerHTML` (`aBloques`).
 */
import { environment } from '../../../environments/environment';

export type Trozo = { texto: string; negrilla: boolean };
export type Bloque = { tipo: 'texto'; trozos: Trozo[] } | { tipo: 'imagen'; url: string; src: string };

const RE_IMAGEN = /^!\[\]\((\/uploads\/eventos\/inscripciones\/\d+\/[a-f0-9]{36}\.(?:png|jpg|webp))\)$/;
const ORIGEN_API = new URL(environment.apiUrl).origin;

/** La URL absoluta de una imagen guardada como ruta (`/uploads/...`). */
export function srcDe(url: string): string {
  return url.startsWith('/') ? ORIGEN_API + url : url;
}

/** ¿Este valor guardado es un «Texto con imágenes»? (para el panel, que lista los datos sin su tipo). */
export function esContenido(valor: unknown): boolean {
  return typeof valor === 'string' && (valor.includes('\n') || /\*\*.+\*\*/.test(valor) || valor.includes('![]('));
}

/** De texto guardado a bloques para pintar: una línea = un párrafo o una imagen. */
export function aBloques(texto: string): Bloque[] {
  const bloques: Bloque[] = [];
  for (const linea of String(texto ?? '').split('\n')) {
    const img = RE_IMAGEN.exec(linea.trim());
    if (img) {
      bloques.push({ tipo: 'imagen', url: img[1], src: srcDe(img[1]) });
      continue;
    }
    const trozos: Trozo[] = [];
    linea.split(/(\*\*[^*]+\*\*)/).forEach((p) => {
      if (!p) return;
      const negrilla = p.length > 4 && p.startsWith('**') && p.endsWith('**');
      trozos.push({ texto: negrilla ? p.slice(2, -2) : p, negrilla });
    });
    bloques.push({ tipo: 'texto', trozos });
  }
  return bloques;
}

/** De la caja editable al texto que se guarda. */
export function aTexto(raiz: HTMLElement): string {
  const lineas: string[] = [''];
  const nueva = () => { if (lineas[lineas.length - 1] !== '') lineas.push(''); };
  const escribir = (t: string, negrilla: boolean) => {
    const partes = t.replace(/ /g, ' ').split('\n');
    partes.forEach((p, i) => {
      if (i > 0) lineas.push('');
      if (!p) return;
      lineas[lineas.length - 1] += negrilla && p.trim() ? `**${p.replace(/\*/g, '')}**` : p;
    });
  };
  const recorrer = (nodo: Node, negrilla: boolean) => {
    if (nodo.nodeType === Node.TEXT_NODE) {
      escribir(nodo.textContent ?? '', negrilla);
      return;
    }
    if (!(nodo instanceof HTMLElement)) return;
    const tag = nodo.tagName;
    if (tag === 'BR') { lineas.push(''); return; }
    if (tag === 'IMG') {
      const url = nodo.dataset['url'];
      if (url) { nueva(); lineas[lineas.length - 1] = `![](${url})`; lineas.push(''); }
      return;
    }
    if (nodo.dataset['subiendo']) return;
    const bloque = tag === 'DIV' || tag === 'P';
    const enNegrilla = negrilla || tag === 'B' || tag === 'STRONG'
      || Number(nodo.style.fontWeight) >= 600 || nodo.style.fontWeight === 'bold';
    if (bloque) nueva();
    nodo.childNodes.forEach((h) => recorrer(h, enNegrilla));
    if (bloque) nueva();
  };
  raiz.childNodes.forEach((h) => recorrer(h, false));
  return lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
