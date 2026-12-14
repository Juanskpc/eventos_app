import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

import { EventoPublicoService } from '../services/evento-publico.service';
import { aBloques, aTexto, srcDe } from './contenido';

const MAX_IMAGENES = 6;
const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * La caja del campo «Texto con imágenes» (2026-12-14): se escribe, se pone negrilla (botón o
 * Ctrl+B) y se meten capturas pegándolas (Ctrl+V), arrastrándolas o con «Adjuntar imagen».
 *
 * Cada imagen se sube en el acto (`/e/:slug/inscripcion/imagen`) y en la caja queda la nuestra.
 * El texto pegado entra SIN formato: un correo o una web traerían su HTML entero. Lo que sale
 * hacia el formulario es el texto con marcas de `contenido.ts`, nunca el HTML de la caja.
 */
@Component({
  selector: 'ev-caja-contenido',
  template: `
    <div class="barra">
      <button type="button" class="barra__b" title="Negrilla (Ctrl+B)" aria-label="Negrilla"
              (mousedown)="$event.preventDefault()" (click)="negrilla()"><b>B</b></button>
      <button type="button" class="barra__adjuntar" (click)="archivo.click()"
              [disabled]="subiendo() > 0">Adjuntar imagen</button>
      <span class="barra__nota">o pega una captura con Ctrl+V</span>
      <input #archivo type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
             (change)="elegidos($event)">
    </div>
    <div #caja class="caja" contenteditable="true" role="textbox" aria-multiline="true"
         [attr.aria-label]="etiqueta()" [attr.data-vacio]="vacio() ? placeholder() : null"
         (input)="emitir()" (paste)="pegar($event)" (drop)="soltar($event)" (dragover)="$event.preventDefault()"></div>
    @if (aviso()) { <p class="aviso">{{ aviso() }}</p> }
  `,
  styles: `
    :host { display: grid; gap: 8px; }
    .barra { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .barra button {
      min-height: 40px; padding: 0 14px; font: inherit; font-weight: 700; cursor: pointer;
      background: transparent; color: var(--ev-acento-texto, currentColor);
      border: 2px solid var(--ev-acento, currentColor); border-radius: var(--ev-radio, 8px);
      transition: background-color 160ms linear, color 160ms linear;
    }
    .barra__b { width: 40px; padding: 0 !important; font-size: 17px; }
    .barra button:disabled { opacity: .5; cursor: progress; }
    @media (hover: hover) and (pointer: fine) {
      .barra button:hover:not(:disabled) { background: var(--ev-acento, currentColor); color: var(--ev-sobre-acento, #000); }
    }
    .barra__nota { font-size: 13px; color: var(--ev-tinta-2, inherit); opacity: .85; }
    .caja {
      min-height: 180px; max-height: 520px; overflow-y: auto; padding: 14px;
      background: color-mix(in srgb, var(--ev-fondo, #111) 82%, #000); color: var(--ev-tinta, inherit);
      border: 1.5px dashed var(--ev-linea-fuerte, #555); border-radius: var(--ev-radio, 8px);
      line-height: 1.5; white-space: pre-wrap; word-break: break-word; outline: none;
    }
    .caja:focus { border-style: solid; border-color: var(--ev-acento, currentColor); }
    .caja[data-vacio]:empty::before { content: attr(data-vacio); color: var(--ev-tinta-2, #888); pointer-events: none; }
    .caja ::ng-deep img { display: block; max-width: 100%; max-height: 360px; margin: 8px 0; border-radius: 6px; }
    .caja ::ng-deep [data-subiendo] { display: block; margin: 8px 0; font-size: 13px; color: var(--ev-tinta-2, #888); }
    .aviso { font-size: 13px; color: var(--ev-error, #ff6b5e); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CajaContenido implements AfterViewInit {
  private readonly api = inject(EventoPublicoService);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly valor = input<string>('');
  readonly slug = input.required<string>();
  readonly etiqueta = input<string>('');
  readonly placeholder = input<string>('Escribe aquí y pega tus capturas…');
  readonly cambio = output<string>();

  readonly caja = viewChild.required<ElementRef<HTMLDivElement>>('caja');

  readonly vacio = signal(true);
  readonly subiendo = signal(0);
  readonly aviso = signal<string | null>(null);

  ngAfterViewInit(): void {
    if (!this.esNavegador) return;
    // Lo que ya estaba escrito (volver atrás en el formulario), construido nodo a nodo: sin innerHTML.
    const caja = this.caja().nativeElement;
    for (const b of aBloques(this.valor() || '')) {
      if (b.tipo === 'imagen') {
        caja.appendChild(this.imagen(b.url));
      } else {
        const linea = document.createElement('div');
        for (const t of b.trozos) {
          const n = t.negrilla ? document.createElement('b') : document.createElement('span');
          n.textContent = t.texto;
          linea.appendChild(n);
        }
        if (!b.trozos.length) linea.appendChild(document.createElement('br'));
        caja.appendChild(linea);
      }
    }
    if (!(this.valor() || '').trim()) caja.replaceChildren();
    this.vacio.set(!caja.textContent?.trim() && !caja.querySelector('img'));
  }

  negrilla(): void {
    this.caja().nativeElement.focus();
    document.execCommand('bold');
    this.emitir();
  }

  emitir(): void {
    const caja = this.caja().nativeElement;
    this.vacio.set(!caja.textContent?.trim() && !caja.querySelector('img'));
    this.cambio.emit(aTexto(caja));
  }

  pegar(ev: ClipboardEvent): void {
    const archivos = Array.from(ev.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
    ev.preventDefault();
    if (archivos.length) {
      this.subir(archivos);
      return;
    }
    // Solo el texto, sin el formato de donde venga.
    const texto = ev.clipboardData?.getData('text/plain') ?? '';
    if (texto) document.execCommand('insertText', false, texto);
  }

  soltar(ev: DragEvent): void {
    const archivos = Array.from(ev.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (!archivos.length) return;
    ev.preventDefault();
    this.subir(archivos);
  }

  elegidos(ev: Event): void {
    const entrada = ev.target as HTMLInputElement;
    this.subir(Array.from(entrada.files ?? []));
    entrada.value = '';
  }

  private subir(archivos: File[]): void {
    this.aviso.set(null);
    const caja = this.caja().nativeElement;
    const libres = MAX_IMAGENES - caja.querySelectorAll('img, [data-subiendo]').length;
    if (libres <= 0) {
      this.aviso.set(`Se pueden poner hasta ${MAX_IMAGENES} imágenes.`);
      return;
    }
    for (const f of archivos.slice(0, libres)) {
      if (!TIPOS.includes(f.type)) { this.aviso.set('Solo imágenes JPG, PNG o WebP.'); continue; }
      if (f.size > MAX_BYTES) { this.aviso.set(`«${f.name}» pesa más de 5 MB.`); continue; }
      const marca = document.createElement('span');
      marca.dataset['subiendo'] = '1';
      marca.contentEditable = 'false';
      marca.textContent = 'Subiendo imagen…';
      this.insertar(marca);
      this.subiendo.update((n) => n + 1);
      this.api.subirImagenInscripcion(this.slug(), f)
        .then((url) => marca.replaceWith(this.imagen(url)))
        .catch((err: unknown) => {
          marca.remove();
          this.aviso.set(err instanceof Error ? err.message : 'No pudimos subir la imagen.');
        })
        .finally(() => { this.subiendo.update((n) => n - 1); this.emitir(); });
    }
    if (archivos.length > libres) this.aviso.set(`Se pueden poner hasta ${MAX_IMAGENES} imágenes.`);
  }

  private imagen(url: string): HTMLImageElement {
    const img = document.createElement('img');
    img.src = srcDe(url);
    img.dataset['url'] = url;
    img.alt = 'Imagen adjunta';
    img.contentEditable = 'false';
    return img;
  }

  /** Donde está el cursor si está dentro de la caja; si no, al final. */
  private insertar(nodo: Node): void {
    const caja = this.caja().nativeElement;
    const sel = window.getSelection();
    if (sel && sel.rangeCount && caja.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const r = sel.getRangeAt(0);
      r.deleteContents();
      r.insertNode(nodo);
      r.setStartAfter(nodo);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    } else {
      caja.appendChild(nodo);
    }
    this.vacio.set(false);
  }
}
