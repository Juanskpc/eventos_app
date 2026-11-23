/* Copa Nocturna , lo vivo de la página y la capa de movimiento.
 *
 * Nada de aquí es necesario para leer la página: sin JavaScript los cupos, la
 * cuenta atrás y el puesto libre siguen escritos en el HTML con valores ciertos,
 * y todas las secciones se ven. Esto solo los mantiene al día y los anima.
 */
(() => {
  'use strict';

  const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Lo vivo: la cuenta atrás al cierre de inscripciones ──────────────────
  //
  // El cupo es el drama del torneo: se llena o no se juega. Por eso la cifra y
  // el reloj están en la portada y no escondidos en una sección de detalles.
  const cuenta = document.getElementById('cuenta');
  if (cuenta) {
    const cierre = new Date(cuenta.getAttribute('datetime'));
    const pinta = () => {
      const falta = cierre - new Date();
      if (falta <= 0) { cuenta.textContent = 'las inscripciones ya cerraron'; return false; }
      const d = Math.floor(falta / 86400000);
      const h = Math.floor(falta / 3600000) % 24;
      const m = Math.floor(falta / 60000) % 60;
      const s = Math.floor(falta / 1000) % 60;
      cuenta.textContent = d > 0
        ? `${d} ${d === 1 ? 'día' : 'días'} ${h} h ${m} min`
        : `${h} h ${m} min ${String(s).padStart(2, '0')} s`;
      return true;
    };
    if (pinta()) setInterval(pinta, 1000);
  }

  // ── Entradas por sección ────────────────────────────────────────────────
  //
  // Se marcan aquí y no en el HTML: si el script no corre, nada queda oculto.
  if (!quieto && 'IntersectionObserver' in window) {
    const partes = [];
    document.querySelectorAll(
      '.portada__titulo, .portada__pie, .cupo, .escalera__l, .intro__nota, .intro__fotos img,'
      + '.cifras__titulo, .ficha, .banda__pie, .inscritos__titulo, .inscritos__nota, .fila,'
      + '.paso, .tarjeta, .banda-p h3, .banda-p p, .banda-p--titulo h2,'
      + '.cierre__arriba, .cierre__centro, .cierre__nota, .cierre__abajo, .bloques__l, .pie__rejilla'
    ).forEach((el) => { el.classList.add('sube'); partes.push(el); });

    const ojo = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => {
        if (!e.isIntersecting) return;
        const hermanos = [...e.target.parentElement.children].filter((n) => n.classList.contains('sube'));
        const i = Math.max(0, hermanos.indexOf(e.target));
        e.target.style.setProperty('--retraso', `${Math.min(i, 8) * 75}ms`);
        e.target.classList.add('visible');
        ojo.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });

    partes.forEach((el) => ojo.observe(el));
  }

  // ── La barra fija toma la tinta del capítulo que tiene debajo ────────────
  //
  // El gesto grande de esta dirección es que el campo de color cambia en el
  // borde exacto de cada sección. El fondo NO se recolorea desde el observador
  // ,un párrafo partido entre dos colores se lee como una página rota,: los
  // campos son secciones de verdad y lo único que cambia aquí es la barra.
  const barra = document.getElementById('barra');
  const portada = document.getElementById('portada');
  if (barra && portada && 'IntersectionObserver' in window) {
    const tintaDe = (el) => {
      if (el.classList.contains('intro') || el.classList.contains('pie')
        || el.classList.contains('banda-p--titulo')) return 'oscura';
      if (el.classList.contains('como')) return 'papel';
      return 'clara';
    };

    new IntersectionObserver(([e]) => {
      const fuera = !e.isIntersecting;
      if (fuera && barra.hidden) { barra.hidden = false; barra.classList.add('entra'); }
      if (!fuera) { barra.hidden = true; barra.classList.remove('entra'); }
    }, { threshold: 0, rootMargin: '-72px 0px 0px 0px' }).observe(portada);

    // Una franja de 56px justo bajo la barra: el capítulo que la cruza es el que
    // manda. Así la barra cambia de tinta exactamente en el borde de la sección.
    const vigia = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => {
        if (e.isIntersecting) barra.dataset.tinta = tintaDe(e.target);
      });
    }, { rootMargin: '-56px 0px -92% 0px', threshold: 0 });

    document.querySelectorAll('.capitulo').forEach((c) => vigia.observe(c));
  }

  // ── La foto de la portada deriva despacio con el scroll ─────────────────
  // Es la imagen en movimiento de la página; transform solamente.
  const foto = document.getElementById('foto-portada');
  if (foto && !quieto) {
    let pedido = false;
    const mueve = () => {
      pedido = false;
      const y = Math.min(window.scrollY, window.innerHeight);
      foto.style.transform = `translate3d(0, ${y * -0.08}px, 0) scale(${1 + y / 14000})`;
    };
    addEventListener('scroll', () => {
      if (pedido) return;
      pedido = true;
      requestAnimationFrame(mueve);
    }, { passive: true });
    mueve();
  }
})();
