import {
  ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEsCO from '@angular/common/locales/es-CO';

import { LUCIDE_ICONS, LucideIconProvider } from 'lucide-angular';

import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import {
  CalendarDays, ChevronRight, ExternalLink, Globe, Layers, LayoutDashboard, LogOut, Menu,
  PanelLeft, PanelLeftClose, Plus, Settings, UserCog, Users, ArrowRight, Search,
} from './core/icons/phosphor';

registerLocaleData(localeEsCO);

/**
 * Los iconos del menú.
 *
 * El proveedor es **explícito**: un nombre que no esté en esta lista no falla al compilar,
 * **revienta en runtime** al pintar la vista. Y los nombres los trae la base
 * (`gener_nivel.icono`), así que el menú tiene además un respaldo para no tumbar la pantalla si
 * alguien siembra uno que no existe — pasó con `trophy` y `git-branch`, que no están en el pack.
 *
 * Se exporta para que las pruebas registren el MISMO juego: duplicar la lista en un spec haría
 * que un icono nuevo pasara el test y reventara en producción.
 */
export const icons = {
  // Los del menú, que los siembra la base (`gener_nivel.icono`).
  CalendarDays, Globe, Layers, LayoutDashboard, Settings, UserCog, Users,
  // Los del marco: plegar la barra, la miga de pan, salir, y las acciones de las vistas.
  ChevronRight, ExternalLink, LogOut, Menu, PanelLeft, PanelLeftClose, Plus, ArrowRight, Search,
};

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(
      routes,
      // El portal es una página larga con anclas (#inscritos, #reglas): sin esto, pulsar un
      // enlace del menú no lleva a ninguna parte.
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' }),
    ),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideClientHydration(withEventReplay()),
    { provide: LOCALE_ID, useValue: 'es-CO' },
    { provide: LUCIDE_ICONS, multi: true, useValue: new LucideIconProvider(icons) },
  ],
};
