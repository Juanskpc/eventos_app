/** Lo que devuelve el backend en `POST /eventos/auth/*`. Nada de reserva aquí dentro. */

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  code?: string;
}

export interface Rol {
  id_rol: number;
  descripcion: string;
}

/** Una vista del menú, con las cuatro banderas de la plantilla del rol. */
export interface PermisoVista {
  id_nivel: number;
  vista: string;
  url: string;
  /** Nombre del icono en la base. Puede no existir en el pack de la app: ver el menú. */
  icono: string | null;
  roles: string[];
  puede_ver: boolean;
  puede_crear: boolean;
  puede_editar: boolean;
  puede_eliminar: boolean;
}

/** Una acción dentro de una vista (`eventos_crear`, `resultados_cerrar`…). */
export interface PermisoSubnivel {
  id_nivel: number;
  codigo: string;
  accion: string;
  id_nivel_padre: number | null;
  puede_ver: boolean;
}

export interface NegocioEventos {
  id_negocio: number;
  nombre: string;
  id_tipo_negocio: number;
  logo_url: string | null;
  colores: unknown;
  roles: Rol[];
  permisos_vista: PermisoVista[];
  permisos_subnivel: PermisoSubnivel[];
}

export interface UsuarioSesion {
  id_usuario: number;
  nombre: string;
  email: string | null;
}

export interface Sesion {
  usuario: UsuarioSesion;
  negocios: NegocioEventos[];
  /**
   * Distingue una sesión con permisos resueltos de una guardada en `localStorage` antes de que
   * existieran. **No puede tratarse «no vino» como «denegado»**: dejaría sin botones a quien sí
   * los tiene. Es el mismo detalle que ya rompió el acceso de clientes reales.
   */
  permisos_cargados?: boolean;
}
