import { describe, expect, it } from 'vitest';

import type { FasePublica, PartidoPublico } from '../../core/services/evento-publico.service';
import {
  agendaDe, avatarDe, claveSerie, destinoDe, enJuego, huecoDe, letrasDeFase, piezasDePremio, premiosDe, rachaDe, nombrePuesto, premiosDeLista, textoDePremios, listaDesdeTexto } from './cuadro';

function partido(over: Partial<PartidoPublico>): PartidoPublico {
  return {
    ronda: 1, orden_en_ronda: 1, llave: null,
    nombre_a: null, nombre_b: null, origen_a: null, origen_b: null,
    marcador_a: 0, marcador_b: 0, mejor_de: 1,
    estado: 'pendiente', cerrado: false, ganador: null, programado_en: null, estacion: null,
    ...over,
  } as PartidoPublico;
}

function fase(partidos: PartidoPublico[], formato: FasePublica['formato'] = 'eliminacion_simple'): FasePublica {
  const rondas = new Map<string, PartidoPublico[]>();
  for (const p of partidos) {
    const k = `${p.ronda}|${p.llave || ''}`;
    rondas.set(k, [...(rondas.get(k) ?? []), p]);
  }
  return {
    orden: 1, nombre: 'Playoffs', formato, estado: 'en_curso', mejor_de: 1, tercer_puesto: true,
    total_rondas: 3, participantes: 8, desempates: [], clasificacion: [], podio: [],
    rondas: [...rondas.entries()].map(([k, ps]) => ({
      ronda: ps[0].ronda, llave: ps[0].llave, nombre: k, partidos: ps,
    })),
  } as unknown as FasePublica;
}

/** Cuadro de 8 con tercer puesto: 4 cuartos, 2 semis, final y bronce. */
const ocho = () => fase([
  partido({ ronda: 1, orden_en_ronda: 1 }), partido({ ronda: 1, orden_en_ronda: 2 }),
  partido({ ronda: 1, orden_en_ronda: 3 }), partido({ ronda: 1, orden_en_ronda: 4 }),
  partido({ ronda: 2, orden_en_ronda: 1 }), partido({ ronda: 2, orden_en_ronda: 2 }),
  partido({ ronda: 3, orden_en_ronda: 1 }),
  partido({ ronda: 3, orden_en_ronda: 2, llave: 'tercero' }),
]);

describe('letrasDeFase', () => {
  it('nombra las series por ronda y deja el tercer puesto al final', () => {
    const l = letrasDeFase(ocho());
    expect(l.get('1-1-')).toBe('A');
    expect(l.get('1-4-')).toBe('D');
    expect(l.get('2-2-')).toBe('F');
    expect(l.get('3-1-')).toBe('G');
    expect(l.get('3-2-tercero')).toBe('H');
  });

  it('no le da letra a un bye', () => {
    const f = fase([
      partido({ ronda: 1, orden_en_ronda: 1, estado: 'bye', cerrado: true }),
      partido({ ronda: 1, orden_en_ronda: 2 }),
    ]);
    const l = letrasDeFase(f);
    expect(l.has('1-1-')).toBe(false);
    expect(l.get('1-2-')).toBe('A');
  });
});

