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

  /** Un «tic» de la ruleta: un clic seco de madera, no un pitido. */
  tic(): void {
    const c = this.listo(); if (!c) return;
    this.ruido(c, { dura: 0.025, vol: 0.12, filtro: 'bandpass', f: 1800 + Math.random() * 400 });
  }

  /** Un campeón bloqueado: golpe sordo y grave, como una puerta que se cierra. */
  bloqueo(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 90, f2: 32, dura: 0.7, vol: 0.55 });
    this.ruido(c, { dura: 0.18, vol: 0.22, f: 500, f2: 80 });
    this.tono(c, { f: 155.56, tipo: 'sawtooth', desde: 0.02, dura: 0.5, vol: 0.035 });
  }

  /** Un campeón elegido: un soplo que sube y un impacto grave con cola en quinta (sin acorde alegre). */
  eleccion(): void {
    const c = this.listo(); if (!c) return;
    this.ruido(c, { dura: 0.45, vol: 0.06, filtro: 'bandpass', f: 300, f2: 2400 });
    this.tono(c, { f: 70, f2: 38, desde: 0.32, dura: 0.9, vol: 0.5 });
    this.tono(c, { f: 110, tipo: 'sawtooth', desde: 0.32, dura: 1.6, vol: 0.05, ataque: 0.04 });
    this.tono(c, { f: 164.81, tipo: 'sawtooth', desde: 0.32, dura: 1.6, vol: 0.035, ataque: 0.04 });
  }

  /** El campeón del sorteo cae: golpe profundo y un brillo oscuro que se apaga. */
  revelar(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 80, f2: 30, dura: 1.0, vol: 0.6 });
    this.ruido(c, { dura: 0.6, vol: 0.08, filtro: 'highpass', f: 4000, f2: 1500 });
    this.tono(c, { f: 220, tipo: 'triangle', desde: 0.05, dura: 1.8, vol: 0.05, ataque: 0.05 });
    this.tono(c, { f: 261.63, tipo: 'triangle', desde: 0.05, dura: 1.8, vol: 0.035, ataque: 0.05 });
  }

  /** Te toca: una campana grave, una sola vez. */
  turno(): void {
    const c = this.listo(); if (!c) return;
    this.tono(c, { f: 392, tipo: 'sine', dura: 1.2, vol: 0.12 });
    this.tono(c, { f: 784.5, tipo: 'sine', dura: 0.6, vol: 0.03 });
  }

  /** Fondo de la sala: suspenso. Un bajo en tono menor que respira y un pulso lento, como un corazón. */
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
    g.gain.exponentialRampToValueAtTime(0.06, c.currentTime + 3);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.Q.value = 3;
    const lfo = c.createOscillator();
    const lfoG = c.createGain();
    lfo.frequency.value = 0.05;
    lfoG.gain.value = 120;
    lfo.connect(lfoG).connect(lp.frequency);
    // La menor grave (A1 + do + mi), con un poco de batido entre las dos fundamentales.
    const oscs = [55, 55.3, 65.41, 82.41].map((f, i) => {
      const o = c.createOscillator();
      o.type = i < 2 ? 'sawtooth' : 'triangle';
      o.frequency.value = f;
      o.connect(lp);
      o.start();
      return o;
    });
    lp.connect(g).connect(this.maestro!);
    lfo.start();
    // El pulso: dos latidos graves cada 1,6 s.
    const latir = () => {
      const k = this.listo(); if (!k) return;
      this.tono(k, { f: 58, f2: 40, dura: 0.22, vol: 0.14 });
      this.tono(k, { f: 52, f2: 36, desde: 0.26, dura: 0.22, vol: 0.09 });
    };
    const pulso = setInterval(latir, 1600);
    this.ambiente = {
      parar: () => {
        clearInterval(pulso);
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
