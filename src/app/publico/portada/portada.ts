import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { DatePipe, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Meta, Title } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';

/** Un torneo de la vitrina, tal como lo da `GET /e/_/eventos.json`. */
export interface TorneoVitrina {
  slug: string;
  nombre: string;
  estado: string;
  estado_texto: string;
  juego: string | null;
  juego_clave: string | null;
  tipo_participante: string;
  presencia: string;
  ciudad: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  inscripcion_hasta: string | null;
  cupo_maximo: number | null;
  confirmados: number;
  organizador: string;
  descripcion: string | null;
  campeon: string | null;
}

interface Vitrina {
  eventos: TorneoVitrina[];
  cifras: { torneos: number; finalizados: number; jugadores: number; equipos: number };
}

/**
 * La portada de `eventos.escalapp.cloud` (2026-12-15).
 *
 * Hasta hoy la raíz del dominio era el panel del organizador: quien llegaba sin sesión acababa en
 * el login de EscalApp sin saber qué era esto. Ahora la raíz cuenta qué es EscalApp Eventos —una
 * plataforma de torneos gratuita y sin ánimo de lucro, a cambio solo del crédito— y lista los
 * torneos públicos con su estado. El panel sigue donde estaba (`/dashboard`).
 *
 * La lista la pide el NAVEGADOR: esta ruta se prerenderiza, y hornear los torneos en el build los
 * congelaría hasta el siguiente despliegue.
 */
@Component({
  selector: 'ev-portada',
  imports: [DatePipe],
  templateUrl: './portada.html',
  styleUrl: './portada.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Portada {
  private readonly http = inject(HttpClient);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly datos = signal<Vitrina | null>(null);
  readonly cargando = signal(true);
  readonly fallo = signal(false);
  readonly filtro = signal<'todos' | 'vivo' | 'proximos' | 'terminados'>('todos');

  readonly anio = new Date().getFullYear();
  readonly urlTorneo = (slug: string) => `/e/${slug}`;
  /** WhatsApp de EscalApp para quien quiera organizar: el mismo número del asistente comercial. */
  readonly whatsapp = 'https://wa.me/573180332988?text='
    + encodeURIComponent('Hola, quiero organizar un torneo en EscalApp Eventos.');

  readonly grupos = [
    { clave: 'todos' as const, texto: 'Todos' },
    { clave: 'vivo' as const, texto: 'En juego' },
    { clave: 'proximos' as const, texto: 'Próximos' },
    { clave: 'terminados' as const, texto: 'Finalizados' },
  ];

  readonly eventos = computed(() => this.datos()?.eventos ?? []);

  readonly conteo = computed(() => ({
    todos: this.eventos().length,
    vivo: this.eventos().filter((e) => this.grupo(e) === 'vivo').length,
    proximos: this.eventos().filter((e) => this.grupo(e) === 'proximos').length,
    terminados: this.eventos().filter((e) => this.grupo(e) === 'terminados').length,
  }));

  readonly visibles = computed(() => {
    const f = this.filtro();
    return f === 'todos' ? this.eventos() : this.eventos().filter((e) => this.grupo(e) === f);
  });

  readonly participantes = computed(() => {
    const c = this.datos()?.cifras;
    return c ? c.jugadores + c.equipos : 0;
  });

  readonly funciones = [
    { titulo: 'Página propia del torneo', texto: 'Con inscripción, cupos, reglas, premios y vista previa bonita al compartirla por WhatsApp.' },
    { titulo: 'Llaves y formatos', texto: 'Eliminación directa o doble, suizo, liga y fases encadenadas. El cuadro se arma solo.' },
    { titulo: 'Sorteo y draft de campeones', texto: 'Campeón al azar con re-roll para el 1v1 y sala de draft 5v5 en vivo para League of Legends.' },
    { titulo: 'Veto de mapas', texto: 'Para Valorant, en el orden de VCT, con agentes y rangos.' },
    { titulo: 'Resultados con evidencia', texto: 'Cada capitán reporta y su rival confirma. Los reclamos llegan con captura al organizador.' },
    { titulo: 'Patrocinadores a la vista', texto: 'Logos con enlace en la página del torneo y en las salas que se proyectan en el directo.' },
  ];

  constructor() {
    const t = inject(Title);
    const m = inject(Meta);
    t.setTitle('EscalApp Eventos · Torneos de eSports gratis');
    m.updateTag({
      name: 'description',
      content: 'Plataforma gratuita y sin ánimo de lucro para organizar torneos de eSports: '
        + 'inscripciones, llaves, sorteo de campeones, draft, veto de mapas y resultados en vivo.',
    });
    if (this.esNavegador) void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<{ success: boolean; data: Vitrina }>(`${environment.publicoUrl}/_/eventos.json`),
      );
      this.datos.set(res.data);
      this.fallo.set(false);
      // Con algo en juego, la portada abre en eso: es lo que la gente viene a mirar.
      if (res.data.eventos.some((e) => this.grupo(e) === 'vivo')) this.filtro.set('vivo');
    } catch {
      this.fallo.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Anclas a mano: con <base href="/"> un href="#x" navegaría a la raíz y no a la sección. */
  ir(id: string): void {
    if (!this.esNavegador) return;
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  grupo(e: TorneoVitrina): 'vivo' | 'proximos' | 'terminados' {
    if (e.estado === 'en_curso') return 'vivo';
    if (e.estado === 'finalizado') return 'terminados';
    return 'proximos';
  }

  sigla(e: TorneoVitrina): string {
    const j = e.juego || '';
    if (/league of legends/i.test(j)) return 'LoL';
    if (/valorant/i.test(j)) return 'VAL';
    return j ? j.slice(0, 3).toUpperCase() : 'EV';
  }

  tono(e: TorneoVitrina): string {
    if (/valorant/i.test(e.juego || '')) return 'val';
    if (/league of legends/i.test(e.juego || '')) return 'lol';
    return 'otro';
  }

  llenado(e: TorneoVitrina): number {
    return e.cupo_maximo ? Math.min(100, Math.round((e.confirmados / e.cupo_maximo) * 100)) : 0;
  }
}
