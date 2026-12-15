import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/** Lo mínimo de un patrocinador que necesita la marca de la sala. */
export interface PatrocinadorSala {
  nombre: string;
  logo_url: string | null;
  enlace_url: string | null;
  nivel: string | null;
}

/**
 * La huella de EscalApp en las salas de draft y de sorteo (2026-12-13).
 *
 * Esas salas se proyectan en streams y se recortan en capturas para redes: la marca tiene que
 * sobrevivir al recorte. Por eso no es solo un logo arriba, sino tres piezas que se reparten:
 *
 * · `logo`  — la cabecera: el logotipo y «Eventos».
 * · `agua`  — la marca de agua: el isotipo grande y tenue detrás de lo que se mira, más la firma
 *             pequeña `escalapp.cloud` que se pega en la esquina de las tarjetas de campeón.
 * · `pie`   — una línea: copyright, quién lo hizo y la dirección.
 *
 * · `presenta` — «Presentado por» y el patrocinador principal, junto al logo (2026-12-15). Es
 *             el sitio que más se ve en el directo: lo que se vende al patrocinador principal.
 *             Principal = el de nivel «principal»/«oficial», o el primero por orden, la MISMA
 *             regla que la página del evento.
 *
 * Usa los logotipos de la identidad Magma ya publicados en `public/img`.
 */
@Component({
  selector: 'ev-marca-sala',
  template: `
    @switch (parte()) {
      @case ('logo') {
        <a class="logo" href="https://escalapp.cloud" target="_blank" rel="noopener" aria-label="EscalApp">
          <img src="/img/logo-horizontal-magma-oscuro.svg" width="924" height="256" alt="EscalApp">
          <span class="logo__app">Eventos</span>
        </a>
      }
      @case ('presenta') {
        @if (principal(); as pp) {
          <a class="presenta" [attr.href]="pp.enlace_url || null" target="_blank" rel="noopener noreferrer"
             [attr.aria-label]="'Presentado por ' + pp.nombre">
            <span class="presenta__rotulo">Presentado por</span>
            @if (pp.logo_url && !logoCaido()) { <img [src]="pp.logo_url" [alt]="pp.nombre" height="26" (error)="logoCaido.set(true)"> }
            @else { <b>{{ pp.nombre }}</b> }
          </a>
        }
      }
      @case ('agua') {
        <img class="agua" src="/img/isotipo-magma.svg" alt="" aria-hidden="true">
      }
      @case ('firma') {
        <span class="firma" aria-hidden="true">
          <img src="/img/isotipo-magma.svg" alt="" width="10" height="13">escalapp.cloud
        </span>
      }
      @default {
        <p class="pie">
          <img src="/img/isotipo-magma.svg" alt="" width="12" height="16">
          <span>© {{ anio }} EscalApp · Todos los derechos reservados</span>
          <span class="pie__sep" aria-hidden="true">·</span>
          <span>Sala hecha con <b>EscalApp Eventos</b>, plataforma de torneos de EscalApp</span>
          <span class="pie__sep" aria-hidden="true">·</span>
          <a href="https://eventos.escalapp.cloud" target="_blank" rel="noopener">eventos.escalapp.cloud</a>
        </p>
      }
    }
  `,
  styles: [`
    :host { display: contents; }
    .logo { display: inline-flex; align-items: center; gap: 8px; text-decoration: none; color: inherit; }
    .logo img { height: 20px; width: auto; display: block; }
    .logo__app {
      font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase;
      padding: 3px 7px; border-radius: 4px;
      color: var(--ev-acento-texto, currentColor);
      border: 1px solid color-mix(in srgb, var(--ev-acento, currentColor) 50%, transparent);
    }
    .agua {
      position: absolute; pointer-events: none; user-select: none;
      width: var(--agua-ancho, 38%); max-width: 360px; height: auto;
      left: 50%; top: 50%; transform: translate(-50%, -50%);
      opacity: var(--agua-opacidad, 0.05); filter: grayscale(0.2);
      z-index: 0;
    }
    .firma {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 10px; font-weight: 700; letter-spacing: 0.04em;
      opacity: 0.55; white-space: nowrap;
    }
    .pie {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 8px;
      margin: 0; padding: 8px 0 12px;
      font-size: 11px; line-height: 1.4; text-align: center;
      color: var(--ev-tinta-2, currentColor);
    }
    .pie img { opacity: 0.9; }
    .pie b { color: var(--ev-tinta, currentColor); font-weight: 700; }
    .pie a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
    .pie__sep { opacity: 0.5; }
    .presenta {
      display: inline-flex; align-items: center; gap: 10px; min-width: 0;
      text-decoration: none; color: var(--ev-tinta, currentColor);
    }
    .presenta__rotulo {
      font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase;
      opacity: 0.65; white-space: nowrap;
    }
    .presenta img { height: 26px; width: auto; max-width: 150px; object-fit: contain; display: block; }
    .presenta b { font-size: 14px; font-weight: 800; white-space: nowrap; }
    @media (max-width: 640px) { .presenta__rotulo { display: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarcaSala {
  readonly parte = input<'logo' | 'agua' | 'firma' | 'pie' | 'presenta'>('pie');
  readonly patrocinadores = input<PatrocinadorSala[]>([]);
  /** Un logo por URL que no carga no deja un icono roto en el directo: sale el nombre. */
  readonly logoCaido = signal(false);
  readonly principal = computed(() => {
    const lista = this.patrocinadores();
    return lista.find((p) => /principal|oficial/i.test(p.nivel ?? '')) ?? lista[0] ?? null;
  });
  readonly anio = new Date().getFullYear();
}
