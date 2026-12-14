import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { aBloques } from './contenido';

/** Un «Texto con imágenes» ya guardado, para leer (panel). Sin innerHTML: bloques y trozos. */
@Component({
  selector: 'ev-vista-contenido',
  template: `
    @for (b of bloques(); track $index) {
      @if (b.tipo === 'imagen') {
        <a [href]="b.src" target="_blank" rel="noopener"><img [src]="b.src" alt="Imagen adjunta" loading="lazy"></a>
      } @else {
        <p>@for (t of b.trozos; track $index) {@if (t.negrilla) {<b>{{ t.texto }}</b>} @else {<span>{{ t.texto }}</span>}}</p>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: 6px; font-size: 14px; line-height: 1.45; word-break: break-word; }
    p { margin: 0; min-height: 1em; }
    img { display: block; max-width: min(100%, 420px); max-height: 320px; border-radius: 6px; border: 1px solid rgba(0,0,0,.12); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VistaContenido {
  readonly texto = input<string>('');
  readonly bloques = computed(() => aBloques(this.texto()));
}
