import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';
import { environment } from '../../../environments/environment';

/**
 * La puerta del SSO: `/auth/callback?code=…`.
 *
 * ## Por qué es una ruta propia y no la lee el guard
 *
 * El `authGuard` ya sabe leer un `?code=` de `window.location`, y durante un tiempo eso bastó
 * porque el comodín `**` mandaba cualquier ruta desconocida al panel. **En SSR no basta.** Un
 * `redirectTo` lo resuelve el servidor, que contesta un 302 de verdad… y ese 302 llega con el
 * `location` SIN la cadena de consulta. El código se perdía antes de que el navegador ejecutara
 * una sola línea de Angular, así que el panel se abría con la sesión vacía: sin menú, sin
 * negocio y con «todavía no has creado ningún evento» aunque hubiera cuatro.
 *
 * Con una ruta real no hay redirección que resolver: el servidor sirve la página, el navegador
 * canjea el código y navega al panel ya con sesión.
 */
@Component({
  selector: 'ev-auth-callback',
  template: `
    <div class="callback">
      @if (error(); as e) {
        <div class="callback__tarjeta">
          <span class="callback__icono">!</span>
          <h1>No pudimos abrir el panel</h1>
          <p>{{ e }}</p>
          <button type="button" (click)="volver()">Volver a entrar</button>
        </div>
      } @else {
        <div class="callback__tarjeta">
          <div class="callback__spinner" aria-hidden="true"></div>
          <p>Verificando tu acceso…</p>
        </div>
      }
    </div>
  `,
  styles: [`
    /* Fondo y tinta explícitos: el <body> de esta app es NEGRO por defecto (es el del portal
       público) y la tarjeta es blanca. Sin esto, el texto hereda el blanco del body y la
       tarjeta queda en blanco sobre blanco. */
    .callback { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1rem;
      background: var(--color-bg); color: var(--color-text-primary); font-family: var(--font-family); }
    .callback__tarjeta { display: flex; flex-direction: column; gap: 1rem; align-items: center; text-align: center;
      padding: 2.5rem 2rem; background: var(--color-surface); border-radius: 1rem;
      box-shadow: var(--shadow-elevated); max-width: 360px; width: 100%; }
    h1 { margin: 0; font-size: 1.1rem; }
    p { margin: 0; color: var(--color-text-muted); font-size: .9rem; }
    button { padding: .6rem 1.2rem; border: 0; border-radius: .5rem; cursor: pointer;
      background: var(--color-primary); color: #fff; font: inherit; }
    .callback__icono { width: 44px; height: 44px; border-radius: 50%; background: var(--color-error);
      color: #fff; font-size: 1.25rem; font-weight: 700; display: flex; align-items: center; justify-content: center; }
    .callback__spinner { width: 40px; height: 40px; border: 4px solid var(--color-border);
      border-top-color: var(--color-primary); border-radius: 50%; animation: gira .8s linear infinite; }
    @keyframes gira { to { transform: rotate(360deg); } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthCallback implements OnInit {
  private readonly ruta = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    // En el servidor no hay dónde guardar la sesión; el canje es cosa del navegador.
    if (!this.esNavegador) return;

    const code = this.ruta.snapshot.queryParamMap.get('code');
    if (!code) {
      this.error.set('No llegó el código de acceso.');
      return;
    }

    if (await this.auth.entrarConCodigo(code)) {
      // `replaceUrl` para que el botón «atrás» no vuelva a un código ya gastado.
      await this.router.navigateByUrl(this.auth.primeraRutaPermitida() ?? '/dashboard', {
        replaceUrl: true,
      });
      return;
    }
    this.error.set('El código no es válido o ya se usó. Vuelve al panel e inténtalo otra vez.');
  }

  volver(): void {
    if (this.esNavegador) window.location.href = `${environment.adminUrl}/auth/login`;
  }
}
