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
  /** Best line first, then the 2nd- (and 3rd-) best lines when asked for and the position has them. */
  lines: EngineLine[];
  best?: string;
  depth: number;
}

/**
 * Single-threaded Lite build, one per worker. (The multi-threaded build was
 * measured slower for this workload: resetting it costs ~66 ms vs ~6 ms, and
 * short searches run slower. Parallelism comes from separate workers instead.)
 */
export const ENGINE_URL = '/engine/stockfish-19-lite-single.js';

export interface AnalyzeOptions {
  /** Fixed node budget: the same result on every machine, only the time differs. */
  nodes: number;
  multipv?: 1 | 2 | 3;
  /** Safety cap so a pathological position can't stall the queue. */
  maxMs?: number;
  /**
   * Clear the hash first so the result only depends on the position and the
   * budget, not on what this engine searched before. Same answer with any number of workers.
   */
  fresh?: boolean;
}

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
  private multipv = 0;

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

  /** Small hash per engine so several engines fit in a low-end laptop's memory. */
  async init(hashMb = 16): Promise<void> {
    const ok = this.waitFor((l) => l === 'uciok', 30000);
    this.send('uci');
    await ok;
    this.send(`setoption name Hash value ${hashMb}`);
    this.send('setoption name Threads value 1');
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

  async analyze(fen: string, opts: AnalyzeOptions): Promise<EngineResult> {
    if (opts.fresh) await this.newGame();
    return this.search(fen, opts);
  }

  private search(fen: string, opts: AnalyzeOptions): Promise<EngineResult> {
    const multipv = opts.multipv ?? 1;
    const maxMs = opts.maxMs ?? 60_000;
    if (multipv !== this.multipv) {
      this.send(`setoption name MultiPV value ${multipv}`);
      this.multipv = multipv;
    }
    const res: EngineResult = { lines: [], depth: 0 };
    const lineDepth: number[] = [];
    const h = (line: string) => {
      if (!line.startsWith('info') || !line.includes(' pv ') || !line.includes(' score ')) return;
      if (/ (lowerbound|upperbound)/.test(line)) return;
      const idx = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
      if (idx >= multipv) return;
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
    this.send(`go nodes ${opts.nodes} movetime ${maxMs}`);
    return done.catch((e) => {
      this.handlers.delete(h);
      throw e;
    });
  }

  /** Ends the current search early; its result still arrives (with what was found so far). */
  stop() {
    this.send('stop');
  }

  terminate() {
    this.handlers.clear();
    this.transport.terminate();
  }
}

/**
 * Node budgets per position (same result on every machine; only time differs).
 * quick: 2-line pass on every position. full: 1 line. multipv: 2 lines, for
 * possible Great/Brilliant moves. verify: re-check of positions after a move
 * that looks like a Mistake or Blunder. tricky: 3 lines for the opponent after a
 * possible Tricky move. Normal ≈ the old depth-16 analysis
 * (depth 16 used a median of 110-165k nodes on one line).
 */
export const BUDGETS = {
  normal: { label: 'Normal', quick: 30_000, full: 200_000, multipv: 350_000, verify: 1_000_000, tricky: 200_000 },
  deep: { label: 'Deep', quick: 30_000, full: 1_000_000, multipv: 1_500_000, verify: 3_000_000, tricky: 1_000_000 },
} as const;
export type Budget = (typeof BUDGETS)[keyof typeof BUDGETS];
