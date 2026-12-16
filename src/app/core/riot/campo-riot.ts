import {
  ChangeDetectionStrategy, Component, computed, inject, input, output, signal,
} from '@angular/core';

import { srcDe } from '../contenido/contenido';
import { leerRango, urlEmblema } from '../rangos/rangos';
import { EventoPublicoService, PerfilRiot } from '../services/evento-publico.service';

type Estado =
  | { tipo: 'nada' }
  | { tipo: 'buscando' }
  | { tipo: 'ok'; perfil: PerfilRiot }
  | { tipo: 'no_existe' }
  | { tipo: 'error'; mensaje: string };

/** «Nick#TAG»: 3–16 caracteres, #, 2–5 letras o cifras. La misma regla que `riotId.js`. */
const FORMA = /^.{3,16}#[\p{L}\p{N}]{2,5}$/u;

/** Una vez que el servidor dice que no tiene llave de Riot, no se le vuelve a preguntar. */
let sinLlave = false;

/**
 * El campo «Riot ID» del formulario de inscripción (2026-12-16).
 *
 * Se escribe «Nick#TAG» y, al salir del campo (o con «Comprobar»), se le pregunta al servidor,
 * que pregunta a Riot. Si la cuenta existe se enseña su ícono, nivel y rango, y el rango se
 * emite (`rango`) para que el formulario llene solo el campo de rango del mismo ámbito.
 *
 * Si el servidor no tiene llave de Riot (`disponible: false`) el campo se queda en un texto con
 * formato: el torneo sigue funcionando con el rango escrito a mano.
 */
