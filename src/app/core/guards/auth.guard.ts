import { PLATFORM_ID, inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { isPlatformBrowser } from '@angular/common';

import { AuthService } from '../services/auth.service';
import { environment } from '../../../environments/environment';

/**
 * Entrada al panel.
 *
 * En SSR no bloquea: en el servidor no hay `localStorage` ni sesión, y negar ahí dejaría la
 * página en blanco antes de que el navegador pueda decir nada.
 */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return true;

  // Se llega desde otra app de EscalApp con un código de un solo uso en la URL.
  const code = new URLSearchParams(window.location.search).get('code');
  if (code && (await auth.entrarConCodigo(code))) {
    const limpia = window.location.pathname;
    window.history.replaceState({}, '', limpia);
    return true;
  }

  if (auth.autenticado()) {
    if (!auth.validada()) {
      const estado = await auth.refrescar();
      // Solo un token que el backend RECHAZA cierra la sesión. Si el servidor no contestó se
      // sigue con la guardada, y cada petición posterior volverá a comprobarla.
      if (estado === 'invalida') {
        auth.salir();
        return false;
      }
    }
    return true;
  }

  if (auth.token()) {
    const estado = await auth.refrescar();
    if (estado !== 'invalida') return true;
  }

  // Sin sesión se sale al login de la consola. false y no parseUrl('/'): '/' es esta misma ruta
  // protegida y la guarda volvía a correr sin fin; la página se quedaba cargando (2026-12-11).
  window.location.href = `${environment.adminUrl}/auth/login`;
  return false;
};

/**
 * Permiso por vista.
 *
 * Decide sin red: `authGuard` ya revalidó la sesión al entrar, y volver a preguntar en cada
 * cambio de vista añade una petición por navegación y la sensación de que la app se congela.
 */
export const permissionGuard: CanActivateChildFn = (ruta, estado) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return true;

  const pedida = '/' + (ruta.routeConfig?.path ?? estado.url.split('?')[0].replace(/^\/+/, ''));
  if (pedida === '/sin-acceso') return true;
  if (auth.puedeVer(pedida)) return true;

  // Antes de enseñar una pared, se busca una puerta: un rol que no tenga el panel sí puede tener
  // participantes, y mandarlo a «sin acceso» sería mentirle.
  const alternativa = auth.primeraRutaPermitida();
  return router.parseUrl(alternativa && alternativa !== pedida ? alternativa : '/sin-acceso');
};
