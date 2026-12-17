class SoundFX {
  private ctx: AudioContext | null = null;
  on = true;
  hapticOn = true;

  ac(): AudioContext | null {
    if (!this.ctx && typeof window !== 'undefined') {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (C) {
        try {
          this.ctx = new C();
        } catch {
          // ignore
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        this.ctx.resume();
      } catch {
        // ignore
      }
    }
    return this.ctx;
  }

  beep(f: number, d: number, type: OscillatorType = 'square', v = 0.06, delay = 0, end?: number, fd?: number) {
    if (!this.on) return;
    try {
      const c = this.ac();
      if (!c) return;
      const t = c.currentTime + delay;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (end) o.frequency.exponentialRampToValueAtTime(end, t + (fd || d));
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + d);
      o.connect(g);
      g.connect(c.destination);
      o.start(t);
      o.stop(t + d + 0.02);
    } catch {
      // ignore
    }
  }

  tick(p: number) {
    const f = 420 + Math.sin(p * Math.PI) * 160;
    this.beep(f, 0.035, 'sine', 0.06, 0, f * 0.7);
  }

  move() {
    this.beep(330, 0.09, 'triangle', 0.1, 0, 520, 0.07);
  }

  cd(go: boolean) {
    this.beep(go ? 880 : 520, go ? 0.3 : 0.12, 'sine', 0.14);
  }

  trophy() {
    [659.25, 783.99, 1046.5].forEach((f, i) => this.beep(f, 0.3, 'sine', 0.14, i * 0.08));
  }

  boom() {
    this.beep(300, 0.3, 'sawtooth', 0.08, 0, 70);
  }

  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.beep(f, 0.4, 'sine', 0.14, i * 0.09));
  }

  outcome(o: 'RUN' | 'CARD') {
    if (o === 'RUN') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.beep(f, 0.35, 'sine', 0.14, i * 0.045));
    } else {
      [440, 554.37, 659.25].forEach((f) => this.beep(f * 1.5, 0.42, 'triangle', 0.18, 0, f, 0.08));
    }
  }

  vib(p: number | number[]) {
    if (this.hapticOn && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(p);
      } catch {
        // ignore
      }
    }
  }

  tap() {
    this.vib(12);
  }
}

export const fx = new SoundFX();
