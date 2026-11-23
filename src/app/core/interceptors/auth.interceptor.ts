import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { AuthService } from '../services/auth.service';

/**
 * Pone el Bearer en las peticiones del panel. Y en las públicas, **no**.
 *
 * Las rutas de `/e/` son la cara pública del evento y el backend las sirve desde una copia en
 * memoria compartida por todos los visitantes. Una petición con credenciales la haría
 * intraducible a caché, y además mandaría el token del organizador a una ruta que no lo pide.
 *
 * Se listan **una por una** y nunca el prefijo suelto: es la misma trampa que el centro de ayuda
 * documenta con `/ayuda/`, donde un `includes` habría tapado también `/ayuda/admin/*`.
 */
const PUBLICAS = [
  '/auth/verificar-token',
  '/auth/generar-codigo',
  '/auth/canjear-codigo',
];

function esPublica(url: string): boolean {
  // La cara pública del evento vive bajo `/e/` y termina en el slug o en `.json`.
  if (/\/e\/[a-z0-9][a-z0-9-]*(\.json)?(\?|$)/i.test(url)) return true;
  return PUBLICAS.some((p) => url.includes(p));
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const publica = esPublica(req.url);
  const token = auth.token();

  const salida = token && !publica && !req.headers.has('Authorization')
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(salida).pipe(
    catchError((err) => {
      // Solo un 401 del panel cierra la sesión. Un 401 de una ruta pública no significa nada
      // sobre el organizador que esté mirando.
      if (err?.status === 401 && !publica) auth.salir();
      return throwError(() => err);
    }),
  );
};