@Component({
  selector: 'ev-campo-riot',
  template: `
    <div class="fila" [class.fila--ok]="estado().tipo === 'ok'" [class.fila--mal]="mal() || estado().tipo === 'no_existe'">
      @if (icono(); as src) {
        <img class="icono" [src]="src" alt="" width="30" height="30" (error)="iconoRoto.set(true)">
      }
      <input class="dato" type="text" maxlength="30" autocomplete="off" autocapitalize="off" spellcheck="false"
             [id]="idCampo()" [attr.aria-label]="etiqueta()" [placeholder]="placeholder()"
             [value]="valor()" (input)="alEscribir($any($event.target).value)" (blur)="comprobar(false)"
             (keydown.enter)="$event.preventDefault(); comprobar(true)">
      @if (!apagado()) {
        <button class="comprobar" type="button" (click)="comprobar(true)"
                [disabled]="estado().tipo === 'buscando' || !forma()">
          @switch (estado().tipo) {
            @case ('buscando') { <span class="giro" aria-label="Buscando"></span> }
            @case ('ok') { <span aria-label="Encontrado">✓</span> }
            @default { Comprobar }
          }
        </button>
      }
    </div>
    @switch (estado().tipo) {
      @case ('ok') {
        @let p = perfil()!;
        <p class="nota nota--ok" aria-live="polite">
          @if (emblema(); as e) { <img [src]="e" alt="" width="20" height="20"> }
          <b>{{ p.riot_id }}</b>
          <span>
            @if (p.nivel) { Nivel {{ p.nivel }} · }
            {{ p.rango || 'Sin clasificar esta temporada' }}
          </span>
        </p>
      }
      @case ('no_existe') {
        <p class="nota nota--mal" aria-live="polite">Riot no encuentra «{{ valor() }}». Revisa mayúsculas, espacios y el tag.</p>
      }
      @case ('error') {
        @if (!compacto()) { <p class="nota" aria-live="polite">{{ $any(estado()).mensaje }} Puedes seguir igual.</p> }
      }
      @default {
        @if (!compacto()) {
          <p class="nota">Tal cual aparece en el juego, con el tag: <b>Nick#TAG</b>. Se muestra en la página del torneo.</p>
        }
      }
    }
  `,
  styles: [`
    :host { display: grid; gap: 6px; min-width: 0; }
    .fila {
      display: flex; align-items: center; gap: 8px; min-height: var(--alto-riot, 54px);
      padding: 0 6px 0 12px;
      background: color-mix(in srgb, var(--ev-fondo, #111) 82%, #000);
      color: var(--ev-tinta, #eee);
      border: 1.5px solid var(--ev-linea-fuerte, #444); border-radius: var(--ev-radio, 6px);
      transition: border-color 140ms linear, box-shadow 220ms ease;
    }
    .fila:focus-within { border-color: var(--ev-acento); box-shadow: 0 0 0 4px var(--ev-velo, transparent); }
    .fila--ok { border-color: color-mix(in srgb, var(--ev-acento) 60%, var(--ev-linea-fuerte, #444)); }
    .fila--mal { border-color: var(--ev-acento); background: var(--ev-velo, transparent); }
    .icono { width: 30px; height: 30px; border-radius: 50%; flex: 0 0 auto; }
    .dato {
      flex: 1; min-width: 0; height: 100%; min-height: 44px; padding: 0;
      background: transparent; color: inherit; border: 0; outline: none;
      font: inherit; font-size: 17px;
    }
    .dato::placeholder { color: color-mix(in srgb, var(--ev-tinta, #eee) 34%, transparent); }
    .comprobar {
      flex: 0 0 auto; min-width: 44px; min-height: 40px; padding: 0 12px;
      background: color-mix(in srgb, currentColor 8%, transparent); color: inherit;
      border: 1px solid color-mix(in srgb, currentColor 18%, transparent); border-radius: 8px;
      font: inherit; font-size: 13px; font-weight: 700; cursor: pointer;
      transition: transform 140ms ease;
    }
    .comprobar:active:not(:disabled) { transform: scale(0.96); }
    .comprobar:disabled { opacity: 0.5; cursor: default; }
    .fila--ok .comprobar { background: var(--ev-acento); color: var(--ev-sobre-acento); border-color: var(--ev-acento); opacity: 1; }
    .giro {
      display: inline-block; width: 14px; height: 14px; border-radius: 50%;
      border: 2px solid currentColor; border-right-color: transparent; animation: gira 700ms linear infinite;
    }
    @keyframes gira { to { transform: rotate(360deg); } }
    .nota { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; color: var(--ev-tinta-2, #aaa); }
    .nota--ok { color: var(--ev-tinta, #eee); }
    .nota--ok span { color: var(--ev-tinta-2, #aaa); }
    .nota--mal { color: var(--ev-acento-texto, var(--ev-acento)); }
    .nota img { width: 20px; height: 20px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CampoRiot {
  private readonly api = inject(EventoPublicoService);

  readonly valor = input<string>('');
  readonly slug = input.required<string>();
  readonly etiqueta = input<string>('Riot ID');
  readonly placeholder = input<string>('Nick#TAG');
  readonly idCampo = input<string | null>(null);
  readonly compacto = input(false);
  readonly mal = input(false);
  readonly cambio = output<string>();
  /** El rango de la cuenta encontrada (o null), para llenar el campo de rango. */
  readonly rango = output<string | null>();

  readonly estado = signal<Estado>({ tipo: 'nada' });
  readonly apagado = signal(sinLlave);
  readonly iconoRoto = signal(false);
  /** El último Riot ID comprobado: salir del campo sin cambiarlo no vuelve a preguntar. */
  private ultimo = '';

  readonly forma = computed(() => FORMA.test(this.valor().trim().replace(/\s*#\s*/, '#')));
  readonly perfil = computed(() => {
    const e = this.estado();
    return e.tipo === 'ok' ? e.perfil : null;
  });
  readonly icono = computed(() => {
    const p = this.perfil();
    return p?.icono_url && !this.iconoRoto() ? srcDe(p.icono_url) : null;
  });
  readonly emblema = computed(() => {
    const r = leerRango(this.perfil()?.rango, 'LOL');
    return r ? urlEmblema(r.nivel.icono) : null;
  });

  alEscribir(texto: string): void {
    this.cambio.emit(texto);
    if (this.estado().tipo !== 'nada') this.estado.set({ tipo: 'nada' });
    this.iconoRoto.set(false);
  }

  async comprobar(aMano: boolean): Promise<void> {
    const id = this.valor().trim();
    if (this.apagado() || !this.forma() || this.estado().tipo === 'buscando') return;
    if (!aMano && id === this.ultimo) return;
    this.ultimo = id;
    this.estado.set({ tipo: 'buscando' });
    try {
      const r = await this.api.comprobarRiot(this.slug(), id);
      if (this.valor().trim() !== id) return; // escribió otra cosa mientras tanto
      if (!r.disponible) {
        sinLlave = true;
        this.apagado.set(true);
        this.estado.set({ tipo: 'nada' });
        return;
      }
      if (r.encontrado && r.perfil) {
        this.estado.set({ tipo: 'ok', perfil: r.perfil });
        // Lo que dice Riot, con sus mayúsculas.
        if (r.perfil.riot_id !== id) this.cambio.emit(r.perfil.riot_id);
        this.ultimo = r.perfil.riot_id;
        this.rango.emit(r.perfil.rango ?? 'Sin clasificar');
      } else {
        this.estado.set({ tipo: 'no_existe' });
      }
    } catch (e) {
      this.estado.set({ tipo: 'error', mensaje: (e as Error).message });
    }
  }
}
