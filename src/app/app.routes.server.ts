import { RenderMode, ServerRoute } from '@angular/ssr';

/**
 * El portal de un evento **no se puede prerenderizar**: el evento nace después del despliegue y
 * su contenido cambia durante el torneo. Va en `Server`.
 *
 * Y aun así, en producción hoy no corre el servidor SSR —los frontends se suben como estáticos—,
 * así que quien escribe las etiquetas Open Graph del enlace compartido es `admin_ws` en
 * `GET /e/:slug`. Esta configuración es para cuando se levante SSR, y para `ng serve`.
 */
export const serverRoutes: ServerRoute[] = [
  { path: 'e/:slug',    renderMode: RenderMode.Server },
  { path: 'e/:slug/**', renderMode: RenderMode.Server },
  /*
   * La ficha del evento lleva un id en la ruta y es del PANEL: no hay nada que prerenderizar
   * —detrás hay una sesión y una base de datos— y hornear la lista de ids en el build exigiría
   * redesplegar el frontend cada vez que alguien crea un evento. Va en `Client`, igual que el
   * centro de ayuda resolvió su propio caso.
   */
  { path: 'dashboard/:id_evento', renderMode: RenderMode.Client },
  /*
   * El canje del codigo del SSO es cosa del navegador (localStorage), y prerenderizarlo solo
   * serviria para que el servidor conteste antes de que exista el '?code='. Va en 'Client'.
   */
  { path: 'auth/callback',       renderMode: RenderMode.Client },
  { path: '**',         renderMode: RenderMode.Prerender },
];
