# toctoc-checkout-qa

[![ci](https://github.com/danielATD/toctoc-checkout-qa/actions/workflows/ci.yml/badge.svg)](https://github.com/danielATD/toctoc-checkout-qa/actions/workflows/ci.yml)

Tests for the checkout of [Toc Toc](https://eltoctoc.com), my online store for Panamá and Costa Rica. Customers order on the site and pay in cash when the package arrives, or pay online with a card through a payment link. A dropshipping supplier (Dropi) ships the orders. The store went live in November 2026.

The store is cash on delivery first, so the order record is what gets shipped and collected. A wrong total, a phone the courier cannot call or an order that never got saved is money lost. This suite tries to catch that before a change goes live. It runs the real store code locally, against a temporary database and a payment simulator. It never touches the live site.

## What it covers

Measured on the commit in `app.lock`:

| Part | Size | Result |
|---|---|---|
| API tests (Playwright `request`, `tests/api/`) | 122 tests | pass; 4 of them are known defects marked `test.fail()` |
| Browser tests (`tests/e2e/`), run on desktop Chromium and on a Pixel 7 viewport | 39 tests, 77 runs (one is mobile only) | pass; 1 known defect, marked `test.fail()` on both |
| Server log check (`tests/log/`) | 2 tests | pass |
| Postman collection with Newman (`postman/`) | 25 requests, 33 assertions | pass |
| Planted faults (`npm run mutations`) | 10 | 10 of 10 detected in the final run; the first run missed one and a test was added ([docs/mutation-check.md](docs/mutation-check.md)) |

A full run (typecheck, Playwright, Newman) takes a bit over a minute on my laptop, build and server start included. Retries are off, so a flaky test shows up as a failure. One test was flaky while the suite was being written; the cause and the fix are in [docs/ai-notes.md](docs/ai-notes.md).

The browser tests follow the customer through product page, offers, cart, checkout (Panamá and Costa Rica, with province, city or canton and district), cash on delivery, online payment approved, declined and abandoned, sold-out products, the end of the Christmas promo with a moving browser clock, network errors and the admin. The API tests go further on the server rules: tampered prices, validation, limits, payment return and webhook, admin access and the exports.

The test plan explains what each area protects and what is left out: [docs/test-plan.md](docs/test-plan.md).

## Defects found

Each one was reproduced and has a report with steps and evidence. While a defect is open, its test is marked `test.fail()` and links to the report, so the suite stays green without hiding it. BUG-001 has been fixed in the store since; its test lost the marker and stays as a regression test, with a second one for the other order of events.

| Report | Severity | Summary |
|---|---|---|
| [BUG-001](docs/bugs/BUG-001-payment-reused-across-orders.md) | High, fixed | One approved online payment could mark a second order as paid |
| [BUG-002](docs/bugs/BUG-002-verifying-order-switches-to-cod.md) | Medium | An order whose payment is being verified can switch to cash on delivery; the later confirmation is dropped |
| [BUG-003](docs/bugs/BUG-003-large-body-no-413.md) | Low | An order body over 32 KB gets no response instead of 413 |
| [BUG-004](docs/bugs/BUG-004-webhook-bad-escape-500.md) | Low | A broken %-escape in the payment webhook path answers 500 with a stack trace |
| [BUG-005](docs/bugs/BUG-005-prototype-keys-pass-country-check.md) | Low | `pais=constructor` passes the country check |
| [BUG-006](docs/bugs/BUG-006-christmas-notice-utc-date.md) | Low | The "order before Dec 15" notice disappears at 19:00 on Dec 15 in Panamá |

`npm run repro` replays all six against a fresh local server and rewrites `docs/bugs/evidence/`.

## Running it

The store's code is in a private repository, so the suite cannot run without read access to it. With access:

```bash
npm ci
npx playwright install chromium
npm run app:fetch          # clones the store into .app at the commit in app.lock
npm run typecheck
npm test                   # Playwright: API, desktop Chromium, mobile Chromium, server log check
npm run test:postman       # the same API through the Postman collection, with Newman
npm run mutations          # plants 10 faults one at a time and records which tests notice (15 to 25 min)
```

`npm run app:fetch` uses `git@github.com:danielATD/tienda-dropi.git`; `APP_REPO=/path/to/a/clone npm run app:fetch` works with a local clone. If Playwright's Chromium cannot be downloaded, `CHROMIUM_PATH=/usr/bin/chromium npm test` uses the system browser (local only, CI does not set it). Node 22.13 or newer is needed (the store uses `node:sqlite`).

CI (`.github/workflows/ci.yml`) runs typecheck, Playwright and Newman on every push and pull request, and uploads the HTML report, traces and server logs as an artifact. It needs one secret, `APP_DEPLOY_KEY`: the private half of a read-only deploy key added to `danielATD/tienda-dropi`. `app.lock` pins the store commit, so a run is reproducible; changing that SHA is how the suite moves to a newer version of the store.

### How the app is started

`scripts/start-app.ts` (the Playwright `webServer`) builds the site once and starts two servers on free ports, each with its own temporary SQLite file and the PagueloFácil simulator (`PF_MOCK=1`):

- server A at 2026-12-10, inside the Christmas promo, with a stock file where a few products are sold out;
- server B at 2026-12-27, after the promo, without a stock file.

Both get their time from `NOW_OVERRIDE`, and the browser clock is set to match, so the results do not depend on the day the suite runs.

### Rate limit

The store allows 6 orders per IP every 10 minutes and 3 per phone a day. The limits stay on. The servers run with `TRUST_PROXY=1`, as in production behind nginx, so they take the client IP from `X-Real-IP`. Every test sends its own `X-Real-IP` and uses its own phone number, the way different customers would. The limits have their own tests that hit them on purpose.

### Reading the server log when a test fails

Everything the two servers print goes to `logs/server-a.log` and `logs/server-b.log`, one line per entry: time, `out` or `err`, then the text. `console.warn` and `console.error` from `server.js` are the `err` lines. The log does not say which test caused a line, so:

1. Open the failing test in the HTML report (`npm run report`). The lines the servers wrote while that test ran are attached as `server-a.log (during this test)`. Tests run in parallel, so other tests' lines can be mixed in.
2. Look for the order number the test created (`[pedido] PA-1042 pa $49.99 ...`), then for `err` lines near it. `[error]` followed by a stack trace means the server threw and answered 500.
3. Warnings that some test causes on purpose (`[limite]`, `[spam]`, `[admin] login fallido`, `[pf-webhook] ...`) are listed in `support/server-log.ts`. Any other `err` line makes the `server-log` project fail at the end of the run, even if every test passed.
4. `logs/build.log` has the output of `build.js` (a broken build shows up there first).

## Folders

```
app.lock                 store commit the suite runs against
playwright.config.ts     projects: api, desktop-chromium, mobile-chromium, server-log
scripts/
  start-app.ts           build + two servers + order webhook receiver (Playwright webServer)
  run-newman.ts          same servers, then the Postman collection
  mutations.ts           planted faults, writes docs/mutation-results.json and the table in docs/mutation-check.md
  repro-bugs.ts          replays the bug reports, writes docs/bugs/evidence/
  fetch-app.sh           puts the store in .app at the commit in app.lock
support/                 fixtures (client IP, phone, clock, logs), page objects, API helpers, test data
tests/api/               HTTP tests with Playwright's request
tests/e2e/               browser tests, run on desktop and on a Pixel 7 viewport
tests/log/               fails on unexpected server errors
postman/                 collection and environment for Newman
docs/                    test plan, bug reports, mutation check, notes on AI use
```

## Notes on AI

AI was used to list test ideas and to draft test code, and everything it produced was run against the app before it was kept. Which ideas were kept and dropped, and the places where generated tests were wrong, are in [docs/ai-notes.md](docs/ai-notes.md).

## What I would do next

1. Fix BUG-002 in the store, the other defect about money, and drop its `test.fail()` marker.
2. Run the payment tests once against the PagueloFácil sandbox, and save the real answers of the transaction query as fixtures for the simulator. Today `verify()` guesses the shape of that answer.
3. Add a WebKit project with an iPhone viewport. The store is designed for phones first, and Safari is not covered.
4. Ask for the limits and the server clock to be configurable per request or by environment in test mode. The suite could then run on one server instead of two, and test the limit reset and the 12-hour admin session.
