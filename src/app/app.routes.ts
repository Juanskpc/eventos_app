import { Routes } from '@angular/router';

import { authGuard, permissionGuard } from './core/guards/auth.guard';

/**
 * Rutas de `eventos_app`.
 *
 * Dos mundos que no se mezclan:
 *
 *   `/e/:slug`     el portal público del evento. Sin sesión, sin guards. Es lo que se comparte.
 *   `/e/:slug/yo`  el espacio del capitán. Tampoco pasa por los guards del panel: su sesión es
 *                  otra cosa (otro secreto, otro middleware) y la comprueba el backend.
 *   `/`         la portada pública: qué es EscalApp Eventos y la cartelera de torneos.
 *   el resto    el panel del organizador, detrás de `authGuard`, con `permissionGuard` por vista.
 *
 * Las rutas del panel se llaman **exactamente igual** que las `url` de `gener_nivel`
 * (`/dashboard`, `/participantes`…): el guard compara la ruta pedida con los `permisos_vista` de
 * la sesión, así que un nombre distinto aquí sería una vista permanentemente denegada.
 */
export const routes: Routes = [
  {
    // La portada pública de EscalApp Eventos (2026-12-15): qué es, por qué es gratis y la
    // cartelera de torneos. Solo la raíz EXACTA: el panel sigue colgando de '' más abajo.
    path: '',
    pathMatch: 'full',
    title: 'EscalApp Eventos · Torneos de eSports gratis',
    loadComponent: () => import('./publico/portada/portada').then((m) => m.Portada),
  },

  {
    path: 'e/:slug',
    loadComponent: () => import('./publico/evento/evento').then((m) => m.EventoPublico),
  },

  {
    // El espacio del capitán. Va ANTES de nada del panel y fuera de sus guards: quien entra aquí
    // no tiene cuenta del SaaS, solo el enlace que le mandó el organizador.
    path: 'e/:slug/yo',
    loadComponent: () => import('./publico/capitan/capitan').then((m) => m.EspacioDelCapitan),
  },

  {
    // La sala de draft 5v5 (2026-12-13): la misma URL para el público y los dos capitanes.
    path: 'e/:slug/draft/:id',
    loadComponent: () => import('./publico/draft/draft').then((m) => m.SalaDeDraft),
  },

  {
    // La sala de sorteo de campeón 1v1 (2026-12-13): «listo», ruleta, re-roll y confirmar.
    path: 'e/:slug/sorteo/:id',
    loadComponent: () => import('./publico/sorteo/sorteo').then((m) => m.SalaDeSorteo),
  },

  {
    // La sala de veto de mapas de Valorant (2026-12-14): una por serie, en el orden de VCT.
    path: 'e/:slug/veto/:id',
    loadComponent: () => import('./publico/veto/veto').then((m) => m.SalaDeVeto),
  },

  {
    // La puerta del SSO. Tiene que ser una ruta REAL: si cayera en el comodín, el 'redirectTo'
    // lo resolvería el servidor con un 302 que pierde el '?code=' y la sesión nunca se monta.
    path: 'auth/callback',
    title: 'Acceso',
    loadComponent: () => import('./core/auth-callback/auth-callback').then((m) => m.AuthCallback),
  },

  {
    path: '',
    loadComponent: () => import('./panel/layout/layout').then((m) => m.PanelLayout),
    canActivate: [authGuard],
    canActivateChild: [permissionGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () => import('./panel/dashboard/dashboard').then((m) => m.PanelDashboard),
      },
      {
        // La ficha cuelga de «Eventos» (`/dashboard`), que es el nivel que la sesión conoce: el
        // guard compara con la `url` del nivel y `/dashboard/12` empieza por `/dashboard/`, así
        // que hereda su permiso sin inventar uno nuevo.
        path: 'dashboard/:id_evento',
        loadComponent: () => import('./panel/evento/ficha').then((m) => m.PanelEventoFicha),
      },
      {
        // El evento elegido va en `?evento=12` y no en la ruta: el permiso de la sesión se compara
        // con la `url` del nivel (`/participantes`), y una ruta con parámetros obligaría a que el
        // guard entienda de rutas hijas para decidir lo mismo.
        path: 'participantes',
        loadComponent: () =>
          import('./panel/participantes/participantes').then((m) => m.PanelParticipantes),
      },
      {
        // El evento elegido va en `?evento=12`, igual que en Participantes y por el mismo motivo:
        // el guard compara el permiso con la `url` del nivel (`/competicion`).
        path: 'competicion',
        loadComponent: () =>
          import('./panel/competicion/competicion').then((m) => m.PanelCompeticion),
      },
      {
        // El evento elegido va en `?evento=12`, como en Participantes y Competición: el guard
        // compara el permiso con la `url` del nivel (`/pagina`).
        path: 'pagina',
        loadComponent: () => import('./panel/pagina/pagina').then((m) => m.PanelPagina),
      },
      {
        path: 'usuarios',
        loadComponent: () => import('./panel/pendiente/pendiente').then((m) => m.PanelPendiente),
        data: {
          titulo: 'Personal',
          descripcion: 'Quién más administra el evento y con qué rol. STAFF pasa lista y cierra '
            + 'partidos, pero no genera las llaves: si el árbitro puede rehacer el sorteo, deja '
            + 'de ser árbitro.',
        },
      },
      {
        path: 'configuracion',
        loadComponent: () => import('./panel/pendiente/pendiente').then((m) => m.PanelPendiente),
        data: {
          titulo: 'Configuración',
          descripcion: 'Los ajustes del organizador: datos de contacto, el número de WhatsApp por '
            + 'el que llegan las inscripciones y las preferencias que comparten todos sus eventos.',
        },
      },
      {
        path: 'sin-acceso',
        loadComponent: () => import('./panel/pendiente/pendiente').then((m) => m.PanelPendiente),
        data: {
          titulo: 'Sin acceso',
          descripcion: 'Tu rol no tiene ninguna vista de este panel habilitada. Si crees que es un '
            + 'error, quien administre el evento puede revisarlo en Roles y permisos.',
        },
      },
    ],
  },

  { path: '**', redirectTo: '' },
];
