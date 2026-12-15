import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

const CLAVE = 'eventos_sonido';

/** La música de las salas de LoL (libre de derechos, 2026-12-14). Ver `arrancarMusica`. */
const PISTA_LOL = '/audio/fondo_seleccion_lol.mp3';
/**
 * La pista va nivelada a -16 LUFS (referencia web) y suena a 0,2 (-14 dB): ~-30 LUFS, ambiente que
 * deja sentir los tambores sin tapar efectos ni la llamada (0,4 sonó alto en PROD). Se ajusta aquí.
 */
const VOLUMEN_MUSICA = 0.2;
/** Segundos del cruce entre una vuelta y la siguiente: la pista ya se apaga sola en sus últimos 8. */
const FUNDIDO = 8;

/** Qué suena de fondo: la pista (salas de LoL) o el suspenso sintetizado (el resto). */
export type FondoSala = 'lol' | 'sintetico';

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
  private fondo: FondoSala = 'sintetico';
  private eco: ConvolverNode | null = null;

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

  /**
   * Te toca: una llamada de corno grave (re y la), el de «Antes de la batalla». El filtro se abre al
   * crecer, como un metal que entra, y la cola va por el eco de sala grande.
   */
  turno(): void {
    const c = this.listo(); if (!c) return;
    const t = c.currentTime + 0.02;
    const largo = 0.7;
    for (const f of [146.83, 220]) {
      for (const desafino of [-6, 6]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = desafino;
        const filtro = c.createBiquadFilter();
        filtro.type = 'lowpass';
        filtro.Q.value = 1.4;
        filtro.frequency.setValueAtTime(220, t);
        filtro.frequency.linearRampToValueAtTime(1300, t + largo * 0.55);
        filtro.frequency.linearRampToValueAtTime(260, t + largo + 0.9);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.1, t + largo * 0.45);
        g.gain.setValueAtTime(0.1, t + largo * 0.75);
        g.gain.exponentialRampToValueAtTime(0.0001, t + largo * 0.75 + 0.9);
        o.connect(filtro).connect(g);
        g.connect(this.maestro!);
        const envio = c.createGain();
        envio.gain.value = 0.6;
        g.connect(envio).connect(this.salaGrande(c));
        o.start(t);
        o.stop(t + largo + 1.2);
      }
    }
  }

  /** Eco de sala grande (4 s), hecho una vez: ruido que decae. */
  private salaGrande(c: AudioContext): ConvolverNode {
    if (this.eco) return this.eco;
    const largo = c.sampleRate * 4;
    const ir = c.createBuffer(2, largo, c.sampleRate);
    for (let canal = 0; canal < 2; canal += 1) {
      const d = ir.getChannelData(canal);
      for (let i = 0; i < largo; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / largo) ** 2.6;
    }
    this.eco = c.createConvolver();
    this.eco.buffer = ir;
    const vuelta = c.createGain();
    vuelta.gain.value = 0.55;
    this.eco.connect(vuelta).connect(this.maestro!);
    return this.eco;
  }

  /** Fondo de la sala: suspenso. Un bajo en tono menor que respira y un pulso lento, como un corazón. */
  ambienteSi(activo: boolean, fondo: FondoSala = 'sintetico'): void {
    if (activo && this.ambiente && fondo !== this.fondo) this.detenerAmbiente(false);
    this.fondo = fondo;
    this.quiereAmbiente = activo;
    if (activo) this.arrancarAmbiente();
    else this.detenerAmbiente(true);
  }

  private arrancarAmbiente(): void {
    if (this.ambiente) return;
    const c = this.listo(); if (!c) return;
    if (this.fondo === 'lol') {
      this.ambiente = this.arrancarMusica(c);
      return;
    }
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

  /**
   * La pista de las salas de LoL, en bucle SIN costura: dos copias del mismo audio. FUNDIDO segundos
   * antes de que una termine entra la otra desde el principio y se cruzan con un fundido de igual
   * potencia (seno/coseno), así el volumen no baja a mitad del cruce y no se oye «termina y vuelve».
   *
   * Por `timeupdate` y no por un setInterval: con la pestaña en segundo plano el navegador frena los
   * temporizadores, y el cruce llegaría tarde. Va por Web Audio (y no con `audio.volume`) porque
   * iOS ignora el volumen de un <audio>.
   */
  private arrancarMusica(c: AudioContext): { parar: () => void } {
    const salida = c.createGain();
    salida.gain.value = VOLUMEN_MUSICA;
    salida.connect(c.destination);
    const curva = (sube: boolean) => {
      const n = 64;
      const v = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const x = (i / (n - 1)) * (Math.PI / 2);
        v[i] = Math.max(0.0001, sube ? Math.sin(x) : Math.cos(x));
      }
      return v;
    };
    const pistas = [0, 1].map(() => {
      const a = new Audio(PISTA_LOL);
      a.preload = 'auto';
      const g = c.createGain();
      g.gain.value = 0.0001;
      c.createMediaElementSource(a).connect(g).connect(salida);
      return { a, g };
    });
    let actual = 0;
    let cruzando = false;
    let viva = true;
    const sonar = (a: HTMLAudioElement) => {
      a.play().catch(() => {
        // Safari puede negar el play fuera del gesto: se reintenta en el siguiente toque.
        window.addEventListener('pointerdown', () => { if (viva) void a.play().catch(() => undefined); }, { once: true });
      });
    };
    const cruzar = () => {
      if (!viva || cruzando) return;
      cruzando = true;
      const sale = pistas[actual];
      const entra = pistas[1 - actual];
      actual = 1 - actual;
      const t = c.currentTime;
      entra.a.currentTime = 0;
      sonar(entra.a);
      entra.g.gain.cancelScheduledValues(t);
      entra.g.gain.setValueCurveAtTime(curva(true), t, FUNDIDO);
      sale.g.gain.cancelScheduledValues(t);
      sale.g.gain.setValueCurveAtTime(curva(false), t, FUNDIDO);
      setTimeout(() => { sale.a.pause(); cruzando = false; }, FUNDIDO * 1000 + 300);
    };
    for (const p of pistas) {
      p.a.addEventListener('timeupdate', () => {
        if (p !== pistas[actual] || !p.a.duration) return;
        if (p.a.currentTime >= p.a.duration - FUNDIDO) cruzar();
      });
      // Por si el cruce no llegó (pestaña dormida mucho rato): que no se quede en silencio.
      p.a.addEventListener('ended', () => { if (p === pistas[actual]) { cruzando = false; cruzar(); } });
    }
    // Primera vuelta: entra suave en 3 s.
    const t0 = c.currentTime;
    pistas[0].g.gain.setValueAtTime(0.0001, t0);
    pistas[0].g.gain.exponentialRampToValueAtTime(1, t0 + 3);
    sonar(pistas[0].a);
    return {
      parar: () => {
        viva = false;
        const t = c.currentTime;
        for (const p of pistas) {
          p.g.gain.cancelScheduledValues(t);
          p.g.gain.setValueAtTime(Math.max(0.0001, p.g.gain.value), t);
          p.g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
        }
        setTimeout(() => {
          for (const p of pistas) { p.a.pause(); p.a.removeAttribute('src'); p.a.load(); }
          salida.disconnect();
        }, 1600);
      },
    };
  }

  private detenerAmbiente(olvidar: boolean): void {
    this.ambiente?.parar();
    this.ambiente = null;
    if (olvidar) this.quiereAmbiente = false;
  }
}
