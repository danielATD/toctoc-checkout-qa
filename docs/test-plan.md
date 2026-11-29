# Test plan: Toc Toc checkout

Scope: the order and payment path of the Toc Toc store (eltoctoc.com) at the app commit in `app.lock` (`d6c6a66`; the defects were found on `92c8b96`). Everything runs locally against a copy of the app. Production, the VPS and the real payment gateway are never touched.

## What the store does and where the money is

Toc Toc sells to Panamá (USD) and Costa Rica (colones, no decimals). The site is static HTML built by `build.js`. A small Node server (`server.js`, SQLite) takes the orders, serves an admin page and exports the orders for Dropi, the dropshipping supplier that ships them.

The default is cash on delivery: nobody pays anything when ordering, and the courier collects the total at the door. So the order record is the product. If the total in it is wrong, the courier collects the wrong amount. If the phone or address is wrong, the package comes back and the shipping is lost. There is also "pay now online" through a PagueloFácil payment link, with a $3 (PA) or ₡1,500 (CR) discount. A paid order is exported to Dropi with `CON RECAUDO = NO`, which tells the courier not to collect anything.

Money is lost when:

- the charged price is not the catalog price (too low loses margin, too high gets refused at the door);
- the 2-unit offer, the Christmas promo or its end date are applied differently in the browser and on the server;
- an order is stored with data the courier cannot use (bad phone, city without cash on delivery, wrong district);
- a sold-out product is ordered;
- an order is marked paid without a real payment, or a paid order is collected again;
- the order never gets stored and the customer thinks it did, or it is stored twice.

## Risks and how each one is covered

Likelihood and impact are my judgment from reading the code, not measured.

| Risk | Who pays | Likelihood | Impact | Coverage |
|---|---|---|---|---|
| Server uses a price sent by the browser | Store | Low | High | API `order-pricing` (tampered `price`, `total`, `descuento`), Postman, mutation M1 |
| 2-unit offer computed differently in browser and server | Store or customer | Medium | High | E2E `cart-and-totals` (product page = cart = checkout = CSV), API offers for 1 to 4 units, mutation M2 |
| Promo price still charged after Dec 26, or browser still shows it | Store / customer trust | Medium | High | API on server B (after the promo), E2E `promo` with `page.clock` crossing the end, mutations M3 and M4 |
| Phone or address the courier cannot use | Store (return shipping) | Medium | Medium | API `order-validation` (PA and CR phone rules), E2E `checkout-validation`, mutation M5 |
| City without cash on delivery, city from another province, district from another canton | Store | Low | Medium | API `order-validation`, E2E (Los Santos list, CR districts) |
| Sold-out product ordered | Store / customer | Medium | Medium | API 409 for stock 0, 2 and missing, stock 3 allowed; E2E sold-out page, cart cleanup and stale stock list (409 in the UI); mutation M6 |
| Order marked paid without a payment | Store | Medium | High | API forged return URL, missing or wrong token; E2E hand-made return URL; mutation M7. Found BUG-001 (fixed) |
| Customer pays online and again at the door | Customer, then store | Low | Medium | API switch to cash on delivery (after decline: allowed, without discount; after paid: 409); mutation M8. Found BUG-002 |
| Payment webhook accepts a wrong amount or operation | Store | Low | High | API `webhooks` (status, amount, operation type, unknown order, cash order, idempotency), Postman, mutation M9 |
| Prepaid order exported to Dropi as "collect cash" | Customer | Low | High | API: unpaid online orders left out of the Excel, `CON RECAUDO` column read from the file; mutation M10 |
| Order lost on a network error, or duplicated by a double click | Store | Medium | High | E2E `checkout-errors` (aborted request keeps the form, retry works), E2E double click, API same `event_id` |
| Rate limit blocks real customers or lets a flood through | Store | Medium | Medium | API: 7th order per IP, 4th per phone, 41st attempt get 429; E2E shows the "too many orders" message. Not load tested |
| Customer data visible without the admin token | Customers | Low | High | API `admin` (login page only, CSV/Excel/API 401, forged cookie, login limit), E2E admin login |
| CSV opened in Excel runs a formula from a customer name | Store | Low | Medium | API formula-injection test |
| Colones shown with decimals or wrong USD conversion | Customer (CR) | Low | Medium | API and E2E `costa-rica` (₡32.900, rounding up to $33.96) |
| Server errors that no test notices | Everyone | Medium | Medium | `server-log` project fails on any unexpected stderr line; logs attached to failing tests |

## What is not tested, and why

