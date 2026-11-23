import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

/**
 * La pantalla de una vista que existe en el menú y todavía no está construida.
 *
 * Es deliberada y no un atajo: las seis vistas ya están sembradas en la matriz de permisos —
 * tenían que estarlo **antes** de desplegar el frontend, porque en la sesión «ausente» es
 * «denegado»— así que el menú las pinta desde ahora. Enseñar una pantalla en blanco haría pensar
 * que algo se rompió; esta dice qué irá aquí y qué falta para que llegue.
 */
@Component({
  selector: 'ev-panel-pendiente',
  template: `
    <section>
      <h1>{{ titulo() }}</h1>
      <p class="que">{{ descripcion() }}</p>
      <p class="estado">Todavía no está construida. El menú ya la muestra porque sus permisos
        están sembrados: en la sesión, una vista ausente se lee como denegada, así que se siembran
        antes que la pantalla.</p>
    </section>
  `,
  styles: `
    :host { display: block; max-width: 70ch; }
    section { display: grid; gap: 12px; }
    h1 {
      margin: 0; font-size: 1.5rem; font-weight: 700; letter-spacing: -0.02em;
      color: var(--color-text-primary);
    }
    .que { margin: 0; font-size: 1rem; line-height: 1.6; color: var(--color-text-secondary); }
    .estado {
      margin: 0; padding: 14px 16px;
      background: var(--color-surface);
      border: 1px dashed var(--color-border-strong);
      border-radius: var(--radius-lg);
      font-size: var(--font-size-sm); line-height: 1.6; color: var(--color-text-muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelPendiente {
  private readonly ruta = inject(ActivatedRoute);

  readonly titulo = computed(() => this.ruta.snapshot.data['titulo'] as string ?? 'En construcción');
  readonly descripcion = computed(() => this.ruta.snapshot.data['descripcion'] as string ?? '');
}
