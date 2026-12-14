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
  private ctx: AudioContext | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading: Promise<void> | null = null;

  constructor(enabled: boolean) {
    this.enabled = enabled;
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

  private load(): Promise<void> {
    this.loading ??= (async () => {
      this.ctx ??= new AudioContext();
      const ctx = this.ctx;
      await Promise.all(
        NAMES.map(async (n) => {
          try {
            const res = await fetch(`sounds/${n}.wav`);
            this.buffers.set(n, await ctx.decodeAudioData(await res.arrayBuffer()));
          } catch {
            /* a missing sound just stays silent */
          }
        }),
      );
    })();
    return this.loading;
  }

  play(name: SoundName, delayMs = 0) {
    if (!this.enabled || !this.ctx) return;
    const buffer = this.buffers.get(name);
    if (!buffer || this.ctx.state !== 'running') return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);
    src.start(this.ctx.currentTime + delayMs / 1000);
  }
}
