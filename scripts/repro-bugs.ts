// npm run repro
// Starts the local store and replays the steps of every report in docs/bugs/, saving what was sent and
// what came back in docs/bugs/evidence/. Uses its own log folder so it does not touch logs/.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOCTOC_LOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'toctoc-repro-logs-'));
const { BASE_A, PF_WEBHOOK_SECRET, ROOT, LOG_DIR } = await import('../support/env.ts');
const { chromium } = await import('@playwright/test');
const EVIDENCE = path.join(ROOT, 'docs/bugs/evidence');
const commit = fs.readFileSync(path.join(ROOT, 'app.lock'), 'utf8').trim();

const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts/start-app.ts')], { env: process.env, stdio: 'ignore' });
const stop = () => { if (app.exitCode === null) app.kill('SIGTERM'); };
process.on('exit', stop);
for (let i = 0; i < 1200; i++) {
  try { if ((await fetch(`${BASE_A}/api/salud`)).ok) break; } catch { await new Promise((r) => setTimeout(r, 200)); }
}

let lines: string[] = [];
let ipN = 0;
const ip = () => `10.77.0.${++ipN}`;
const say = (s: string) => lines.push(s);
async function call(method: string, p: string, body?: unknown, opts: { ip?: string; form?: boolean; raw?: string } = {}) {
  const headers: Record<string, string> = { 'X-Real-IP': opts.ip || ip() };
  let payload: string | undefined;
  if (opts.raw !== undefined) { payload = opts.raw; headers['Content-Type'] = 'application/json'; }
  else if (opts.form) { payload = new URLSearchParams(body as Record<string, string>).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  say(`> ${method} ${p}${payload && payload.length < 400 ? `\n> ${payload}` : payload ? `\n> (${payload.length} bytes)` : ''}`);
  try {
    const r = await fetch(BASE_A + p, { method, headers, body: payload, redirect: 'manual' });
    const text = await r.text();
    say(`< HTTP ${r.status}${r.headers.get('location') ? `\n< Location: ${r.headers.get('location')}` : ''}\n< ${text.slice(0, 600)}\n`);
    return { status: r.status, text, location: r.headers.get('location') || '', json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    say(`< no response: ${err.message} (${err.cause?.code || err.cause?.message || ''})\n`);
    return { status: 0, text: '', location: '', json: null };
  }
}
function save(name: string) {
  const head = `Reproduced ${new Date().toISOString()} against ${BASE_A} (local, PF_MOCK=1), app commit ${commit}\n\n`;
  fs.writeFileSync(path.join(EVIDENCE, name), (head + lines.join('\n') + '\n').split(ROOT).join('<repo>'));
  lines = [];
}
const order = (tel: string, pago = 'online') => ({
  pais: 'pa', pago, items: [{ id: 'pa-11378', qty: 1 }],
  cliente: { nombre: 'Prueba', apellido: 'QA', telefono: tel },
  entrega: { provincia_id: 1, ciudad_id: 497, direccion: 'Calle 50, edificio de prueba' },
});
const serverLog = () => fs.readFileSync(path.join(LOG_DIR, 'server-a.log'), 'utf8');

// ---- BUG-001 (fixed in the store; this now shows the second order is not paid) ----
say('# Order A is paid once. Its Oper is then sent in the return call of order B (same amount, never paid).\n');
const a = await call('POST', '/api/pedido', order('60770001'));
const code = new URL(a.json.pago.url, BASE_A).searchParams.get('code')!;
const pay = await call('POST', '/pf-mock/pagar/', { code, accion: 'aprobar' }, { form: true });
const q = Object.fromEntries(new URL(pay.location).searchParams);
await call('POST', '/api/pago/retorno', { pedido: a.json.pedido.numero, t: a.json.pago.token, params: q });
const b = await call('POST', '/api/pedido', order('60770002'));
const rb = await call('POST', '/api/pago/retorno', { pedido: b.json.pedido.numero, t: b.json.pago.token, params: { Estado: 'Aprobada', Oper: q.Oper, TotalPagado: q.TotalPagado } });
say(`Result: order ${b.json.pedido.numero} estado_pago = ${rb.json.pedido.estado_pago} (the simulator only has one approved operation, ${q.Oper}, created for ${a.json.pedido.numero})`);
save('BUG-001-api-trace-after-fix.txt'); // BUG-001 is fixed: the original trace (commit 92c8b96) is kept as it was

// ---- BUG-002 ----
say('# Online order whose payment is "verificando", switched to cash on delivery, then the gateway confirms it.\n');
const c = await call('POST', '/api/pedido', order('60770003'));
await call('POST', '/api/pago/retorno', { pedido: c.json.pedido.numero, t: c.json.pago.token, params: { Estado: 'Aprobada', Oper: 'NOT-YET-VISIBLE', TotalPagado: '26.99' } });
await call('POST', '/api/pago/contra-entrega', { pedido: c.json.pedido.numero, t: c.json.pago.token });
await call('POST', `/api/pf/webhook/${PF_WEBHOOK_SECRET}`, { status: 1, operationType: 'AUTH_CAPTURE', totalPay: '26.99', codOper: 'NOT-YET-VISIBLE', PARM_1: c.json.pedido.numero });
const st = await call('POST', '/api/pago/estado', { pedido: c.json.pedido.numero, t: c.json.pago.token });
say(`Result: ${c.json.pedido.numero} metodo = ${st.json.pedido.metodo}, estado_pago = ${st.json.pedido.estado_pago}, total to collect at the door = ${st.json.pedido.total_fmt}`);
save('BUG-002-api-trace.txt');

// ---- BUG-003 ----
say('# Order body of 33 KB (the limit is 32 KB).\n');
await call('POST', '/api/pedido', { ...order('60770004', 'cod'), notas: 'x'.repeat(33 * 1024) });
say('# Same order with a normal size, for comparison.\n');
await call('POST', '/api/pedido', order('60770004', 'cod'));
save('BUG-003-api-trace.txt');

// ---- BUG-004 ----
say('# Payment webhook with a broken %-escape in the secret.\n');
await call('POST', '/api/pf/webhook/%E0%A4%A', {});
say('# Same with a plain wrong secret, for comparison.\n');
await call('POST', '/api/pf/webhook/wrong-secret', {});
await new Promise((r) => setTimeout(r, 300));
say('# Server log (stderr) at that moment:\n');
say(serverLog().split('\n').filter((l) => / err /.test(l)).slice(-8).join('\n'));
save('BUG-004-api-trace.txt');

// ---- BUG-005 ----
say('# Country check with keys every JavaScript object has.\n');
for (const k of ['mx', 'constructor', '__proto__', 'toString']) await call('GET', `/api/stock?pais=${k}`);
save('BUG-005-api-trace.txt');

// ---- BUG-006 ----
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
for (const [label, iso] of [['1000', '2026-12-15T10:00:00-05:00'], ['2000', '2026-12-15T20:00:00-05:00']] as const) {
  const ctx = await browser.newContext({ timezoneId: 'America/Panama', locale: 'es-PA', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date(iso) });
  await page.goto(`${BASE_A}/pa/`);
  const sec = page.getByRole('heading', { name: 'Navidad en casa' }).locator('..');
  await sec.scrollIntoViewIfNeeded();
  await sec.screenshot({ path: path.join(EVIDENCE, `BUG-006-dec15-${label}.png`) });
  const visible = await page.getByText('Pide antes del 15 de diciembre y te llega antes de Navidad.').isVisible();
  say(`${iso} (Panamá), browser date in UTC = ${new Date(iso).toISOString().slice(0, 10)}: notice visible = ${visible}`);
  await ctx.close();
}
await browser.close();
save('BUG-006-trace.txt');

stop();
console.log(`evidence written to ${path.relative(ROOT, EVIDENCE)}`);
process.exit(0);
