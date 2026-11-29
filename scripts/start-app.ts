// Builds the store from APP_DIR and starts it twice, plus a small receiver for the order webhook.
//   server A: during the Christmas promo, stock file with a few sold-out products
//   server B: after the promo ended, no stock file (everything is for sale)
// Both run with PF_MOCK=1 (local PagueloFácil simulator), a temporary SQLite file and TRUST_PROXY=1.
// TRUST_PROXY=1 is how production runs behind nginx: the client IP comes from X-Real-IP. The tests send
// a different X-Real-IP per test, which keeps the per-IP order limit (6 every 10 minutes) real and
// still lets the suite create many orders. See README "Rate limit".
// Every line the servers print goes to logs/server-a.log and logs/server-b.log.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  ADMIN_TOKEN, APP_DIR, BASE_A, BASE_B, CR_USD_RATE, LOG_DIR, ORDER_WEBHOOK_SECRET, PF_WEBHOOK_SECRET,
  PORT_A, PORT_B, PORT_HOOK, PROMO_OFF_ISO, PROMO_ON_ISO, BASE_HOOK,
} from '../support/env.ts';
import { STOCK_OVERRIDES } from '../support/catalog.ts';

if (!fs.existsSync(path.join(APP_DIR, 'server.js'))) {
  console.error(`App not found in ${APP_DIR}. Run "npm run app:fetch" (needs access to the private app repo).`);
  process.exit(1);
}
if (fs.existsSync(path.join(APP_DIR, '.env'))) {
  console.error(`${APP_DIR}/.env exists. The app would read it and mix real settings into the test run. Remove it from the test copy.`);
  process.exit(1);
}

fs.mkdirSync(LOG_DIR, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'toctoc-qa-'));

// Only what the app needs. Nothing from the developer's shell (PA_PRODUCTS, WEBHOOK_URL, ...) leaks in.
const baseEnv: NodeJS.ProcessEnv = {
  PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8', TMPDIR: os.tmpdir(),
  PF_MOCK: '1', PF_ENV: 'sandbox', PF_CCLW: 'qa-mock-cclw', CR_USD_RATE: String(CR_USD_RATE),
};

// ---- build (once, with the promo still on) ----
const build = spawnSync(process.execPath, ['build.js'], {
  cwd: APP_DIR,
  env: { ...baseEnv, NOW_OVERRIDE: PROMO_ON_ISO, PA_ORIGIN: BASE_A, CR_ORIGIN: BASE_A },
  encoding: 'utf8',
});
fs.writeFileSync(path.join(LOG_DIR, 'build.log'), (build.stdout || '') + (build.stderr || ''));
if (build.status !== 0) {
  console.error('Build failed, see logs/build.log');
  process.exit(1);
}

// ---- stock file for server A: every product with 50 units, except the ones in STOCK_OVERRIDES ----
const stock: Record<string, Record<string, number>> = {};
for (const cc of ['pa', 'cr']) {
  const products = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'data', cc, 'products.json'), 'utf8')) as { dropi_id: number }[];
  stock[cc] = {};
  for (const p of products) {
    const o = STOCK_OVERRIDES[cc]?.[String(p.dropi_id)];
    if (o === null) continue; // left out on purpose
    stock[cc][String(p.dropi_id)] = o === undefined ? 50 : o;
  }
}
const stockPath = path.join(tmp, 'stock.json');
fs.writeFileSync(stockPath, JSON.stringify(stock));

// ---- order webhook receiver (the app POSTs every new order here, signed with WEBHOOK_SECRET) ----
type Received = { at: string; signature: string; body: string };
const received: Received[] = [];
const hook = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/hook') {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      received.push({ at: new Date().toISOString(), signature: String(req.headers['x-signature'] || ''), body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method === 'GET' && req.url === '/received') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(received));
    return;
  }
  res.writeHead(404).end();
});
hook.listen(PORT_HOOK, '127.0.0.1');

// ---- servers ----
function logStream(name: string) {
  const file = path.join(LOG_DIR, `server-${name}.log`);
  fs.writeFileSync(file, '');
  return file;
}
function pipeLines(child: ChildProcess, file: string) {
  for (const [stream, tag] of [[child.stdout, 'out'], [child.stderr, 'err']] as const) {
    let buf = '';
    stream?.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        fs.appendFileSync(file, `${new Date().toISOString()} ${tag} ${line}\n`);
      }
    });
  }
}
const children: ChildProcess[] = [];
function start(label: string, port: number, base: string, extra: NodeJS.ProcessEnv) {
  const file = logStream(label);
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], {
    cwd: APP_DIR,
    env: {
      ...baseEnv, ...extra,
      HOST: '127.0.0.1', PORT: String(port), ADMIN_TOKEN, TRUST_PROXY: '1', SERVE_STATIC: '1',
      ALLOWED_ORIGINS: base, PA_ORIGIN: base, CR_ORIGIN: base,
      PF_WEBHOOK_SECRET, WEBHOOK_URL: `${BASE_HOOK}/hook`, WEBHOOK_SECRET: ORDER_WEBHOOK_SECRET,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipeLines(child, file);
  child.on('exit', (code, sig) => {
    fs.appendFileSync(file, `${new Date().toISOString()} exit code=${code} signal=${sig}\n`);
    if (!stopping) { console.error(`server ${label} stopped (code ${code})`); shutdown(1); }
  });
  children.push(child);
}
async function waitHealthy(base: string) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/salud`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${base} did not answer /api/salud`);
}

let stopping = false;
function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  hook.close();
  setTimeout(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(code);
  }, 300);
}
process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));

fs.writeFileSync(path.join(LOG_DIR, 'run.json'), JSON.stringify({ app: APP_DIR, tmp, stockPath, a: BASE_A, b: BASE_B, hook: BASE_HOOK }, null, 2));
// B first: Playwright only waits for A's URL, so A must be the last one to come up.
start('b', PORT_B, BASE_B, { NOW_OVERRIDE: PROMO_OFF_ISO, DB_PATH: path.join(tmp, 'b.db'), STOCK_PATH: path.join(tmp, 'no-stock.json') });
await waitHealthy(BASE_B);
start('a', PORT_A, BASE_A, { NOW_OVERRIDE: PROMO_ON_ISO, DB_PATH: path.join(tmp, 'a.db'), STOCK_PATH: stockPath });
await waitHealthy(BASE_A);
console.log(`ready: A ${BASE_A} (promo on), B ${BASE_B} (promo over), webhook receiver ${BASE_HOOK}`);
