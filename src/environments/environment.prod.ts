export const environment = {
  production: true,
  apiUrl: 'https://api.escalapp.cloud/eventos',
  /** Los datos (`/e/<slug>.json`) se piden al API directamente. */
  publicoUrl: 'https://api.escalapp.cloud/e',
  /**
   * La dirección que se comparte. Vive en el subdominio de la app y no en `api.`: los scripts del
   * build se piden desde la raíz del dominio que sirve la página, y en `api.` no existen. Caddy
   * manda `eventos.escalapp.cloud/e/*` al backend, que devuelve el `index.csr.html` de esta app
   * con las etiquetas Open Graph del evento ya puestas.
   */
  portalUrl: 'https://eventos.escalapp.cloud/e',
  adminUrl: 'https://escalapp.cloud',
};
