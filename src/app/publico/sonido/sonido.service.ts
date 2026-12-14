import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

const CLAVE = 'eventos_sonido';

/**
 * Los sonidos de las salas de draft y de sorteo (2026-12-14). Todo sintetizado con Web Audio:
 * sin archivos que descargar ni licencias de terceros, y cada sonido es una función.
 *
 * El navegador no deja sonar nada hasta el primer toque de la persona, así que el contexto se
 * crea —o se reanuda— en ese primer toque. Se puede apagar (botón de la cabecera) y la elección
 * se recuerda en este equipo.
 */
@Injectable({ providedIn: 'root' })
export class SonidoService {
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));
  private ctx: AudioContext | null = null;
  private maestro: GainNode | null = null;
  private ambiente: { parar: () => void } | null = null;
  private quiereAmbiente = false;

  readonly encendido = signal(true);

  constructor() {
    if (!this.esNavegador) return;
    this.encendido.set(localStorage.getItem(CLAVE) !== '0');
    const desbloquear = () => {
      void this.contexto()?.resume().then(() => {
        if (this.quiereAmbiente) this.arrancarAmbiente();
      });
    };
    window.addEventListener('pointerdown', desbloquear, { once: true, capture: true });
    window.addEventListener('keydown', desbloquear, { once: true, capture: true });
  }

  alternar(): void {
    const v = !this.encendido();
    this.encendido.set(v);
    localStorage.setItem(CLAVE, v ? '1' : '0');
    if (!v) this.detenerAmbiente(false);
    else if (this.quiereAmbiente) this.arrancarAmbiente();
  }

  private contexto(): AudioContext | null {
    if (!this.esNavegador) return null;
    if (!this.ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      this.ctx = new C();
      this.maestro = this.ctx.createGain();
      this.maestro.gain.value = 0.6;
      this.maestro.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Listo para sonar: hay contexto, está encendido y la persona ya tocó la página. */
  private listo(): AudioContext | null {
    if (!this.encendido() || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tono(c: AudioContext, op: { f: number; f2?: number; tipo?: OscillatorType; desde?: number; dura?: number; vol?: number; ataque?: number }) {
    const { f, tipo = 'sine', desde = 0, dura = 0.2, vol = 0.2, ataque = 0.005 } = op;
    const f2 = op.f2 ?? f;
    const t = c.currentTime + desde;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(f, t);
    if (f2 !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dura);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    o.connect(g).connect(this.maestro!);
    o.start(t);
    o.stop(t + dura + 0.05);
  }

  private ruido(c: AudioContext, op: { desde?: number; dura?: number; vol?: number; filtro?: BiquadFilterType; f?: number; f2?: number }) {
    const { desde = 0, dura = 0.3, vol = 0.15, filtro = 'lowpass', f = 800 } = op;
    const f2 = op.f2 ?? f;
    const t = c.currentTime + desde;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dura), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource();
    s.buffer = buf;
    const bq = c.createBiquadFilter();
    bq.type = filtro;
    bq.frequency.setValueAtTime(f, t);
    if (f2 !== f) bq.frequency.exponentialRampToValueAtTime(f2, t + dura);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    s.connect(bq).connect(g).connect(this.maestro!);
    s.start(t);
  }

  /** Un «tic» de la ruleta. */
  tic(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 1700 + Math.random() * 300, tipo: 'square', dura: 0.03, vol: 0.05 });
  }

  /** Un campeón bloqueado: golpe grave y metálico. */
  bloqueo(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 140, f2: 45, dura: 0.45, vol: 0.5 });
    this.tono(c, { f: 260, f2: 180, tipo: 'square', dura: 0.12, vol: 0.08 });
    this.ruido(c, { dura: 0.25, vol: 0.25, f: 1200, f2: 200 });
  }

  /** Un campeón elegido: subida brillante y acorde. */
  eleccion(): void {
    const c = this.listo(); if (!c) return;
    this.ruido(c, { dura: 0.35, vol: 0.08, filtro: 'bandpass', f: 600, f2: 5000 });
    [659.25, 987.77, 1318.5].forEach((f, i) => this.tono(c, { f, tipo: 'triangle', desde: 0.12 + i * 0.06, dura: 0.7, vol: 0.12 }));
    this.tono(c, { f: 110, f2: 70, desde: 0.12, dura: 0.4, vol: 0.3 });
  }

  /** El campeón del sorteo cae: golpe y brillo. */
  revelar(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 120, f2: 40, dura: 0.6, vol: 0.55 });
    this.ruido(c, { dura: 0.4, vol: 0.18, filtro: 'highpass', f: 3000, f2: 8000 });
    [523.25, 783.99, 1046.5].forEach((f) => this.tono(c, { f, tipo: 'triangle', desde: 0.04, dura: 1.1, vol: 0.09 }));
  }

  /** Te toca: dos notas cortas. */
  turno(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 880, tipo: 'triangle', dura: 0.15, vol: 0.12 });
    this.tono(c, { f: 1320, tipo: 'triangle', desde: 0.12, dura: 0.25, vol: 0.12 });
  }

  /** Fondo de la sala: un zumbido grave que respira. Suena mientras la sala esté abierta. */
  ambienteSi(activo: boolean): void {
    this.quiereAmbiente = activo;
    if (activo) this.arrancarAmbiente();
    else this.detenerAmbiente(true);
  }

  private arrancarAmbiente(): void {
    if (this.ambiente) return;
    const c = this.listo(); if (!c) return;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 2.5);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 6;
    const lfo = c.createOscillator();
    const lfoG = c.createGain();
    lfo.frequency.value = 0.08;
    lfoG.gain.value = 220;
    lfo.connect(lfoG).connect(lp.frequency);
    const oscs = [55, 55.4, 82.4, 110.2].map((f, i) => {
      const o = c.createOscillator();
      o.type = i < 2 ? 'sawtooth' : 'triangle';
      o.frequency.value = f;
      o.connect(lp);
      o.start();
      return o;
    });
    lp.connect(g).connect(this.maestro!);
    lfo.start();
    this.ambiente = {
      parar: () => {
        const t = c.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
        [...oscs, lfo].forEach((o) => o.stop(t + 1.3));
      },
    };
  }

  private detenerAmbiente(olvidar: boolean): void {
    this.ambiente?.parar();
    this.ambiente = null;
    if (olvidar) this.quiereAmbiente = false;
  }
}
