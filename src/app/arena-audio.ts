/** Trilha autoral sintetizada no Web Audio. Sem downloads nem áudio de terceiros. */
export class ArenaAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambienceTimer: ReturnType<typeof setInterval> | null = null;
  private introTimer: ReturnType<typeof setTimeout> | null = null;
  private drones: OscillatorNode[] = [];
  private beat = 0;
  muted = false;
  private tension = false;
  private finale = false;
  readonly introDurationMs = 7800;

  private tone(frequency: number, duration: number, amplitude: number, type: OscillatorType = 'sine', delay = 0, attack = 0.025): void {
    const ctx = this.context;
    if (!ctx || !this.master || ctx.state === 'closed') return;
    const at = ctx.currentTime + Math.max(0, delay);
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, amplitude), at + Math.min(attack, duration / 3));
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(this.master);
    osc.start(at);
    osc.stop(at + duration + 0.03);
  }

  private drum(delay: number, frequency = 78, volume = 0.28): void {
    const ctx = this.context;
    if (!ctx || !this.master) return;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency * 2.1, at);
    osc.frequency.exponentialRampToValueAtTime(frequency, at + 0.23);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
    osc.connect(gain).connect(this.master);
    osc.start(at);
    osc.stop(at + 0.4);
  }

  /** Abertura exclusiva: tambores e fanfarra em ré menor, tocada uma vez. */
  /** withIntro=false retoma direto a trilha ambiente (ao continuar uma partida salva). */
  start(withIntro = true): void {
    if (typeof window === 'undefined') return;
    this.stop();
    try {
      const ctx = new AudioContext();
      this.context = ctx;
      void ctx.resume(); // acionado diretamente pelo clique em 'Iniciar partida'
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.24;
      this.master.connect(ctx.destination);
      if (!withIntro) {
        this.startAmbient();
        return;
      }
      const melody: Array<[number, number, number]> = [
        [0, 293.66, 0.58],
        [0.55, 349.23, 0.58],
        [1.1, 440, 0.8],
        [2.05, 392, 0.52],
        [2.65, 349.23, 0.58],
        [3.25, 293.66, 0.78],
        [4.25, 261.63, 0.44],
        [4.76, 293.66, 0.42],
        [5.25, 349.23, 0.6],
        [5.96, 440, 1.55],
      ];
      for (const [delay, pitch, length] of melody) {
        this.tone(pitch, length, 0.24, 'sawtooth', delay, 0.045);
        this.tone(pitch / 2, length + 0.12, 0.11, 'triangle', delay, 0.06);
      }
      [0, 0.75, 1.5, 2.25, 3, 3.75, 4.5, 5.25, 6, 6.75].forEach((t, i) => this.drum(t, i % 4 === 0 ? 68 : 93, i % 4 === 0 ? 0.32 : 0.18));
      // A música ambiente entra apenas depois da abertura, sem sobrepor fanfarra.
      this.introTimer = setTimeout(() => {
        this.introTimer = null;
        if (this.context === ctx) this.startAmbient();
      }, this.introDurationMs);
    } catch {
      this.stop();
    }
  }

  private startAmbient(): void {
    const ctx = this.context;
    if (!ctx || !this.master || ctx.state === 'closed' || this.ambienceTimer) return;
    for (const [frequency, volume] of [
      [73.42, 0.038],
      [110, 0.021],
    ]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = volume;
      osc.connect(gain).connect(this.master);
      osc.start();
      this.drones.push(osc);
    }
    this.playAmbientNote();
    this.ambienceTimer = setInterval(() => this.playAmbientNote(), 1900);
  }

  private playAmbientNote(): void {
    const notes = [146.83, 130.81, 110, 130.81, 174.61, 146.83, 130.81, 98];
    const index = this.beat++ % notes.length;
    this.tone(
      notes[index] * (this.finale ? 1.5 : 1),
      this.tension ? 0.6 : 1.65,
      this.tension ? 0.12 : 0.075,
      this.tension ? 'sawtooth' : 'triangle',
    );
    if (this.tension && this.beat % 2 === 0) this.drum(0, this.finale ? 90 : 70, 0.11);
  }

  setMood(mode: 'exploration' | 'combat' | 'final'): void {
    this.tension = mode !== 'exploration';
    this.finale = mode === 'final';
  }
  elimination(): void {
    // Aviso de eliminação independente da trilha ambiente.
    this.tone(392, 0.72, 0.27, 'triangle');
    this.tone(293.66, 0.82, 0.25, 'triangle', 0.33);
    this.tone(196, 1.65, 0.32, 'sine', 0.72);
  }

  end(victory = true): void {
    this.clearTimers();
    const ctx = this.context;
    if (!ctx || !this.master) return;
    if (victory) {
      this.tone(293.66, 0.7, 0.13, 'triangle');
      this.tone(349.23, 0.7, 0.13, 'triangle', 0.52);
      this.tone(440, 1.85, 0.17, 'triangle', 1.1);
      this.tone(587.32, 1.8, 0.13, 'triangle', 1.7);
    } else {
      this.tone(220, 0.6, 0.12, 'triangle');
      this.tone(196, 0.75, 0.13, 'sine', 0.6);
      this.tone(146.83, 1.85, 0.14, 'sine', 1.3);
    }
    this.master.gain.setTargetAtTime(0, ctx.currentTime + 2.5, 0.5);
    setTimeout(() => {
      if (this.context === ctx) this.stop();
    }, 4300);
  }

  setMuted(value: boolean): void {
    this.muted = value;
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(value ? 0 : 0.24, this.context.currentTime, 0.06);
    }
  }
  private clearTimers(): void {
    if (this.ambienceTimer) clearInterval(this.ambienceTimer);
    if (this.introTimer) clearTimeout(this.introTimer);
    this.ambienceTimer = null;
    this.introTimer = null;
  }
  stop(): void {
    this.clearTimers();
    this.tension = false;
    this.finale = false;
    for (const osc of this.drones) {
      try {
        osc.stop();
      } catch {
        /* already stopped */
      }
    }
    this.drones = [];
    const ctx = this.context;
    this.context = null;
    this.master = null;
    if (ctx && ctx.state !== 'closed') void ctx.close();
  }
}
