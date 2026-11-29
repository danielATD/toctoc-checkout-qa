// npm run mutations            (all)      npm run mutations -- M3 M7    (only some)
// Plants one fault at a time in a COPY of the app (.mutants/<id>), runs the Playwright suite and the
// Newman collection against it, and records which tests failed. A fault that no test notices means the
// suite has a hole. The original .app is never modified.
// Output: docs/mutation-results.json (raw) and docs/mutation-check.md (table; the notes column is kept).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, '.app');
const WORK = path.join(ROOT, '.mutants');

type Mutation = { id: string; title: string; file: string; find: string; replace: string };

export const MUTATIONS: Mutation[] = [
  {
    id: 'M1', title: 'Server uses the price sent by the browser', file: 'server.js',
    find: 'const p = P.effective(data.products.get(id), promoOn);',
    replace: 'const p0 = P.effective(data.products.get(id), promoOn); const cp = (body.items.find((x) => x && x.id === id) || {}).price; const p = cp != null ? { ...p0, price: Number(cp), offers: [] } : p0;',
  },
  {
    id: 'M2', title: '2-unit offers are ignored (browser and server, shared pricing.js)', file: 'lib/pricing.js',
    find: 'if (q >= 2 && q <= 50 && isFinite(p) && p > 0)',
    replace: 'if (q >= 3 && q <= 50 && isFinite(p) && p > 0)',
  },
  {
    id: 'M3', title: 'Promo never ends on the server', file: 'lib/catalog.js',
    find: 'if (!Number.isFinite(fin) || now > fin) return null;',
    replace: 'if (!Number.isFinite(fin)) return null;',
  },
  {
    id: 'M4', title: 'Promo never ends in the browser (open page keeps promo prices)', file: 'src/app.js',
    find: 'if (left <= 0) { endPromo(); return; }',
    replace: 'if (left <= 0) { return; }',
  },
  {
    id: 'M5', title: 'Server accepts any phone number', file: 'server.js',
    find: 'if (!new RegExp(cfg.phone.pattern).test(tel))',
    replace: 'if (!tel)',
  },
  {
    id: 'M6', title: 'Server lets sold-out products through', file: 'server.js',
    find: 'if (agotados.has(id) && !sinStock.includes(id)) sinStock.push(id);',
    replace: '/* stock check removed */',
  },
  {
    id: 'M7', title: 'Return URL with Estado=Aprobada marks the order paid without asking the gateway', file: 'server.js',
    find: '        row = await tryVerify(row, ip);\n      } else if',
    replace: "        row = markPaid(row, 'retorno', ip);\n      } else if",
  },
  {
    id: 'M8', title: 'Switching to cash on delivery keeps the online discount', file: 'server.js',
    find: "descuento = 0, total = subtotal + envio, cobro_usd = NULL",
    replace: "descuento = 0, total = total, cobro_usd = NULL",
  },
  {
    id: 'M9', title: 'Payment webhook does not check the amount', file: 'lib/pagos.js',
    find: "if (txCents({ totalPay: body.totalPay }) !== cents) return { ok: false, reason: 'totalPay no coincide' };",
    replace: '/* amount check removed */',
  },
  {
    id: 'M10', title: 'Dropi Excel asks the courier to collect cash on orders already paid online', file: 'server.js',
    find: "r.metodo_pago === 'online' ? 'NO' : 'SI'",
    replace: "'SI'",
  },
];

type Failed = { project: string; title: string; file: string };
type Result = { id: string; title: string; where: string; playwright: { failed: Failed[]; passed: number; seconds: number }; newman: { failed: boolean; seconds: number } };

function lineOf(text: string, needle: string): number {
  return text.slice(0, text.indexOf(needle)).split('\n').length;
}

function prepare(m: Mutation | null): { dir: string; where: string } {
  const dir = path.join(WORK, m ? m.id : 'baseline');
  fs.rmSync(dir, { recursive: true, force: true });
  // .cache holds the generated thumbnails, so the build of the copy takes about a second instead of ~40 s
  fs.cpSync(APP, dir, { recursive: true, filter: (src) => !/[/\\](\.git|dist|var)$/.test(src) });
  if (!m) return { dir, where: '' };
  const file = path.join(dir, m.file);
  const text = fs.readFileSync(file, 'utf8');
  const count = text.split(m.find).length - 1;
  if (count !== 1) throw new Error(`${m.id}: expected the target text once in ${m.file}, found ${count}`);
  fs.writeFileSync(file, text.replace(m.find, m.replace));
  return { dir, where: `${m.file}:${lineOf(text, m.find)}` };
}

function childEnv(dir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, TOCTOC_APP_DIR: dir, TOCTOC_LOG_DIR: path.join(dir, 'qa-logs') };
  delete env.TOCTOC_PORT_A; delete env.TOCTOC_PORT_B; delete env.TOCTOC_PORT_HOOK;
  return env;
}

type JsonSuite = { suites?: JsonSuite[]; specs?: { title: string; file: string; tests: { projectName: string; status: string }[] }[]; title: string };

