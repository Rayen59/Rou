class CasinoAudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(freq: number, duration: number, type: OscillatorType = 'triangle', volume = 0.08, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  chip() {
    this.playTone(1480, 0.06, 'sine', 0.06);
    this.playTone(1960, 0.05, 'sine', 0.04, 0.025);
  }

  card() {
    this.playTone(320, 0.06, 'triangle', 0.06);
  }

  spinTick() {
    this.playTone(620, 0.035, 'square', 0.025);
  }

  win() {
    this.playTone(523.25, 0.14, 'triangle', 0.09, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.09, 0.09);
    this.playTone(783.99, 0.18, 'triangle', 0.1, 0.18);
    this.playTone(1046.5, 0.32, 'sine', 0.11, 0.27);
  }

  lose() {
    this.playTone(260, 0.14, 'sawtooth', 0.04, 0);
    this.playTone(195, 0.2, 'sawtooth', 0.04, 0.1);
  }
}

export const casinoSound = new CasinoAudioEngine();