- The real PagueloFácil gateway. There is no sandbox account yet (README "Pendiente"), and the suite must not move money. The simulator (`PF_MOCK=1`) replaces the HTTP calls only, so the server's own decisions are tested, but not what the real `MerchantTransactions` answer looks like.
- Dropi: the Excel upload and the stock download. The suite checks the file the admin produces, not what Dropi does with it.
- WhatsApp links and messages, the Meta Pixel and PostHog. They do not change an order. (The app has its own `qa/qa-analitica.js` for the analytics events.)
- The production setup: nginx, HTTPS, the prefix mode (`PUBLIC_PREFIX=/tienda`), `COOKIE_SECURE`.
- Browser autofill filling the hidden honeypot field (`website`). If it happened, the order would be dropped silently while the customer sees "Pedido recibido". I could not make Chromium autofill it on purpose, so it is listed here instead of tested.
- Load, concurrency between several server processes (the limits live in memory of one process), and real carrier-grade NAT.
- Safari and Firefox. The store is designed for phones first, so the second project is a Pixel 7 viewport in Chromium, not a real phone browser.
- Visual layout and accessibility beyond what the locators need (labels, roles, accessible descriptions).

## Test data and environment

- `scripts/start-app.ts` builds the app once and starts two servers on free ports, each with its own temporary SQLite file:
  - Server A: `NOW_OVERRIDE=2026-12-10T12:00-05:00` (promo on) and a stock file where `pa-5872` has 0 units, `pa-9056` has 2, `pa-2539` has exactly 3, `pa-5737` is missing, `cr-373` has 0, everything else 50.
  - Server B: `NOW_OVERRIDE=2026-12-27T08:00-05:00` (promo over) and no stock file.
  - Both: `PF_MOCK=1`, `TRUST_PROXY=1`, `ALLOWED_ORIGINS` set to their own origin, an order webhook pointing to a local receiver, test-only tokens from `support/env.ts`.
- The browser clock is set to the same moment as server A by default (`clockAt` fixture), so the suite gives the same result on any calendar day.
- Products and expected prices are in `support/catalog.ts`, written by hand from `data/*/products.json` at the pinned commit. The tests do not import the app's `pricing.js`, so a pricing bug cannot make test and app agree.
- Rate limit: the server allows 6 orders per IP every 10 minutes. Each test gets its own `X-Real-IP` (accepted because of `TRUST_PROXY=1`, which is how production runs behind nginx) and its own phone number. The limits stay on and have their own tests.

## Entry and exit criteria

Entry: the app at the commit in `app.lock` builds (`logs/build.log`), and `/api/salud` answers on both servers.

Exit, for a change to the checkout to be considered tested:

- `npm run typecheck`, `npm test` (both browser projects, API and the log check) and `npm run test:postman` pass;
- no test fails on its own when the suite runs 3 times in a row;
- every known defect is either fixed or still marked with `test.fail()` and a link to its report;
- `npm run mutations` still detects every planted fault.

## Testability findings

- Server time can only be changed with `NOW_OVERRIDE` for the whole process. Testing "before" and "after" the promo needs two server processes.
- The limits (6 orders per IP, 3 per phone, 40 attempts) are constants in `server.js`. They can only be worked around by giving each test its own IP through `X-Real-IP`.
- The totals box (`Subtotal`, `Total a pagar al recibir`) is made of plain `div`s and `span`s, with nothing that ties the label to the amount. Tests reach the amount as the parent of the label (`Checkout.totalRow`). A `<dl>` or a table would give a real relation.
- The product's title, price and offers have no landmark or label, and the related products below repeat the same texts ("Antes $49.99", "-40%"). Tests scope to the parent of the `<h1>`.
- The order number on the thank-you page is not tied to its label "Tu número de pedido"; tests find it by its shape (`/^PA-\d+$/`).
- The price in the mobile sticky bar has no label, so the tests check the chosen offer on the checkout instead.
- The order API returns the order number but not the internal id that the admin APIs need. Tests derive it from the number (`PA-1005` is id 5), which depends on the numbering rule in `server.js:510`.
- After "Pagar en línea" the page leaves for the gateway at once, so Chromium drops the `/api/pedido` response body. Tests read it on the way through with `page.route` and `route.fetch`.
- Server log lines are plain text without a request id, and most of them do not include the client IP, so a log line cannot be tied to the test that caused it. Failing tests get the lines written during their run attached instead.

## Observations (design decisions worth a conversation, not defects)

- When online payment is enabled, "Paga ahora en línea" is preselected. The store's promise is "pay on delivery", and the preselected option changes the total and the button text.
- If the browser shows the promo price but the server is already past the end (wrong phone clock, cached page), the server charges the regular price without warning. The customer sees the real amount only on the thank-you page ("Ten listos $49.99"). The request does not carry the total the customer saw, so the server cannot notice. Covered by `promo.spec.ts`.
- `qty` is read with `Number()`, so `"2"` and `true` are accepted as 2 and 1. The same product in two lines is merged and capped at 10 without an error (6 + 6 becomes 10). The store's own UI cannot send either.
- A repeated `event_id` from the same IP returns the first order, even if the cart changed between the two attempts.
- `/api/stock` is cached for 5 minutes by the browser. The server's 409 covers the gap, and the UI handles it (tested).
- A failed order webhook (`WEBHOOK_URL`) is logged once and not retried.
- The rate limits and the PagueloFácil simulator live in memory; a restart clears them.
