// Settings shared by playwright.config.ts, the fixtures and the scripts.
// Everything here is for a local test run. None of these values exist in production.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APP_DIR = path.resolve(process.env.TOCTOC_APP_DIR || path.join(ROOT, '.app'));
export const LOG_DIR = path.resolve(process.env.TOCTOC_LOG_DIR || path.join(ROOT, 'logs'));

// Server A runs during the Christmas promo, server B after it ended. Both use NOW_OVERRIDE so the
// suite gives the same result on any calendar day (the real promo ends on 2026-12-26).
export const PROMO_ON_ISO = '2026-12-10T12:00:00-05:00';
export const PROMO_OFF_ISO = '2026-12-27T08:00:00-05:00';
export const PROMO_END_PA_ISO = '2026-12-26T23:59:59-05:00';

export const ADMIN_TOKEN = 'qa-admin-token-for-local-tests-only';
export const ORDER_WEBHOOK_SECRET = 'qa-order-webhook-secret';
export const PF_WEBHOOK_SECRET = 'qa-pf-webhook-secret-0123456789';
export const CR_USD_RATE = 512.5;

function freePort(): number {
  const out = execFileSync(process.execPath, ['-e',
    "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"]);
  return Number(out.toString());
}

// Ports are picked once in the runner process and passed to the workers through the environment,
// because Playwright loads this module again in every worker.
function port(name: string, taken: number[]): number {
  const fromEnv = Number(process.env[name]);
  if (fromEnv > 0) return fromEnv;
  let p = freePort();
  while (taken.includes(p)) p = freePort();
  process.env[name] = String(p);
  return p;
}
const taken: number[] = [];
export const PORT_A = port('TOCTOC_PORT_A', taken); taken.push(PORT_A);
export const PORT_B = port('TOCTOC_PORT_B', taken); taken.push(PORT_B);
export const PORT_HOOK = port('TOCTOC_PORT_HOOK', taken);

export const BASE_A = `http://127.0.0.1:${PORT_A}`;
export const BASE_B = `http://127.0.0.1:${PORT_B}`;
export const BASE_HOOK = `http://127.0.0.1:${PORT_HOOK}`;
