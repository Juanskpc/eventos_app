import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { Nivel, divisionesDe, leerRango, nivelesDe, sinClasificarDe, urlEmblema } from './rangos';

/**
 * Elegir el rango de LoL con sus emblemas (2026-12-13).
 *
 * Un botón que dice lo elegido y abre una bandeja: primero el nivel (los emblemas), después la
 * división si la tiene. Es una bandeja y no un `<select>` porque lo que se reconoce es el
 * emblema, no la palabra; y no es una rejilla siempre abierta porque en el roster de un equipo
 * van cinco en fila.
 *
 * Toma los colores del sitio donde está (`currentColor` y las variables `--ev-*` del portal), así
 * que sirve en la página pública sin cambiar nada.
 */
@Component({
  selector: 'ev-selector-rango',
  template: `
    <button type="button" class="disparador" [class.disparador--vacio]="!actual()"
            [attr.aria-expanded]="abierto()" [attr.aria-label]="etiqueta() + ': ' + (valor() || 'sin elegir')"
            (click)="alternar()">
      @if (actual(); as a) {
        <img [src]="emblema(a.nivel.icono)" alt="" width="22" height="22">
        <span>{{ valor() }}</span>
      } @else {
        <img [src]="emblema(sinClasificar().icono)" alt="" width="22" height="22" class="apagado">
        <span>{{ placeholder() }}</span>
      }
      <i class="flecha" aria-hidden="true"></i>
    </button>

    @if (abierto()) {
      <div class="bandeja" role="dialog" [attr.aria-label]="'Elige ' + etiqueta()">
        <div class="niveles">
          @for (n of niveles(); track n.nombre) {
            <button type="button" class="nivel" [class.nivel--activo]="nivel()?.nombre === n.nombre"
                    (click)="elegirNivel(n)">
              <img [src]="emblema(n.icono)" alt="" width="34" height="34">
              <span>{{ n.nombre }}</span>
            </button>
          }
        </div>
        @if (nivel()?.conDivision) {
          <div class="divisiones" role="group" aria-label="División">
            <span>División</span>
            @for (d of divisiones(); track d) {
              <button type="button" class="division" (click)="elegirDivision(d)"
                      [class.division--activa]="actual()?.division === d && actual()?.nivel?.nombre === nivel()?.nombre">{{ d }}</button>
            }
          </div>
        }
        <button type="button" class="sin" (click)="elegirNivel(sinClasificar())">Sin clasificar</button>
      </div>
    }
  `,
  styles: [`
    :host { position: relative; display: block; }
    .disparador {
      display: flex; align-items: center; gap: 8px; width: 100%;
      min-height: var(--alto-rango, 48px); padding: 0 12px;
      font: inherit; color: inherit; text-align: left;
      background: color-mix(in srgb, currentColor 6%, transparent);
      border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
      border-radius: var(--ev-radio, 6px); cursor: pointer;
    }
    .disparador--vacio span { opacity: 0.6; }
    .apagado { opacity: 0.5; }
    .flecha {
      margin-left: auto; width: 8px; height: 8px; border-right: 2px solid currentColor;
      border-bottom: 2px solid currentColor; transform: rotate(45deg) translateY(-2px); opacity: 0.6;
    }
    .bandeja {
      position: absolute; z-index: 30; top: calc(100% + 6px); left: 0;
      width: min(380px, 92vw); padding: 12px; display: grid; gap: 12px;
      background: var(--ev-fondo-2, #1E2124); color: var(--ev-tinta, #ECEDED);
      border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
      border-radius: 10px; box-shadow: 0 18px 40px -12px rgb(0 0 0 / 0.6);
      transform-origin: top left; animation: abre 160ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    @keyframes abre { from { opacity: 0; transform: scale(0.97) translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { .bandeja { animation: none; } }
    .niveles { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
    .nivel {
      display: grid; justify-items: center; gap: 4px; padding: 8px 2px;
      font: inherit; font-size: 11px; font-weight: 600; color: inherit;
      background: transparent; border: 1px solid transparent; border-radius: 8px; cursor: pointer;
      transition: background-color 150ms ease, transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    .nivel:active { transform: scale(0.96); }
    @media (hover: hover) and (pointer: fine) { .nivel:hover { background: color-mix(in srgb, currentColor 8%, transparent); } }
    .nivel--activo { border-color: var(--ev-acento, #E8401F); background: color-mix(in srgb, var(--ev-acento, #E8401F) 12%, transparent); }
    .divisiones { display: flex; align-items: center; gap: 6px; font-size: 13px; }
    .divisiones span { margin-right: 4px; opacity: 0.7; }
    .division {
      min-width: 44px; min-height: 36px; font: inherit; font-weight: 700; color: inherit;
      background: color-mix(in srgb, currentColor 6%, transparent);
      border: 1px solid color-mix(in srgb, currentColor 18%, transparent); border-radius: 8px; cursor: pointer;
    }
    .division--activa { background: var(--ev-acento, #E8401F); color: var(--ev-sobre-acento, #0F1113); border-color: var(--ev-acento, #E8401F); }
    .sin { justify-self: start; font: inherit; font-size: 13px; color: inherit; opacity: 0.75; background: none; border: 0; text-decoration: underline; cursor: pointer; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectorRango {
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly valor = input<string>('');
  readonly etiqueta = input<string>('Rango');
  readonly placeholder = input<string>('Elige tu rango');
  readonly cambio = output<string>();

  /** El juego del torneo: LoL (por defecto) o Valorant. */
  readonly juego = input<string | null | undefined>('LOL');
  readonly niveles = computed(() => nivelesDe(this.juego()));
  readonly divisiones = computed(() => divisionesDe(this.juego()));
  readonly sinClasificar = computed(() => sinClasificarDe(this.juego()));

  readonly abierto = signal(false);
  /** El nivel que se está mirando en la bandeja (puede no estar elegido todavía). */
  readonly nivel = signal<Nivel | null>(null);
  readonly actual = computed(() => leerRango(this.valor(), this.juego()));

  emblema = urlEmblema;

  alternar(): void {
    const a = this.actual();
    // Lo elegido es el nivel de la lista (en Valorant el emblema de la división es otro objeto).
    this.nivel.set(a ? this.niveles().find((n) => n.nombre === a.nivel.nombre) ?? null : null);
    this.abierto.set(!this.abierto());
  }

  elegirNivel(n: Nivel): void {
    if (n.conDivision) {
      this.nivel.set(n);
      return;
    }
    this.cambio.emit(n.nombre);
    this.abierto.set(false);
  }

  elegirDivision(d: string): void {
    const n = this.nivel();
    if (!n) return;
    this.cambio.emit(`${n.nombre} ${d}`);
    this.abierto.set(false);
  }

  @HostListener('document:click', ['$event'])
  fuera(ev: MouseEvent): void {
    if (this.abierto() && !this.host.nativeElement.contains(ev.target as Node)) this.abierto.set(false);
  }

  @HostListener('document:keydown.escape')
  escape(): void {
    this.abierto.set(false);
  }
}
