import { Engine, type EngineResult } from './engine';

/**
 * A single engine for quick checks of positions the user explores on the
 * review board. Only the latest request matters: a new one stops the search
 * in progress, and superseded requests resolve to null.
 */
export class QuickEval {
  private engine: Engine | null = null;
  private ready: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private token = 0;
  private closed = false;

  constructor(
    private make: () => Engine,
    readonly opts = { ms: 1000, nodes: 2_000_000 },
  ) {}

  private start(): Promise<void> {
    if (!this.ready) {
      this.engine = this.make();
      this.ready = this.engine.init(16);
    }
    return this.ready;
  }

  /**
   * Evaluates the positions in order (2 lines each, about `opts.ms` each).
   * Resolves null when a newer request or cancel() came first.
   */
  evaluate(fens: string[]): Promise<EngineResult[] | null> {
    if (this.closed) return Promise.resolve(null);
    const my = ++this.token;
    this.engine?.stop();
    const run = this.queue.then(async () => {
      if (my !== this.token || this.closed) return null;
      await this.start();
      const out: EngineResult[] = [];
      for (const fen of fens) {
        if (my !== this.token || this.closed) return null;
        out.push(await this.engine!.analyze(fen, { nodes: this.opts.nodes, maxMs: this.opts.ms, multipv: 2, fresh: true }));
      }
      return my === this.token && !this.closed ? out : null;
    });
    this.queue = run.catch(() => null);
    return run.catch(() => null);
  }

  /** Drops the pending request and stops the search in progress. */
  cancel() {
    this.token++;
    this.engine?.stop();
  }

  terminate() {
    this.closed = true;
    this.token++;
    this.engine?.terminate();
    this.engine = null;
    this.ready = null;
  }
}
