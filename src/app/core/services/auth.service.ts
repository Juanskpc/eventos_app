import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { ApiResponse, NegocioEventos, Sesion } from '../models';

/**
 * La sesión del panel del organizador.
 *
 * **No es un porte del `AuthService` de `reserva_app`**: aquel arrastra perfiles de rubro, modos
 * de reserva y el diccionario de términos de las citas, que aquí no significan nada. Esto tiene
 * lo que eventos necesita y nada más: token, usuario, negocio activo, vistas y acciones.
 *
 * ## Dos reglas que no son evidentes y ya rompieron cosas en esta casa
 *
 * 1. **`permisos_cargados !== true` no es «denegado»**, es «no lo sé». Una sesión guardada en
 *    `localStorage` antes de que existieran los permisos no trae ninguno, y tratarla como negativa
 *    deja la app sin un solo botón a quien sí los tiene. Ante la duda, se permite y el backend
 *    responde el 403 de verdad: la seguridad vive ahí, no aquí.
 * 2. **Las claves de `localStorage` llevan prefijo propio** (`eventos_*`). Las apps de EscalApp
 *    comparten origen en producción, así que una clave genérica como `token` haría que entrar al
 *    panel de eventos pisara la sesión del restaurante.
 */

const TOKEN_KEY = 'eventos_token';
const SESION_KEY = 'eventos_sesion';
const NEGOCIO_KEY = 'eventos_negocio_activo';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly _sesion = signal<Sesion | null>(this.leer<Sesion>(SESION_KEY));
  private readonly _idNegocio = signal<number | null>(this.leerNumero(NEGOCIO_KEY));
  /** ¿El servidor confirmó esta sesión en ESTA carga? Se usa para no revalidar en cada navegación. */
  private readonly _validada = signal(false);

  readonly sesion = this._sesion.asReadonly();
  readonly validada = this._validada.asReadonly();
  readonly usuario = computed(() => this._sesion()?.usuario ?? null);
  readonly negocios = computed<NegocioEventos[]>(() => this._sesion()?.negocios ?? []);

  readonly negocio = computed<NegocioEventos | null>(() => {
    const lista = this.negocios();
    if (!lista.length) return null;
    const elegido = lista.find((n) => n.id_negocio === this._idNegocio());
    return elegido ?? lista[0];
  });

  readonly vistas = computed(() => this.negocio()?.permisos_vista ?? []);
  readonly acciones = computed(() => this.negocio()?.permisos_subnivel ?? []);

  readonly autenticado = computed(() => Boolean(this._sesion() && this.token()));

  // ── Token ───────────────────────────────────────────────────────────────

  token(): string | null {
    if (!this.esNavegador) return null;
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  /** Valida un token contra el backend y, si sirve, deja la sesión montada. */
  async entrarConToken(token: string): Promise<boolean> {
    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<Sesion>>(`${environment.apiUrl}/auth/verificar-token`, { token }),
      );
      if (!res?.success) return false;
      this.guardar(TOKEN_KEY, token);
      this.aplicarSesion(res.data);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Relee la sesión con el token guardado.
   *
   * Devuelve **qué pasó**, no un sí/no: un token que el backend rechaza cierra la sesión, pero un
   * servidor que no contesta no debe hacerlo — si no, un corte de red de diez segundos echa a
   * todo el mundo.
   */
  async refrescar(): Promise<'ok' | 'invalida' | 'sin-respuesta'> {
    const token = this.token();
    if (!token) return 'invalida';
    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<Sesion>>(`${environment.apiUrl}/auth/verificar-token`, { token }),
      );
      if (!res?.success) return 'invalida';
      this.aplicarSesion(res.data);
      return 'ok';
    } catch (err: unknown) {
      const estado = (err as { status?: number })?.status;
      return estado === 401 || estado === 403 ? 'invalida' : 'sin-respuesta';
    }
  }

  /** Canjea el código de un solo uso con el que se llega desde otra app de EscalApp. */
  async entrarConCodigo(code: string): Promise<boolean> {
    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<Sesion & { token: string; id_negocio: number | null }>>(
          `${environment.apiUrl}/auth/canjear-codigo`, { code },
        ),
      );
      if (!res?.success || !res.data?.token) return false;
      this.guardar(TOKEN_KEY, res.data.token);
      this.aplicarSesion(res.data);
      if (res.data.id_negocio) this.elegirNegocio(res.data.id_negocio);
      return true;
    } catch {
      return false;
    }
  }

  elegirNegocio(idNegocio: number): void {
    // Elegir un negocio y trabajar sobre otro es de las peores cosas que pueden pasar en un SaaS
    // multi-inquilino: solo se acepta uno de los que trae la sesión.
    if (!this.negocios().some((n) => n.id_negocio === idNegocio)) return;
    this._idNegocio.set(idNegocio);
    this.guardar(NEGOCIO_KEY, String(idNegocio));
  }

  salir(): void {
    this._sesion.set(null);
    this._idNegocio.set(null);
    this._validada.set(false);
    this.borrar(TOKEN_KEY);
    this.borrar(SESION_KEY);
    this.borrar(NEGOCIO_KEY);
    if (this.esNavegador) window.location.href = `${environment.adminUrl}/auth/login`;
  }

  // ── Permisos ────────────────────────────────────────────────────────────

  /** ¿Esta ruta está permitida? Sin permisos resueltos se permite: ver la regla 1 de arriba. */
  puedeVer(ruta: string): boolean {
    const sesion = this._sesion();
    if (!sesion) return false;
    if (sesion.permisos_cargados !== true) return true;

    const pedida = this.normalizarRuta(ruta);
    return this.vistas()
      .filter((v) => v.puede_ver)
      .some((v) => {
        const permitida = this.normalizarRuta(v.url);
        return permitida === pedida
          || pedida.startsWith(`${permitida}/`)
          || permitida.startsWith(`${pedida}/`);
      });
  }

  /**
   * ¿Puede ejecutar esta acción? **No es la seguridad**: sirve para esconder o deshabilitar el
   * control. El backend la vuelve a comprobar en el service, que es donde importa.
   */
  puedeHacer(codigo: string): boolean {
    const sesion = this._sesion();
    if (!sesion) return false;
    if (sesion.permisos_cargados !== true) return true;

    const buscado = this.normalizarCodigo(codigo);
    return this.acciones().some((a) => a.puede_ver && this.normalizarCodigo(a.codigo) === buscado);
  }

  /** La primera ruta a la que este usuario sí puede entrar. Para no dejarlo en una pared. */
  primeraRutaPermitida(): string | null {
    const permitidas = this.vistas().filter((v) => v.puede_ver).map((v) => this.normalizarRuta(v.url));
    const orden = ['/dashboard', '/participantes', '/competicion', '/pagina', '/usuarios', '/configuracion'];
    return orden.find((r) => permitidas.includes(r)) ?? permitidas[0] ?? null;
  }

  marcarValidada(): void {
    this._validada.set(true);
  }

  // ── Interno ─────────────────────────────────────────────────────────────

  private aplicarSesion(sesion: Sesion): void {
    this._sesion.set(sesion);
    this._validada.set(true);
    this.guardar(SESION_KEY, JSON.stringify(sesion));
    // Si el negocio guardado ya no está en la sesión (le quitaron el acceso), se descarta.
    const actual = this._idNegocio();
    if (actual && !sesion.negocios.some((n) => n.id_negocio === actual)) {
      this._idNegocio.set(null);
      this.borrar(NEGOCIO_KEY);
    }
  }

  private normalizarRuta(url: string): string {
    const crudo = String(url ?? '').split('?')[0].split('#')[0].trim();
    const conBarra = crudo.startsWith('/') ? crudo : `/${crudo}`;
    return conBarra.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
  }

  private normalizarCodigo(codigo: string): string {
    return String(codigo ?? '').trim().toLowerCase().replace(/^\/+/, '').replace(/[/-]/g, '_');
  }

  private leer<T>(clave: string): T | null {
    if (!this.esNavegador) return null;
    try {
      const crudo = localStorage.getItem(clave);
      return crudo ? (JSON.parse(crudo) as T) : null;
    } catch {
      return null;
    }
  }

  private leerNumero(clave: string): number | null {
    if (!this.esNavegador) return null;
    try {
      const crudo = localStorage.getItem(clave);
      const n = Number(crudo);
      return Number.isInteger(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  }

  private guardar(clave: string, valor: string): void {
    if (!this.esNavegador) return;
    try {
      localStorage.setItem(clave, valor);
    } catch {
      /* modo privado o almacenamiento bloqueado: la sesión vive solo en memoria */
    }
  }

  private borrar(clave: string): void {
    if (!this.esNavegador) return;
    try {
      localStorage.removeItem(clave);
    } catch {
      /* igual que arriba */
    }
  }
}