describe('destinoDe y huecoDe', () => {
  it('el ganador de un cuarto va a su semifinal y el perdedor no va a ningún sitio', () => {
    const f = ocho();
    expect(destinoDe(f, partido({ ronda: 1, orden_en_ronda: 3 }))).toEqual({ gana: '2-2-', pierde: null });
  });

  it('el perdedor de una semifinal va al tercer puesto', () => {
    const f = ocho();
    expect(destinoDe(f, partido({ ronda: 2, orden_en_ronda: 2 }))).toEqual({ gana: '3-1-', pierde: '3-2-tercero' });
  });

  it('la final y el tercer puesto no van a ningún sitio', () => {
    const f = ocho();
    expect(destinoDe(f, partido({ ronda: 3, orden_en_ronda: 1 }))).toEqual({ gana: null, pierde: null });
    expect(destinoDe(f, partido({ ronda: 3, orden_en_ronda: 2, llave: 'tercero' }))).toEqual({ gana: null, pierde: null });
  });

  it('el hueco dice de qué serie sale el nombre', () => {
    const f = ocho();
    const l = letrasDeFase(f);
    expect(huecoDe(f, partido({ ronda: 2, orden_en_ronda: 2 }), 'b', l)).toEqual({ que: 'Gan.', letra: 'D' });
    expect(huecoDe(f, partido({ ronda: 3, orden_en_ronda: 2, llave: 'tercero' }), 'a', l)).toEqual({ que: 'Perd.', letra: 'E' });
    expect(huecoDe(f, partido({ ronda: 1, orden_en_ronda: 1 }), 'a', l)).toBeNull();
  });

  it('en un suizo nadie va a ningún sitio', () => {
    const f = fase([partido({ ronda: 1 })], 'suizo');
    expect(destinoDe(f, partido({ ronda: 1 }))).toEqual({ gana: null, pierde: null });
  });

  it('claveSerie distingue el tercer puesto de la final', () => {
    expect(claveSerie({ ronda: 3, orden_en_ronda: 1, llave: null })).not.toBe(
      claveSerie({ ronda: 3, orden_en_ronda: 1, llave: 'tercero' }),
    );
  });
});

describe('rachaDe y enJuego', () => {
  const suizo = fase([
    partido({ ronda: 1, nombre_a: 'Ana', nombre_b: 'Beto', cerrado: true, estado: 'finalizado', ganador: 'a' }),
    partido({ ronda: 2, nombre_a: 'Carla', nombre_b: 'Ana', cerrado: true, estado: 'finalizado', ganador: 'a' }),
    partido({ ronda: 3, nombre_a: 'Ana', cerrado: true, estado: 'bye', ganador: 'a' }),
    partido({ ronda: 4, nombre_a: 'Ana', nombre_b: 'Dani', estado: 'en_juego' }),
  ], 'suizo');

  it('cuenta en orden, del más viejo al más nuevo, y se salta lo abierto', () => {
    expect(rachaDe(suizo, 'Ana')).toEqual(['v', 'd', 'b']);
    expect(rachaDe(suizo, 'Ana', 2)).toEqual(['d', 'b']);
    expect(rachaDe(suizo, 'Nadie')).toEqual([]);
  });

  it('sabe quién está jugando ahora', () => {
    expect([...enJuego([suizo])].sort()).toEqual(['Ana', 'Dani']);
  });
});

describe('agendaDe', () => {
  it('primero lo que se juega, después por hora; sin huecos ni byes', () => {
    const f = fase([
      partido({ ronda: 1, orden_en_ronda: 1, nombre_a: 'A', nombre_b: 'B', estado: 'programado', programado_en: '2026-12-12T20:00:00Z' }),
      partido({ ronda: 1, orden_en_ronda: 2, nombre_a: 'C', nombre_b: 'D', estado: 'en_juego', programado_en: '2026-12-12T21:00:00Z' }),
      partido({ ronda: 1, orden_en_ronda: 3, nombre_a: 'E', nombre_b: 'F', estado: 'finalizado', cerrado: true, ganador: 'a' }),
      partido({ ronda: 2, orden_en_ronda: 1, nombre_a: 'G' }),
      partido({ ronda: 1, orden_en_ronda: 4, nombre_a: 'H', estado: 'bye', cerrado: true }),
    ]);
    const { proximos, resultados } = agendaDe([f]);
    expect(proximos.map((s) => s.partido.nombre_a)).toEqual(['C', 'A']);
    expect(resultados.map((s) => s.partido.nombre_a)).toEqual(['E']);
  });
});

