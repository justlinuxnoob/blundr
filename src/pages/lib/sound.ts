export type SoundName = 'move' | 'capture' | 'castle' | 'check' | 'promote' | 'end';

const NAMES: SoundName[] = ['move', 'capture', 'castle', 'check', 'promote', 'end'];

/** Which sound a move makes, from its SAN ("exd5", "O-O", "e8=Q+", "Qh7#"). */
export function soundForSan(san: string): SoundName {
  if (/[+#]/.test(san)) return 'check';
  if (san.includes('=')) return 'promote';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('x')) return 'capture';
  return 'move';
}

/** Board sounds, decoded up front so they play without delay. */
export class Sounds {
  enabled: boolean;
  private volume: number;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading: Promise<void> | null = null;

  constructor(enabled: boolean, volume = 0.7) {
    this.enabled = enabled;
    this.volume = volume;
    if (enabled) void this.load();
    // Browsers start audio only after a user gesture; resume on the first one.
    const unlock = () => void this.ctx?.resume();
    addEventListener('pointerdown', unlock, { capture: true });
    addEventListener('keydown', unlock, { capture: true });
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) void this.load();
  }

  /** 0 to 1. Applies to sounds that start after the call. */
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.gain) this.gain.gain.value = this.volume;
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      this.ctx ??= new AudioContext();
      const ctx = this.ctx;
      this.gain ??= new GainNode(ctx, { gain: this.volume });
      this.gain.connect(ctx.destination);
      await Promise.all(
        NAMES.map(async (n) => {
          try {
            const res = await fetch(`sounds/${n}.ogg`);
            this.buffers.set(n, await ctx.decodeAudioData(await res.arrayBuffer()));
          } catch {
            /* a missing sound just stays silent */
          }
        }),
      );
    })();
    return this.loading;
  }

  /** Plays once the sounds are loaded (for a one-off preview). */
  async playWhenReady(name: SoundName) {
    await this.load();
    await this.ctx?.resume();
    this.play(name);
  }

  play(name: SoundName, delayMs = 0) {
    if (!this.enabled || !this.ctx || !this.gain || this.volume === 0) return;
    const buffer = this.buffers.get(name);
    if (!buffer || this.ctx.state !== 'running') return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gain);
    src.start(this.ctx.currentTime + delayMs / 1000);
  }
}
