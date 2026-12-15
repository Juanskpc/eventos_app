import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject,
  signal, viewChild,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import {
  AnuncioPanel, EventoApiService, EventoResumen, PaginaPanel, PatrocinadorPanel,
} from '../../core/services/evento-api.service';
import { environment } from '../../../environments/environment';
import { DatosCartel, FORMATOS, FormatoCartel, dibujarCartel, nombreArchivo } from './cartel';

/**
 * «Página pública»: lo que el organizador publica de su evento.
 *
 * Tres cosas que hasta hoy no tenían dónde hacerse, y una de ellas no existía:
 *
 * · **Los avisos** y **los patrocinadores**. Las dos tablas estaban desde la primera migración y
 *   el portal las pintaba; lo que faltaba era escribirlas. El evento de demostración las tenía
 *   porque alguien les hizo un `INSERT` a mano.
 * · **El cartel**, que es nuevo. Un torneo se difunde por WhatsApp con una imagen, no con una
 *   URL pelada, y el objetivo de empresa de todo este módulo es la difusión.
 *
 * ## Lo que esta vista NO hace, a propósito
 *
 * **El aspecto —plantilla, colores, portada, logo— sigue en la ficha del evento.** Son columnas de
 * `evento` y allí se guardan con el mismo botón que el resto; traerlas aquí sería un segundo
 * camino de escritura para las mismas columnas, y el día que los dos no coincidan gana el último
 * que guardó. Lo que hay aquí es un enlace a la ficha y el cartel, que **lee** esos colores.
 */
