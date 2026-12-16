import {
  ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, effect, inject, input,
  output, signal, viewChild,
} from '@angular/core';

import { srcDe } from '../../core/contenido/contenido';
import { leerRango, urlEmblema } from '../../core/rangos/rangos';
import { ColaRiot, EventoPublicoService, FichaParticipante, JugadorFicha } from '../../core/services/evento-publico.service';
import { avatarDe } from '../evento/cuadro';

/** El nombre del servidor de LoL como lo dice un jugador. */
const SERVIDOR: Record<string, string> = {
  la1: 'LAN', la2: 'LAS', na1: 'NA', br1: 'BR', euw1: 'EUW', eun1: 'EUNE', kr: 'KR', jp1: 'JP',
  oc1: 'OCE', tr1: 'TR', ru: 'RU', sg2: 'SEA', tw2: 'TW', vn2: 'VN',
};

/**
 * La ficha de un participante del portal (2026-12-16): se abre al pulsar su nombre en la lista,
 * la llave, la tabla o el podio.
 *
 * Un `<dialog>` nativo con `showModal()`: el navegador ya hace bien lo difícil (atrapar el foco,
 * Esc, el fondo inerte) y un modal hecho a mano lo hace mal en algún lector de pantalla. En el
 * móvil es una hoja que sube desde abajo; en escritorio, una tarjeta centrada.
 *
 * Los colores son los del torneo (`--ev-*` cruzan la encapsulación, también hasta el top layer).
 */
@Component({
  selector: 'ev-ficha-jugador',
  templateUrl: './ficha-jugador.html',
  styleUrl: './ficha-jugador.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FichaJugador {
  private readonly api = inject(EventoPublicoService);

  readonly slug = input.required<string>();
  readonly nombre = input.required<string>();
  readonly cerrar = output<void>();

  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  readonly ficha = signal<FichaParticipante | null>(null);
  readonly error = signal<string | null>(null);
  readonly copiado = signal<string | null>(null);
  private readonly rotas = signal<ReadonlySet<string>>(new Set());

  readonly iniciales = computed(() => avatarDe(this.nombre()));

  /** El historial, del último al primero: lo que interesa es cómo le está yendo ahora. */
  readonly historial = computed(() => [...(this.ficha()?.historial ?? [])].reverse());

  readonly winrateTorneo = computed(() => {
    const r = this.ficha()?.record;
    return r && r.jugados ? Math.round((r.ganados / r.jugados) * 100) : null;
  });

  constructor() {
    afterNextRender(() => this.dialogo().nativeElement.showModal());
    effect(() => {
      const slug = this.slug();
      const nombre = this.nombre();
      this.ficha.set(null);
      this.error.set(null);
      this.api.ficha(slug, nombre)
        .then((f) => { if (this.nombre() === nombre) this.ficha.set(f); })
        .catch((e: Error) => this.error.set(e.message));
    });
  }

  foto(url: string | null | undefined): string | null {
    if (!url || this.rotas().has(url)) return null;
    return srcDe(url);
  }

  fotoRota(url: string | null | undefined): void {
    if (!url) return;
    this.rotas.update((s) => new Set(s).add(url));
  }

  avatar(nombre: string) { return avatarDe(nombre); }

  emblema(rango: string | null | undefined, juego: string | null | undefined): string | null {
    const r = leerRango(rango, juego);
    return r ? urlEmblema(r.nivel.icono) : null;
  }

  servidor(p: string | null | undefined): string | null {
    return p ? SERVIDOR[p] ?? p.toUpperCase() : null;
  }

  winrate(c: ColaRiot | null): number | null {
    if (!c) return null;
    const total = c.victorias + c.derrotas;
    return total ? Math.round((c.victorias / total) * 100) : null;
  }

  async copiar(texto: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(texto);
      this.copiado.set(texto);
      setTimeout(() => this.copiado.set(null), 1600);
    } catch { /* sin portapapeles: se selecciona a mano */ }
  }

  /** Clic en el fondo (fuera de la tarjeta) cierra. */
  alClicFondo(ev: MouseEvent): void {
    if (ev.target === this.dialogo().nativeElement) this.dialogo().nativeElement.close();
  }

  alCerrar(): void {
    this.cerrar.emit();
  }
}
