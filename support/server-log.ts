// Reads what the two servers wrote (scripts/start-app.ts saves it in logs/server-a.log and logs/server-b.log).
// Line format: "<ISO time> <out|err> <text>". console.warn and console.error from server.js land in "err".
import fs from 'node:fs';
import path from 'node:path';
import { LOG_DIR } from './env.ts';

export type LogLine = { time: string; stream: 'out' | 'err'; text: string };

export function logFile(server: 'a' | 'b'): string {
  return path.join(LOG_DIR, `server-${server}.log`);
}

export function readLog(server: 'a' | 'b'): LogLine[] {
  let raw = '';
  try { raw = fs.readFileSync(logFile(server), 'utf8'); } catch { return []; }
  const out: LogLine[] = [];
  for (const line of raw.split('\n')) {
    const m = line.match(/^(\S+) (out|err) (.*)$/);
    if (!m) continue;
    const entry = { time: m[1], stream: m[2] as 'out' | 'err', text: m[3] };
    // stack trace lines belong to the line above them
    const prev = out[out.length - 1];
    if (prev && /^\s+at |^\s*\}$|^\s+\w+: /.test(entry.text) && prev.stream === entry.stream) prev.text += '\n' + entry.text;
    else out.push(entry);
  }
  return out;
}

// Warnings that some test triggers on purpose. Anything else on stderr fails the "server-log" project.
export const EXPECTED_STDERR: { pattern: RegExp; why: string }[] = [
  { pattern: /^\[spam\] honeypot desde /, why: 'honeypot test sends the hidden "website" field' },
  { pattern: /^\[limite\] \S+ tel \d+$/, why: 'rate limit tests (per IP and per phone)' },
  { pattern: /^\[admin\] login fallido desde /, why: 'admin test with a wrong token' },
  { pattern: /^\[pf-webhook\] sin pedido reconocible$/, why: 'payment webhook test without an order number' },
  { pattern: /^\[pf-webhook\] (PA|CR)-\d+: (status distinto de 1|operationType no es un cobro|totalPay no coincide)$/, why: 'payment webhook tests with a bad body' },
  { pattern: /^\[pago\] (PA|CR)-\d+: (el retorno trae una operación que ya pagó el pedido|tenía anotada la operación del pedido) (PA|CR)-\d+$/, why: 'BUG-001 regression tests reuse an operation on a second order' },
  { pattern: /^\[error\] URIError: URI malformed/, why: 'BUG-004: malformed %-escape in the webhook path crashes the handler (500)' },
];

export function unexpectedErrors(server: 'a' | 'b'): LogLine[] {
  return readLog(server).filter((l) => {
    if (l.stream !== 'err') return false;
    return !EXPECTED_STDERR.some((e) => e.pattern.test(l.text));
  });
}

export function lineCount(server: 'a' | 'b'): number {
  try { return fs.readFileSync(logFile(server), 'utf8').split('\n').length - 1; } catch { return 0; }
}

export function linesSince(server: 'a' | 'b', from: number): string {
  try { return fs.readFileSync(logFile(server), 'utf8').split('\n').slice(from).join('\n'); } catch { return ''; }
}
