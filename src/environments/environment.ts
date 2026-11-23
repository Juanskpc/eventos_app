export const environment = {
  production: false,
  /** El panel del organizador. */
  apiUrl: 'http://localhost:3000/eventos',
  /** La cara pública del evento: `/e/<slug>.json`. No lleva token. */
  publicoUrl: 'http://localhost:3000/e',
  /**
   * La DIRECCIÓN QUE SE COMPARTE del evento, la que abre una persona.
   *
   * En producción es la misma que `publicoUrl`: `admin_ws` sirve ahí el `index.html` de esta
   * app con las etiquetas Open Graph inyectadas. **En local no.** Aquí el backend no encuentra
   * ese index (`EVENTOS_INDEX` apunta al VPS) y cae en su HTML mínimo de respaldo: un título,
   * una frase y los cupos sobre fondo negro, sin cuadro, sin inscritos y sin patrocinadores.
   * Parece la página rota y no lo está — es el reemplazo para el crawler de WhatsApp.
   */
  portalUrl: 'http://localhost:4008/e',
  adminUrl: 'http://localhost:4002',
};
