import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, inject, PLATFORM_ID, signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';

import { AuthService } from '../../core/services/auth.service';

/** Dónde se recuerda si la barra quedó plegada. Por equipo, como en el admin. */
const BARRA_KEY = 'eventos_barra_plegada';

/**
 * El marco del panel del organizador.
 *
 * Es el mismo shell del admin (`admin_app_v21`) y eso no es casualidad ni copia perezosa: el
 * organizador llega aquí pulsando «Administrar» en la consola de EscalApp, y si la barra cambia
 * de color y la tipografía de familia, lo que entiende es que se fue a otra aplicación. Barra
 * azul noche, cabecera blanca con miga de pan y la persona a la derecha.
 *
 * El menú **sale de la sesión**, no de una lista escrita aquí: `permisos_vista` ya viene filtrado
 * por rol y por los ajustes del negocio, así que una vista que el usuario no puede ver no se
 * pinta. Repetir la lista en el frontend sería una segunda fuente de verdad, y es exactamente
 * cómo se han roto los menús de esta casa otras veces.
 *
 * El icono también viene de la base (`gener_nivel.icono`). Con Phosphor, **un nombre sin registrar
 * lanza excepción**, así que hay un respaldo: si el nombre no está en el pack, se pinta uno
 * neutro en vez de tumbar la pantalla.
 */
@Component({
  selector: 'ev-panel-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule],
  templateUrl: './layout.html',
  styleUrl: './layout.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelLayout {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly usuario = this.auth.usuario;
  readonly negocios = this.auth.negocios;
  readonly negocio = this.auth.negocio;

  /** El cajón lateral del móvil. En escritorio la barra está siempre. */
  readonly abierto = signal(false);
  /** La barra plegada a solo iconos (escritorio). Se recuerda entre visitas. */
  readonly plegada = signal(this.leerPlegada());

  /**
   * El fondo del `<body>` es NEGRO por defecto: lo pone `styles.scss` para el portal público, que
   * es la otra cara de esta misma app. Sin esta marca, el negro asoma por el rebote del scroll y
   * por debajo del contenido cuando la página es corta.
   */
  constructor() {
    if (!this.esNavegador) return;
    this.doc.body.setAttribute('data-ev-panel', '1');
    // Se quita al salir del panel: el portal público vive en esta misma app y su campo es negro.
    inject(DestroyRef).onDestroy(() => this.doc.body.removeAttribute('data-ev-panel'));
  }

  /**
   * Los iconos registrados en `app.config.ts`. Lo que no esté aquí se pinta sin icono en vez de
   * tumbar la pantalla: con Phosphor, un nombre desconocido **lanza excepción** al renderizar, y
   * el nombre lo escribe quien siembra el nivel en la base, no el frontend.
   */
  private static readonly ICONOS = new Set([
    'calendar-days', 'users', 'layers', 'globe', 'user-cog', 'settings', 'layout-dashboard', 'menu',
  ]);

  /**
   * El menú sale de la sesión, y **en el orden en que se sembraron los niveles** (`id_nivel`).
   * El backend los devuelve ordenados por url, que es alfabético y pone «Competición» antes que
   * «Eventos». Una lista de orden escrita aquí sería una segunda fuente de verdad; el orden ya
   * está en la base, basta con no perderlo.
   */
  readonly menu = computed(() =>
    this.auth.vistas()
      .filter((v) => v.puede_ver)
      .slice()
      .sort((a, b) => a.id_nivel - b.id_nivel)
      .map((v) => ({
        url: v.url,
        titulo: v.vista,
        icono: v.icono && PanelLayout.ICONOS.has(v.icono) ? v.icono : null,
      })),
  );

  /** La ruta actual, como señal. La miga de pan la necesita en cada navegación. */
  private readonly ruta = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /**
   * Lo que dice la miga de pan. Sale del MISMO menú de la sesión, no de una tabla de títulos:
   * así la pestaña y la cabecera dicen lo que diga la base.
   *
   * La ficha de un evento (`/dashboard/12`) no es una vista del menú y necesita su propio
   * rótulo; es la única excepción, y por eso está escrita aquí y no en un mapa de seis entradas.
   */
  readonly tituloVista = computed(() => {
    const actual = this.ruta().split('?')[0].split('#')[0];
    if (/^\/dashboard\/\d+/.test(actual)) return 'Ficha del evento';

    const encaja = this.menu()
      .filter((m) => actual === m.url || actual.startsWith(`${m.url}/`))
      .sort((a, b) => b.url.length - a.url.length)[0];
    return encaja?.titulo ?? 'Panel';
  });

  /** Las iniciales del chip de la cabecera. Dos letras como mucho, igual que en el admin. */
  readonly iniciales = computed(() => {
    const nombre = (this.usuario()?.nombre ?? '').trim();
    if (!nombre) return '··';
    return nombre
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '··';
  });

  alternarPlegada(): void {
    const valor = !this.plegada();
    this.plegada.set(valor);
    if (!this.esNavegador) return;
    try {
      localStorage.setItem(BARRA_KEY, valor ? '1' : '0');
    } catch {
      /* Navegación privada o almacenamiento bloqueado: la barra simplemente no se recuerda. */
    }
  }

  cerrarMovil(): void {
    this.abierto.set(false);
  }

  cambiarNegocio(id: string): void {
    this.auth.elegirNegocio(Number(id));
  }

  salir(): void {
    this.auth.salir();
  }

  private leerPlegada(): boolean {
    if (!this.esNavegador) return false;
    try {
      return localStorage.getItem(BARRA_KEY) === '1';
    } catch {
      return false;
    }
  }
}
