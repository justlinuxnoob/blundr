/**
 * Thin wrapper around Stockfish (WASM, single-threaded lite build) running in a
 * Web Worker. Speaks just enough UCI to evaluate one position at a time.
 */

export interface EngineLine {
  /** Score from the side to move's point of view. */
  cp?: number;
  mate?: number;
  /** Principal variation in UCI notation. */
  pv: string[];
}

export interface EngineResult {
  /** Best line first, then the 2nd-best line when the position has one. */
  lines: EngineLine[];
  best?: string;
  depth: number;
}

export const ENGINE_URL = '/engine/stockfish-19-lite-single.js';

/** How the engine is reached: a Web Worker in the extension, a child process in tests. */
export interface Transport {
  send(cmd: string): void;
  onLine(cb: (line: string) => void): void;
  onError(cb: (e: Error) => void): void;
  terminate(): void;
}

export function workerTransport(url: string): Transport {
  const worker = new Worker(url);
  return {
    send: (cmd) => worker.postMessage(cmd),
    onLine: (cb) => {
      worker.onmessage = (e: MessageEvent) => {
        const text = typeof e.data === 'string' ? e.data : String(e.data);
        for (const line of text.split('\n')) cb(line.trim());
      };
    },
    onError: (cb) => {
      worker.onerror = (e) => cb(new Error(e.message || 'Engine failed to load'));
    },
    terminate: () => worker.terminate(),
  };
}

export class Engine {
  private transport: Transport;
  private handlers = new Set<(line: string) => void>();
  private failed: Error | null = null;

  constructor(transport: Transport | string = ENGINE_URL) {
    this.transport = typeof transport === 'string' ? workerTransport(transport) : transport;
    this.transport.onLine((line) => {
      for (const h of [...this.handlers]) h(line);
    });
    this.transport.onError((e) => {
      this.failed = e;
      for (const h of [...this.handlers]) h('__error__');
    });
  }

  private send(cmd: string) {
    this.transport.send(cmd);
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
    this.send('setoption name MultiPV value 2');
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
    const res: EngineResult = { lines: [], depth: 0 };
    const lineDepth: number[] = [];
    const h = (line: string) => {
      if (!line.startsWith('info') || !line.includes(' pv ') || !line.includes(' score ')) return;
      if (/ (lowerbound|upperbound)/.test(line)) return;
      const idx = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
      if (idx > 1) return;
      const d = Number(line.match(/ depth (\d+)/)?.[1] ?? 0);
      if (d < (lineDepth[idx] ?? 0)) return;
      const score = line.match(/ score (cp|mate) (-?\d+)/);
      if (!score) return;
      lineDepth[idx] = d;
      if (idx === 0) res.depth = d;
      const pv = line.split(' pv ')[1].trim().split(/\s+/);
      res.lines[idx] = score[1] === 'cp' ? { cp: Number(score[2]), pv } : { mate: Number(score[2]), pv };
    };
    this.handlers.add(h);
    const done = this.waitFor((l) => l.startsWith('bestmove'), maxMs + 15000).then((line) => {
      this.handlers.delete(h);
      const best = line.split(/\s+/)[1];
      if (best && best !== '(none)') res.best = best;
      if (res.lines[0] && res.best && res.lines[0].pv[0] !== res.best) {
        // The reported best move wins over a stale line ordering.
        const other = res.lines.findIndex((l) => l?.pv[0] === res.best);
        if (other > 0) [res.lines[0], res.lines[other]] = [res.lines[other], res.lines[0]];
      }
      if (!res.lines[0] && res.best) res.lines[0] = { pv: [res.best], cp: 0 };
      res.lines = res.lines.filter(Boolean);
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
    this.transport.terminate();
  }
}

export const DEPTHS = {
  normal: { depth: 16, ms: 4000, label: 'Normal' },
  deep: { depth: 20, ms: 9000, label: 'Deep' },
} as const;
