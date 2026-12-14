/**
 * Thin wrapper around Stockfish (WASM, single-threaded lite build) running in a
 * Web Worker. Speaks just enough UCI to evaluate one position at a time.
 */

export interface EngineResult {
  /** Score from the side to move's point of view. */
  cp?: number;
  mate?: number;
  best?: string;
  pv: string[];
  depth: number;
}

export const ENGINE_URL = '/engine/stockfish-19-lite-single.js';

export class Engine {
  private worker: Worker;
  private handlers = new Set<(line: string) => void>();
  private failed: Error | null = null;

  constructor(url = ENGINE_URL) {
    this.worker = new Worker(url);
    this.worker.onmessage = (e: MessageEvent) => {
      const text = typeof e.data === 'string' ? e.data : String(e.data);
      for (const line of text.split('\n')) for (const h of [...this.handlers]) h(line.trim());
    };
    this.worker.onerror = (e) => {
      this.failed = new Error(e.message || 'Engine failed to load');
      for (const h of [...this.handlers]) h('__error__');
    };
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(match: (line: string) => boolean, timeoutMs = 20000): Promise<string> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.handlers.delete(h);
        reject(new Error('Engine timed out'));
      }, timeoutMs);
      const h = (line: string) => {
        if (line === '__error__') {
          clearTimeout(t);
          this.handlers.delete(h);
          reject(this.failed);
        } else if (match(line)) {
          clearTimeout(t);
          this.handlers.delete(h);
          resolve(line);
        }
      };
      this.handlers.add(h);
    });
  }

  async init(): Promise<void> {
    const ok = this.waitFor((l) => l === 'uciok', 30000);
    this.send('uci');
    await ok;
    this.send('setoption name Hash value 32');
    this.send('setoption name MultiPV value 1');
    await this.ready();
  }

  async ready(): Promise<void> {
    const ok = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await ok;
  }

  async newGame(): Promise<void> {
    this.send('ucinewgame');
    await this.ready();
  }

  analyze(fen: string, depth: number, maxMs: number): Promise<EngineResult> {
    const res: EngineResult = { pv: [], depth: 0 };
    const h = (line: string) => {
      if (!line.startsWith('info') || !line.includes(' pv ') || !line.includes(' score ')) return;
      if (/ (lowerbound|upperbound)/.test(line)) return;
      const mpv = line.match(/ multipv (\d+)/);
      if (mpv && mpv[1] !== '1') return;
      const d = Number(line.match(/ depth (\d+)/)?.[1] ?? 0);
      if (d < res.depth) return;
      const score = line.match(/ score (cp|mate) (-?\d+)/);
      if (!score) return;
      res.depth = d;
      if (score[1] === 'cp') {
        res.cp = Number(score[2]);
        res.mate = undefined;
      } else {
        res.mate = Number(score[2]);
        res.cp = undefined;
      }
      res.pv = line.split(' pv ')[1].trim().split(/\s+/);
    };
    this.handlers.add(h);
    const done = this.waitFor((l) => l.startsWith('bestmove'), maxMs + 15000).then((line) => {
      this.handlers.delete(h);
      const best = line.split(/\s+/)[1];
      if (best && best !== '(none)') res.best = best;
      if (!res.pv.length && res.best) res.pv = [res.best];
      return res;
    });
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth} movetime ${maxMs}`);
    return done.catch((e) => {
      this.handlers.delete(h);
      throw e;
    });
  }

  terminate() {
    this.handlers.clear();
    this.worker.terminate();
  }
}

export const DEPTHS = {
  fast: { depth: 12, ms: 1500, label: 'Fast' },
  normal: { depth: 16, ms: 4000, label: 'Normal' },
  deep: { depth: 20, ms: 9000, label: 'Deep' },
} as const;