function runPlaywright(dir: string): Result['playwright'] {
  const out = path.join(dir, 'pw-results.json');
  const t0 = Date.now();
  spawnSync(path.join(ROOT, 'node_modules/.bin/playwright'), ['test', '--reporter=json', `--output=${path.join(dir, 'test-results')}`], {
    cwd: ROOT, env: { ...childEnv(dir), PLAYWRIGHT_JSON_OUTPUT_FILE: out }, stdio: ['ignore', 'ignore', 'inherit'],
  });
  const seconds = Math.round((Date.now() - t0) / 100) / 10;
  const failed: Failed[] = [];
  let passed = 0;
  const walk = (s: JsonSuite, prefix: string[]) => {
    for (const sp of s.specs || []) {
      for (const t of sp.tests) {
        // "unexpected" = failed when it should pass, or passed when it is marked test.fail()
        if (t.status === 'unexpected') failed.push({ project: t.projectName, title: [...prefix, sp.title].join(' > '), file: sp.file });
        else if (t.status === 'expected') passed++;
      }
    }
    for (const c of s.suites || []) walk(c, c.title && !c.title.endsWith('.ts') ? [...prefix, c.title] : prefix);
  };
  const report = JSON.parse(fs.readFileSync(out, 'utf8')) as { suites: JsonSuite[] };
  report.suites.forEach((s) => walk(s, []));
  return { failed, passed, seconds };
}

function runNewman(dir: string): Result['newman'] {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts/run-newman.ts')], {
    cwd: ROOT, env: childEnv(dir), stdio: 'ignore',
  });
  return { failed: r.status !== 0, seconds: Math.round((Date.now() - t0) / 100) / 10 };
}

const only = process.argv.slice(2);
const list = MUTATIONS.filter((m) => !only.length || only.includes(m.id));
fs.mkdirSync(WORK, { recursive: true });

const results: Result[] = [];
for (const m of [null, ...list]) {
  const id = m ? m.id : 'baseline';
  const { dir, where } = prepare(m);
  process.stdout.write(`${id} ${m ? m.title : '(no fault)'} ... `);
  const playwright = runPlaywright(dir);
  const newman = runNewman(dir);
  results.push({ id, title: m ? m.title : 'No fault (the copy must pass)', where, playwright, newman });
  console.log(`${playwright.failed.length} Playwright tests failed, Newman ${newman.failed ? 'failed' : 'passed'} (${playwright.seconds}s + ${newman.seconds}s)`);
  if (!m && (playwright.failed.length || newman.failed)) {
    console.error('The unmutated copy does not pass; fix that first. Failed:', playwright.failed.map((f) => f.title));
    process.exit(1);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

const rawFile = path.join(ROOT, 'docs/mutation-results.json');
const previous: Result[] = fs.existsSync(rawFile) ? JSON.parse(fs.readFileSync(rawFile, 'utf8')).results : [];
const merged = [...previous.filter((p) => !results.some((r) => r.id === p.id)), ...results]
  .sort((a, b) => (a.id === 'baseline' ? -1 : b.id === 'baseline' ? 1 : Number(a.id.slice(1)) - Number(b.id.slice(1))));
fs.writeFileSync(rawFile, JSON.stringify({ ranAt: new Date().toISOString(), appCommit: fs.readFileSync(path.join(ROOT, 'app.lock'), 'utf8').trim(), results: merged }, null, 2) + '\n');
console.log(`wrote ${path.relative(ROOT, rawFile)}`);

// Table between the markers in docs/mutation-check.md (the rest of that file is written by hand)
const md = path.join(ROOT, 'docs/mutation-check.md');
if (fs.existsSync(md)) {
  const rows = merged.filter((r) => r.id !== 'baseline').map((r) => {
    const names = [...new Set(r.playwright.failed.map((f) => f.title))];
    const detail = names.length ? names.slice(0, 3).map((n) => n.replace(/\|/g, '/')).join('<br>') + (names.length > 3 ? `<br>and ${names.length - 3} more` : '') : 'not detected';
    return `| ${r.id} | ${r.title} | \`${r.where}\` | ${r.playwright.failed.length} | ${detail} | ${r.newman.failed ? 'yes' : 'no'} |`;
  });
  const base = merged.find((r) => r.id === 'baseline');
  const table = [
    `Baseline (no fault): ${base ? `${base.playwright.passed} Playwright tests as expected, Newman ${base.newman.failed ? 'failed' : 'passed'}` : 'not run'}.`,
    '',
    '| Id | Fault planted | Where | Playwright tests that failed | Which (first 3) | Newman failed |',
    '|---|---|---|---|---|---|',
    ...rows,
  ].join('\n');
  const text = fs.readFileSync(md, 'utf8');
  const out = text.replace(/<!-- table:start -->[\s\S]*<!-- table:end -->/, `<!-- table:start -->\n${table}\n<!-- table:end -->`);
  fs.writeFileSync(md, out);
  console.log('updated docs/mutation-check.md');
}
