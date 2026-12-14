import { Engine, type AnalyzeOptions, type EngineResult } from './engine';

/** Options can be decided when the job starts, using results that arrived meanwhile. */
export type JobOptions = AnalyzeOptions | (() => AnalyzeOptions);

interface Job {
  fen: string;
  opts: JobOptions;
  priority: number;
  seq: number;
  resolve: (r: EngineResult) => void;
  reject: (e: unknown) => void;
}

/**
 * A fixed set of engines, each in its own worker, analyzing different
 * positions at the same time. Jobs with a lower priority number run first.
 */
export class EnginePool {
  private engines: Engine[] = [];
  private idle: Engine[] = [];
  private queue: Job[] = [];
  private seq = 0;
  private closed = false;

  constructor(
    private make: () => Engine,
    readonly size: number,
    private hashMb = 16,
  ) {}

  async init(): Promise<void> {
    this.engines = await Promise.all(
      Array.from({ length: this.size }, async () => {
        const e = this.make();
        try {
          await e.init(this.hashMb);
        } catch (err) {
          e.terminate();
          throw err;
        }
        return e;
      }),
    );
    this.idle = [...this.engines];
  }

  run(fen: string, opts: JobOptions, priority = 0): Promise<EngineResult> {
    if (this.closed) return Promise.reject(new Error('Engine pool closed'));
    return new Promise((resolve, reject) => {
      this.queue.push({ fen, opts, priority, seq: this.seq++, resolve, reject });
      this.queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.pump();
    });
  }

  private pump() {
    while (!this.closed && this.idle.length && this.queue.length) {
      const engine = this.idle.pop()!;
      const job = this.queue.shift()!;
      let opts: AnalyzeOptions;
      try {
        opts = typeof job.opts === 'function' ? job.opts() : job.opts;
      } catch (e) {
        job.reject(e);
        this.idle.push(engine);
        continue;
      }
      // Hand the engine its next position before the result is processed, so
      // main-thread work never leaves an engine idle.
      const release = () => {
        if (this.closed) return;
        this.idle.push(engine);
        this.pump();
      };
      engine.analyze(job.fen, opts).then(
        (r) => {
          release();
          job.resolve(r);
        },
        (e) => {
          release();
          job.reject(e);
        },
      );
    }
  }

  terminate() {
    this.closed = true;
    for (const job of this.queue) job.reject(new Error('Engine pool closed'));
    this.queue = [];
    for (const e of this.engines) e.terminate();
  }
}

/** Workers = cores - 1 (min 1, max 8), fewer on machines with little memory. */
export function defaultWorkerCount(cores = navigator.hardwareConcurrency || 2, memoryGb?: number): number {
  let n = Math.max(1, Math.min(8, cores - 1));
  if (memoryGb !== undefined && memoryGb <= 2) n = Math.min(n, 2);
  else if (memoryGb !== undefined && memoryGb <= 4) n = Math.min(n, 3);
  return n;
}