@Component({
  selector: 'ev-panel-pagina',
  imports: [DatePipe, FormsModule, NgTemplateOutlet],
  templateUrl: './pagina.html',
  styleUrl: './pagina.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelPagina implements AfterViewInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EventoApiService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly eventos = signal<EventoResumen[]>([]);
  readonly idEvento = signal<number | null>(null);
  readonly pagina = signal<PaginaPanel | null>(null);

  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly avisos = signal<string[]>([]);

  readonly puedeEditar = computed(() => this.auth.puedeHacer('pagina_publicar'));
  readonly evento = computed(() => this.pagina()?.evento ?? null);
  readonly anuncios = computed(() => this.pagina()?.anuncios ?? []);

  /** La dirección que se comparte. `portalUrl` ya termina en `/e`. */
  readonly url = computed(() => {
    const e = this.evento();
    return e ? `${environment.portalUrl}/${e.slug}` : '';
  });

  /** La misma sin protocolo: es la que va en el cartel y la que alguien teclea desde una foto. */
  readonly urlCorta = computed(() => this.url().replace(/^https?:\/\//, ''));

  readonly copiado = signal(false);

  constructor() {
    void this.arrancar();
  }

  private idNegocio(): number | null {
    return this.auth.negocio()?.id_negocio ?? null;
  }

  private async arrancar(): Promise<void> {
    const id = this.idNegocio();
    if (!id) { this.cargando.set(false); return; }
    try {
      const eventos = await this.api.listar(id);
      this.eventos.set(eventos);

      const pedido = Number(this.ruta.snapshot.queryParamMap.get('evento')) || null;
      const existe = eventos.some((e) => e.id_evento === pedido);
      const elegido = existe ? pedido : this.masRelevante(eventos);

      if (elegido) await this.elegirEvento(elegido, { sinNavegar: existe });
      else this.cargando.set(false);
    } catch {
      this.error.set('No pudimos cargar tus eventos.');
      this.cargando.set(false);
    }
  }

  /**
   * Con qué evento abrir: el que se está difundiendo.
   *
   * Aquí el orden es distinto del de Participantes, y tiene motivo. La página se trabaja **antes**
   * de abrir inscripciones —primero el cartel, después la gente—, así que un borrador pesa más
   * que un torneo en curso, que ya no necesita cartel.
   */
  private masRelevante(eventos: EventoResumen[]): number | null {
    const prioridad = ['publicado', 'inscripcion_abierta', 'borrador', 'inscripcion_cerrada'];
    for (const estado of prioridad) {
      const hallado = eventos.find((e) => e.estado === estado);
      if (hallado) return hallado.id_evento;
    }
    return eventos[0]?.id_evento ?? null;
  }

  async cambiarEvento(valor: string): Promise<void> {
    const id = Number(valor);
    if (Number.isFinite(id) && id > 0) await this.elegirEvento(id);
  }

  async elegirEvento(idEvento: number, { sinNavegar = false } = {}): Promise<void> {
    this.idEvento.set(idEvento);
    this.cerrarAnuncio();
    this.avisos.set([]);
    if (!sinNavegar) {
      await this.router.navigate([], {
        relativeTo: this.ruta, queryParams: { evento: idEvento }, replaceUrl: true,
      });
    }
    await this.cargar();
  }

  async cargar(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.cargando.set(true);
    try {
      const data = await this.api.pagina(idEvento, idNegocio);
      this.pagina.set(data);
      this.patrocinadores.set(data.patrocinadores.map((p) => ({ ...p })));
      this.patrocinadoresOriginales.set(JSON.stringify(data.patrocinadores));
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cargar la página del evento.'));
    } finally {
      this.cargando.set(false);
    }
  }

  async copiarEnlace(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.url());
      this.copiado.set(true);
    } catch { this.copiado.set(false); }
  }

  // ── El cartel ──────────────────────────────────────────────────────────────
  //
  // Se dibuja en un canvas del navegador del organizador: ver `cartel.ts` para por qué no en el
  // servidor. La vista previa y la descarga usan **el mismo dibujo**, así que lo que se baja es
  // exactamente lo que se vio.

  readonly formatos = FORMATOS;
  readonly formato = signal<FormatoCartel>(FORMATOS[0]);
  private readonly lienzo = viewChild<ElementRef<HTMLCanvasElement>>('lienzo');

  readonly datosCartel = computed<DatosCartel | null>(() => {
    const p = this.pagina();
    if (!p) return null;
    const e = p.evento;
    return {
      nombre: e.nombre,
      juego: null,
      cuando: this.cuandoTexto(),
      donde: this.dondeTexto(),
      cupos: this.cuposTexto(),
      premios: e.premios,
      organizador: this.auth.negocio()?.nombre ?? '',
      url: this.urlCorta(),
      plantilla: e.plantilla,
      colorPrimario: e.color_primario,
      colorAcento: e.color_acento,
    };
  });

  constructorEfecto = effect(() => {
    // Redibuja cuando cambia el evento o el formato. Leer las dos señales aquí es lo que ata el
    // canvas —que no es parte del DOM declarativo— al estado del componente.
    this.datosCartel();
    this.formato();
    queueMicrotask(() => this.pintar());
  });

  ngAfterViewInit(): void { this.pintar(); }

  private pintar(): void {
    const canvas = this.lienzo()?.nativeElement;
    const datos = this.datosCartel();
    if (!canvas || !datos) return;
    dibujarCartel(canvas, this.formato(), datos);
  }

  elegirFormato(f: FormatoCartel): void { this.formato.set(f); }

  descargarCartel(): void {
    const canvas = this.lienzo()?.nativeElement;
    const e = this.evento();
    if (!canvas || !e) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = nombreArchivo(e.slug, this.formato());
    a.click();
  }

  private cuandoTexto(): string | null {
    const e = this.evento();
    if (!e?.fecha_inicio) return null;
    const d = new Date(e.fecha_inicio);
    if (Number.isNaN(d.getTime())) return null;
    // La zona del evento, como en todo el portal: el backend manda un instante.
    const texto = new Intl.DateTimeFormat('es-CO', {
      weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
      timeZone: 'America/Bogota',
    }).format(d);
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  private dondeTexto(): string | null {
    const e = this.evento();
    if (!e) return null;
    if (e.presencia === 'virtual') return 'En línea';
    return [e.lugar, e.ciudad].filter(Boolean).join(', ') || null;
  }

  private cuposTexto(): string | null {
    const p = this.pagina();
    if (!p) return null;
    const max = p.evento.cupo_maximo;
    const dentro = p.cupos.confirmados;
    const equipos = p.evento.tipo_participante === 'equipo';
    if (max === null) return dentro ? `${dentro} ${equipos ? 'equipos' : 'inscritos'}` : null;
    const libres = Math.max(0, max - dentro);
    if (libres === 0) return 'Cupos agotados';
    return `Quedan ${libres} de ${max} ${equipos ? 'cupos de equipo' : 'cupos'}`;
  }

  // ── Avisos ─────────────────────────────────────────────────────────────────

  readonly editando = signal<number | 'nuevo' | null>(null);
  readonly titulo = signal('');
  readonly cuerpo = signal('');
  readonly fijado = signal(false);

  abrirAnuncio(a: AnuncioPanel | null): void {
    this.editando.set(a ? a.id_anuncio : 'nuevo');
    this.titulo.set(a?.titulo ?? '');
    this.cuerpo.set(a?.cuerpo ?? '');
    this.fijado.set(a?.fijado ?? false);
    this.avisos.set([]);
  }

  cerrarAnuncio(): void { this.editando.set(null); }

  async guardarAnuncio(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    const cual = this.editando();
    if (!idNegocio || !idEvento || cual === null) return;

    const datos = {
      titulo: this.titulo().trim(),
      cuerpo: this.cuerpo().trim() || null,
      fijado: this.fijado(),
    };
    if (datos.titulo.length < 3) {
      this.error.set('El aviso necesita un título.');
      return;
    }

    this.guardando.set(true);
    try {
      if (cual === 'nuevo') {
        const r = await this.api.crearAnuncio(idEvento, idNegocio, datos);
        this.avisos.set(r.avisos ?? []);
      } else {
        await this.api.actualizarAnuncio(idEvento, idNegocio, cual, datos);
      }
      this.cerrarAnuncio();
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos guardar el aviso.'));
    } finally {
      this.guardando.set(false);
    }
  }

  async borrarAnuncio(a: AnuncioPanel): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.guardando.set(true);
    try {
      await this.api.eliminarAnuncio(idEvento, idNegocio, a.id_anuncio);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos borrar el aviso.'));
    } finally {
      this.guardando.set(false);
    }
  }

  // ── Patrocinadores ─────────────────────────────────────────────────────────
  //
  // Lista entera, como el formulario de inscripción: se edita arrastrando y se guarda de una vez.

  readonly patrocinadores = signal<PatrocinadorPanel[]>([]);
  private readonly patrocinadoresOriginales = signal('[]');
  readonly patrocinadoresSucios = computed(
    () => JSON.stringify(this.patrocinadores()) !== this.patrocinadoresOriginales(),
  );

  /**
   * Los niveles, de mayor a menor importancia (2026-12-15). Antes era texto libre y el orden lo
   * decidía solo la lista; ahora el nivel ordena y las flechas desempatan dentro del mismo nivel.
   * «Principal» es único: es el que sale como «Presentado por» en las salas y la página.
   */
  readonly niveles = [
    { valor: 'Principal', texto: 'Principal · presenta el torneo' },
    { valor: 'Oro', texto: 'Oro' },
    { valor: 'Plata', texto: 'Plata' },
    { valor: 'Aliado', texto: 'Aliado' },
    { valor: 'En especie', texto: 'En especie · producto o bono' },
  ];

  /** Posición del nivel en la escala; lo desconocido (texto libre de antes) va al final. */
  rango(nivel: string | null): number {
    const i = this.niveles.findIndex((n) => n.valor.toLowerCase() === (nivel ?? '').trim().toLowerCase());
    return i < 0 ? this.niveles.length : i;
  }

  /** Un nivel guardado como texto libre antes del select: se ofrece tal cual para no perderlo. */
  nivelLibre(nivel: string | null): boolean {
    return !!nivel && this.rango(nivel) === this.niveles.length;
  }

  /** El valor de la opción que representa un nivel guardado (insensible a mayúsculas). */
  valorNivel(nivel: string | null): string {
    const r = this.rango(nivel);
    return r < this.niveles.length ? this.niveles[r].valor : (nivel ?? '');
  }

  cambiarNivel(i: number, nivel: string | null, control?: HTMLSelectElement): void {
    this.patrocinadores.update((l) => {
      // Solo hay un principal: si otro lo era, baja a Oro.
      const lista = l.map((p, j) => {
        if (j === i) return { ...p, nivel };
        if (nivel === 'Principal' && this.rango(p.nivel) === 0) return { ...p, nivel: 'Oro' };
        return p;
      });
      // Orden estable por importancia: dentro del mismo nivel se respeta el orden manual.
      return lista
        .map((p, j) => ({ p, j }))
        .sort((a, b) => this.rango(a.p.nivel) - this.rango(b.p.nivel) || a.j - b.j)
        .map((x) => x.p);
    });
    // Las filas van por posición: tras reordenar, el <select> que se tocó a mano seguiría
    // mostrando lo elegido aunque en esa fila ahora haya otro patrocinador. Se resincroniza.
    if (control) control.value = this.valorNivel(this.patrocinadores()[i]?.nivel ?? null);
  }

  anadirPatrocinador(): void {
    this.patrocinadores.update((l) => [
      ...l, { nombre: '', logo_url: null, enlace_url: null, nivel: null },
    ]);
  }

  quitarPatrocinador(i: number): void {
    this.patrocinadores.update((l) => l.filter((_, j) => j !== i));
  }

  /** Las flechas mueven dentro del MISMO nivel: entre niveles manda la importancia. */
  puedeMover(i: number, salto: number): boolean {
    const l = this.patrocinadores();
    const destino = i + salto;
    return destino >= 0 && destino < l.length && this.rango(l[i].nivel) === this.rango(l[destino].nivel);
  }

  moverPatrocinador(i: number, salto: number): void {
    if (!this.puedeMover(i, salto)) return;
    this.patrocinadores.update((l) => {
      const destino = i + salto;
      if (destino < 0 || destino >= l.length) return l;
      const copia = [...l];
      [copia[i], copia[destino]] = [copia[destino], copia[i]];
      return copia;
    });
  }

  editarPatrocinador<K extends keyof PatrocinadorPanel>(
    i: number, clave: K, valor: PatrocinadorPanel[K],
  ): void {
    this.patrocinadores.update((l) => l.map((p, j) => (j === i ? { ...p, [clave]: valor } : p)));
  }

  async guardarPatrocinadores(): Promise<void> {
    const idNegocio = this.idNegocio();
    const idEvento = this.idEvento();
    if (!idNegocio || !idEvento) return;
    this.guardando.set(true);
    try {
      const data = await this.api.guardarPatrocinadores(
        idEvento, idNegocio, this.patrocinadores(),
      );
      this.pagina.set(data);
      this.patrocinadores.set(data.patrocinadores.map((p) => ({ ...p })));
      this.patrocinadoresOriginales.set(JSON.stringify(data.patrocinadores));
      this.error.set(null);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos guardar los patrocinadores.'));
    } finally {
      this.guardando.set(false);
    }
  }

  private mensaje(err: unknown, porDefecto: string): string {
    const e = err as { error?: { message?: string } };
    return e?.error?.message || porDefecto;
  }
}