describe('premiosDe', () => {
  it('saca un podio de las líneas que empiezan por un puesto', () => {
    const r = premiosDe('Campeón: $800.000 y trofeo\n2.º puesto: $300.000\n3er lugar - Mouse gamer\nTodos: camiseta');
    expect(r.puestos).toEqual([
      { puesto: 1, titulo: 'Campeón', premio: '$800.000 y trofeo' },
      { puesto: 2, titulo: 'Subcampeón', premio: '$300.000' },
      { puesto: 3, titulo: 'Tercer puesto', premio: 'Mouse gamer' },
    ]);
    expect(r.ademas).toEqual(['Todos: camiseta']);
  });

  it('con texto suelto no inventa un podio', () => {
    expect(premiosDe('Trofeo y $1.200.000 para el campeón')).toEqual({ puestos: [], ademas: [] });
    expect(premiosDe(null)).toEqual({ puestos: [], ademas: [] });
  });

  it('acepta viñetas y un 1.º con punto', () => {
    expect(premiosDe('- 1.º puesto: Teclado').puestos[0]).toEqual({ puesto: 1, titulo: 'Campeón', premio: 'Teclado' });
  });
});

describe('avatarDe', () => {
  it('usa dos iniciales y quita la etiqueta del Riot ID', () => {
    expect(avatarDe('Zorro Azul#LAN').iniciales).toBe('ZA');
    expect(avatarDe('Kaiser#2077').iniciales).toBe('KA');
    expect(avatarDe('').iniciales).toBe('?');
  });

  it('el mismo nombre da siempre el mismo tono', () => {
    expect(avatarDe('Kaiser#2077').tono).toBe(avatarDe('Kaiser#2077').tono);
    expect(avatarDe('Kaiser').tono).toBeGreaterThanOrEqual(0);
    expect(avatarDe('Kaiser').tono).toBeLessThan(360);
  });
});

describe('piezasDePremio', () => {
  it('parte el premio en piezas y le pone a cada una su icono', () => {
    expect(piezasDePremio('$600.000 y una skin a elección')).toEqual([
      { tipo: 'dinero', texto: '$600.000' },
      { tipo: 'juego', texto: 'una skin a elección' },
    ]);
    expect(piezasDePremio('Mouse gamer + camiseta oficial, trofeo')).toEqual([
      { tipo: 'periferico', texto: 'Mouse gamer' },
      { tipo: 'ropa', texto: 'camiseta oficial' },
      { tipo: 'trofeo', texto: 'trofeo' },
    ]);
  });

  it('no corta un número con coma ni se inventa piezas', () => {
    expect(piezasDePremio('$1,500 USD')).toEqual([{ tipo: 'dinero', texto: '$1,500 USD' }]);
    expect(piezasDePremio('Una sorpresa')).toEqual([{ tipo: 'regalo', texto: 'Una sorpresa' }]);
    expect(piezasDePremio('')).toEqual([]);
    expect(piezasDePremio(null)).toEqual([]);
  });
});


describe('premios estructurados', () => {
  it('nombra los puestos en los dos estilos', () => {
    expect([1, 2, 3, 5].map((n) => nombrePuesto(n, 'campeon')))
      .toEqual(['Campeón', 'Subcampeón', 'Tercer lugar', '5.º lugar']);
    expect([1, 2, 3, 4].map((n) => nombrePuesto(n, 'puesto')))
      .toEqual(['1.er puesto', '2.º puesto', '3.er puesto', '4.º puesto']);
  });

  it('separa puestos y especiales, y los pasa a texto', () => {
    const lista = [
      { puesto: 2, titulo: null, premio: '$150.000' },
      { puesto: null, titulo: 'MVP', premio: 'Skin' },
      { puesto: 1, titulo: null, premio: '$300.000' },
    ];
    const r = premiosDeLista(lista, 'puesto');
    expect(r.puestos.map((p) => p.titulo)).toEqual(['1.er puesto', '2.º puesto']);
    expect(r.ademas).toEqual(['MVP: Skin']);
    expect(textoDePremios(lista)).toBe('Campeón: $300.000\nSubcampeón: $150.000\nMVP: Skin');
  });

  it('convierte el texto libre de antes en filas', () => {
    expect(listaDesdeTexto('Campeón: $300.000\nTodos: rol en Discord')).toEqual([
      { puesto: 1, titulo: null, premio: '$300.000' },
      { puesto: null, titulo: 'Todos', premio: 'rol en Discord' },
    ]);
  });
});
