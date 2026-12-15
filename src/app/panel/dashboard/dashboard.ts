import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';

import { AuthService } from '../../core/services/auth.service';
import { EventoApiService, EventoResumen, Modalidad } from '../../core/services/evento-api.service';
import { environment } from '../../../environments/environment';

/**
 * «Eventos»: la lista del organizador y el sitio donde se crean.
 *
 * No hay dashboard de KPIs y es a propósito: un organizador tiene dos o tres eventos al año, y una
 * fila de cifras agregadas sobre eso es relleno. Lo que de verdad quiere saber al entrar es
 * cuántos se han inscrito y si ya puede publicar.
 */
@Component({
  selector: 'ev-panel-dashboard',
  imports: [DatePipe, FormsModule, RouterLink, LucideAngularModule],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelDashboard {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EventoApiService);
  private readonly router = inject(Router);

  readonly eventos = signal<EventoResumen[]>([]);
  readonly modalidades = signal<Modalidad[]>([]);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);

  readonly creando = signal(false);

  /** El filtro del tablero (2026-12-15): con 30 eventos, encontrar el que está en juego era scroll. */
  readonly filtro = signal<string>('todos');
  readonly busqueda = signal('');

  /** Grupos del filtro, en el orden del ciclo. Cada uno junta los estados que se ven igual. */
  readonly grupos: { clave: string; texto: string; estados: string[] }[] = [
    { clave: 'todos', texto: 'Todos', estados: [] },
    { clave: 'vivo', texto: 'En curso', estados: ['en_curso'] },
    { clave: 'inscripciones', texto: 'Inscripciones', estados: ['publicado', 'inscripcion_abierta', 'inscripcion_cerrada'] },
    { clave: 'borrador', texto: 'Borradores', estados: ['borrador'] },
    { clave: 'terminados', texto: 'Terminados', estados: ['finalizado', 'cancelado', 'archivado'] },
  ];

  readonly conteo = computed(() => {
    const out: Record<string, number> = {};
    for (const g of this.grupos) {
      out[g.clave] = g.estados.length
        ? this.eventos().filter((e) => g.estados.includes(e.estado)).length
        : this.eventos().length;
    }
    return out;
  });

  readonly visibles = computed(() => {
    const g = this.grupos.find((x) => x.clave === this.filtro());
    const q = this.busqueda().trim().toLowerCase();
    return this.eventos().filter((e) =>
      (!g || !g.estados.length || g.estados.includes(e.estado))
      && (!q || e.nombre.toLowerCase().includes(q) || (e.juego || e.juego_otro || '').toLowerCase().includes(q)));
  });

  /** Sigla del juego para la placa de la tarjeta. */
  sigla(ev: EventoResumen): string {
    const j = (ev.juego || ev.juego_otro || '').trim();
    if (!j) return 'EV';
    if (/league of legends/i.test(j)) return 'LoL';
    if (/valorant/i.test(j)) return 'VAL';
    const palabras = j.split(/\s+/).filter(Boolean);
    return palabras.length > 1 ? palabras.slice(0, 3).map((w) => w[0]).join('').toUpperCase() : j.slice(0, 3).toUpperCase();
  }

  /** Tono de la placa por juego: rojo para Valorant, dorado para LoL, lima para el resto. */
  tono(ev: EventoResumen): string {
    const j = ev.juego || ev.juego_otro || '';
    if (/valorant/i.test(j)) return 'val';
    if (/league of legends/i.test(j)) return 'lol';
    return 'otro';
  }
  readonly nombreNuevo = signal('');
  readonly modalidadNueva = signal('TORNEO');

  readonly puedeCrear = computed(() => this.auth.puedeHacer('eventos_crear'));
  /** El enlace a Participantes solo se pinta si el rol tiene esa vista: si no, sería una pared. */
  readonly puedeVerParticipantes = computed(() => this.auth.puedeVer('/participantes'));
  readonly negocio = this.auth.negocio;
  readonly urlPublica = (slug: string) => `${environment.portalUrl}/${slug}`;

  constructor() {
    void this.cargar();
  }

  private idNegocio(): number | null {
    return this.auth.negocio()?.id_negocio ?? null;
  }

  async cargar(): Promise<void> {
    const id = this.idNegocio();
    if (!id) {
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    try {
      const [eventos, catalogo] = await Promise.all([this.api.listar(id), this.api.catalogo()]);
      this.eventos.set(eventos);
      this.modalidades.set(catalogo.modalidades);
      this.error.set(null);
    } catch {
      this.error.set('No pudimos cargar tus eventos.');
    } finally {
      this.cargando.set(false);
    }
  }

  async crear(): Promise<void> {
    const id = this.idNegocio();
    const nombre = this.nombreNuevo().trim();
    if (!id || nombre.length < 3) return;
    try {
      const creado = await this.api.crear(id, this.modalidadNueva(), nombre);
      this.nombreNuevo.set('');
      this.creando.set(false);
      // Se entra directo a la ficha: un evento recién creado solo tiene nombre y modalidad, y lo
      // siguiente que hay que hacer —siempre— es ponerle fecha y sitio. Devolver a la lista
      // obligaría a buscar lo que se acaba de crear para seguir escribiéndolo.
      await this.router.navigate(['/dashboard', creado.id_evento]);
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos crear el evento.'));
    }
  }

  /**
   * Publicar, abrir inscripciones, cerrar…
   *
   * Si el backend dice que faltan datos, **se enseña exactamente lo que falta**: viene en
   * `data.falta` justo para eso. Un «no se pudo publicar» a secas deja al organizador buscando.
   */
  async mover(evento: EventoResumen, estado: string): Promise<void> {
    const id = this.idNegocio();
    if (!id) return;
    try {
      await this.api.cambiarEstado(evento.id_evento, id, estado);
      this.error.set(null);
      await this.cargar();
    } catch (err: unknown) {
      this.error.set(this.mensaje(err, 'No pudimos cambiar el estado del evento.'));
    }
  }

  private mensaje(err: unknown, porDefecto: string): string {
    const e = err as { error?: { message?: string; data?: { falta?: string[] } } };
    const falta = e?.error?.data?.falta;
    if (falta?.length) return `Falta ${falta.join(', ')}.`;
    return e?.error?.message || porDefecto;
  }

  /** El siguiente paso natural del ciclo de vida, para no obligar a conocer la máquina entera. */
  siguiente(estado: string): { estado: string; texto: string } | null {
    const mapa: Record<string, { estado: string; texto: string }> = {
      borrador: { estado: 'publicado', texto: 'Publicar' },
      publicado: { estado: 'inscripcion_abierta', texto: 'Abrir inscripciones' },
      inscripcion_abierta: { estado: 'inscripcion_cerrada', texto: 'Cerrar inscripciones' },
      inscripcion_cerrada: { estado: 'en_curso', texto: 'Empezar' },
      // En curso NO hay «siguiente paso» de estado: lo siguiente es jugar, en Competición. Un
      // «Finalizar» aquí, a un clic de la lista, terminaba torneos sin jugarlos (2026-12-11).
    };
    return mapa[estado] ?? null;
  }

  /**
   * Cuánto del cupo está ocupado, en por ciento.
   *
   * Se topa en 100 a propósito: con lista de espera, `confirmados` puede pasar del cupo si el
   * organizador admite a alguien de más, y una barra que se sale del carril se lee como un error
   * de la pantalla, no como un cupo rebasado. El número de al lado sí dice la verdad entera.
   */
  llenado(ev: EventoResumen): number {
    if (!ev.cupo_maximo) return 0;
    return Math.min(100, Math.round((ev.confirmados / ev.cupo_maximo) * 100));
  }

  lleno(ev: EventoResumen): boolean {
    return Boolean(ev.cupo_maximo) && ev.confirmados >= (ev.cupo_maximo ?? 0);
  }

  etiqueta(estado: string): string {
    const mapa: Record<string, string> = {
      borrador: 'Borrador',
      publicado: 'Publicado',
      inscripcion_abierta: 'Inscripciones abiertas',
      inscripcion_cerrada: 'Inscripciones cerradas',
      en_curso: 'En curso',
      finalizado: 'Finalizado',
      cancelado: 'Cancelado',
      archivado: 'Archivado',
    };
    return mapa[estado] ?? estado;
  }
}
