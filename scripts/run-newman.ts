// npm run test:postman
// Starts the same local servers the Playwright suite uses, runs the Postman collection with Newman
// against server A, then checks server A's log for unexpected errors.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { BASE_A, ROOT } from '../support/env.ts';
import { unexpectedErrors } from '../support/server-log.ts';

const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts/start-app.ts')], {
  env: process.env, // carries the ports chosen by support/env.ts
  stdio: ['ignore', 'inherit', 'inherit'],
});
const stop = () => { if (app.exitCode === null) app.kill('SIGTERM'); };
process.on('exit', stop);

let up = false;
for (let i = 0; i < 1200 && !up && app.exitCode === null; i++) {
  try { up = (await fetch(`${BASE_A}/api/salud`)).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
}
if (!up) { console.error('store did not start, see logs/build.log and logs/server-a.log'); stop(); process.exit(1); }

const run = spawnSync(path.join(ROOT, 'node_modules/.bin/newman'), [
  'run', path.join(ROOT, 'postman/toctoc.postman_collection.json'),
  '-e', path.join(ROOT, 'postman/toctoc.postman_environment.json'),
  '--env-var', `baseUrl=${BASE_A}`,
  '--reporters', 'cli,junit', '--reporter-junit-export', path.join(ROOT, 'newman/junit.xml'),
  '--color', 'off',
], { stdio: 'inherit' });

const bad = unexpectedErrors('a');
if (bad.length) {
  console.error('\nServer A wrote unexpected errors during the Newman run:');
  for (const l of bad) console.error(`  ${l.time} ${l.text}`);
}
stop();
process.exit(run.status === 0 && !bad.length ? 0 : 1);
