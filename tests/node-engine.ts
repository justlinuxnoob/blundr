import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { Engine, type Transport } from '../src/engine/engine';

/** Runs the same lite single-threaded Stockfish build the extension ships, as a Node child process. */
export function nodeEngine(): Engine {
  const require = createRequire(import.meta.url);
  const path: string = require('stockfish').findEngine('lite-single');
  const child = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  const transport: Transport = {
    send: (cmd) => child.stdin.write(cmd + '\n'),
    onLine: (cb) =>
      child.stdout.on('data', (d: Buffer) => {
        buf += d.toString();
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const l of lines) cb(l.trim());
      }),
    onError: (cb) => child.on('error', cb),
    terminate: () => child.kill(),
  };
  return new Engine(transport);
}
