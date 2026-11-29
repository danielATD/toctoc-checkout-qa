# Notes on the use of AI in this suite

## How it was used

AI was used in this suite for two things: to list test ideas from the store's source code (`server.js`, `lib/`, `src/`, the store README and the old puppeteer scripts in `qa/`), and to draft test code faster. Nothing it produced was kept without running it against the app.

The rules the work followed:

- Expected prices are typed in `support/catalog.ts` from the product files, not computed with the app's own `pricing.js`, so a pricing bug cannot be copied into the oracle.
- Every defect in `docs/bugs/` was reproduced against the running app before it was written down, and has a test marked `test.fail()` that keeps failing until it is fixed (BUG-001 is fixed, so its test is now a plain regression test). `npm run repro` replays all of them and rewrites the evidence files; for BUG-001 it writes a separate after-fix trace.
- The numbers in the README and in `docs/mutation-check.md` come from real runs (`test-results/results.json`, `docs/mutation-results.json`).
- The suite was checked against itself: `npm run mutations` plants faults in a copy of the app and records which tests notice.

## Candidate test ideas

The list below was generated from the source code before and while writing the tests. KEEP means there is a test for it now (the file is named); the other rows say why it was left out.

| # | Idea | Decision | Where, or why not |
|---|---|---|---|
| 1 | 1 unit at the promo price | KEEP | api/order-pricing |
| 2 | 2-unit offer applied | KEEP | api/order-pricing, e2e/cart-and-totals |
| 3 | 3 units = offer + 1 unit | KEEP | api/order-pricing |
| 4 | 4 units = two offers | KEEP | api/order-pricing |
| 5 | Product without an offer: unit price x quantity | KEEP | api/order-pricing |
| 6 | Two products, each with its offer | KEEP | api/order-pricing |
| 7 | Same product in two lines is merged before the offer | KEEP | api/order-pricing |
| 8 | `price`, `total`, `descuento` from the client are ignored | KEEP | api/order-pricing, Postman |
| 9 | CSV export shows the server-computed total | KEEP | api/order-pricing |
| 10 | Online discount applied once, by the server | KEEP | api/order-pricing, e2e/cart-and-totals |
| 11 | Discount never bigger than the subtotal (`Math.min`) | DROP | Every product costs more than $3 / ₡1,500; unreachable without changing the data |
| 12 | Shipping fee added when configured | DROP | Behaviour the app does not have today: `shipping.fee` is 0 in both countries |
| 13 | After the promo: unit at the regular price | KEEP | api/order-pricing (server B) |
| 14 | After the promo: offer at `qty x regular x 0.85`, rounded down to .99 | KEEP | api/order-pricing, e2e/promo |
| 15 | Offer with an explicit `regular` in the data | DROP | No product has `regular` set |
| 16 | CR totals in whole colones, `₡32.900` | KEEP | api/order-pricing, e2e/costa-rica |
| 17 | CR 3 units = offer + 1 | KEEP | api/order-pricing |
| 18 | CR online amount converted to USD, rounded up | KEEP | api/order-pricing, api/payment, e2e/costa-rica |
| 19 | CR online minimum of $1.00 | DROP | Unreachable: the cheapest CR product is far above $1 |
| 20 | Float rounding in `toMinor` (29.99 x 100) | DROP | Duplicate: every price assertion already depends on it |
| 21 | Open page switches to regular prices when the promo ends | KEEP | e2e/promo (`page.clock.fastForward`) |
| 22 | Fresh page after the end shows regular prices | KEEP | e2e/promo |
| 23 | Browser still in promo, server past it: server charges regular | KEEP | e2e/promo |
| 24 | The exact millisecond of `fin` (server uses `>`, browser `<`) | DROP | A 1 ms window; no realistic order lands on it |
| 25 | Countdown text updates every minute | DROP | Low risk, text only |
| 26 | "Order before Dec 15" notice hides after the 15th | KEEP | e2e/promo, found BUG-006 |
| 27 | `NOW_OVERRIDE` ignored with `NODE_ENV=production` | DROP | Needs a third server started with production flags; left for later |
| 28 | Panamá phone formats (mobile, landline, prefix, length) | KEEP | api/order-validation |
| 29 | Costa Rica phone formats | KEEP | api/order-validation |
| 30 | `+507` typed in the checkout is accepted | KEEP | e2e/checkout-validation |
| 31 | A CR order with a Panamá phone is rejected | DROP | Wrong idea, see below: the formats overlap |
| 32 | Name and last name need 2 letters | KEEP | api/order-validation |
| 33 | Address needs 8 characters | KEEP | api/order-validation, e2e/checkout-validation |
| 34 | All field errors come back together | KEEP | api/order-validation |
| 35 | City from another province | KEEP | api/order-validation |
| 36 | City without cash on delivery | KEEP | api/order-validation, e2e/checkout-validation |
| 37 | Province that does not exist | KEEP | api/order-validation |
| 38 | CR district required when the canton has districts | KEEP | api/order-validation, e2e/checkout-validation |
| 39 | CR district from another canton | KEEP | api/order-validation |
| 40 | CR canton without districts needs none | KEEP | api/order-validation, e2e/checkout-validation |
| 41 | District stored with id and name | KEEP | api/order-validation, e2e/costa-rica |
| 42 | Panamá checkout has no district field | KEEP | e2e/checkout-validation |
| 43 | Control characters stripped from text fields | DROP | Low risk |
| 44 | Long text silently cut at 60/300/500 characters | DROP | Low risk; the form has `maxlength` |
| 45 | Bad quantities: 0, -1, 11, 1.5, 1e9, null, "abc", missing | KEEP | api/order-limits |
| 46 | Quantity 10 accepted | KEEP | api/order-limits |
| 47 | Quantity "2" coerced to 2 | KEEP | api/order-limits (documents current behaviour) |
| 48 | 6 + 6 of the same product capped at 10 without an error | DROP | The UI cannot send it; written as an observation in the test plan |
| 49 | Empty item list | KEEP | api/order-limits |
| 50 | 20 lines accepted, 21 rejected | KEEP | api/order-limits |
| 51 | Product id that does not exist | KEEP | api/order-limits, Postman |
| 52 | Panamá product in a Costa Rica order | KEEP | api/order-limits |
| 53 | Costa Rica location ids in a Panamá order | KEEP | api/order-limits |
| 54 | Unknown country | KEEP | api/order-limits |
| 55 | Built-in object keys (`constructor`) as country | KEEP | api/stock-and-health, found BUG-005 |
| 56 | GET on `/api/pedido` | KEEP | api/order-limits |
| 57 | Non-JSON content type | KEEP | api/order-limits, Postman |
| 58 | Broken JSON, `null`, a number, an array | KEEP | api/order-limits |
| 59 | Wrong types inside the body | KEEP | api/order-limits |
| 60 | Foreign `Origin` refused, store `Origin` allowed | KEEP | api/order-limits |
| 61 | Body over 32 KB answers 413 | KEEP | api/order-limits, found BUG-003 |
| 62 | Honeypot field: fake success, nothing stored | KEEP | api/order-limits |
| 63 | Same `event_id` from the same IP returns the same order | KEEP | api/order-limits, e2e/cash-on-delivery (double click) |
| 64 | Same `event_id` from another IP is a new order | KEEP | api/order-limits |
| 65 | 7th order from one IP in 10 minutes | KEEP | api/order-limits, e2e/checkout-errors |
| 66 | 4th order from one phone in 24 h | KEEP | api/order-limits |
| 67 | 41st attempt from one IP | KEEP | api/order-limits |
| 68 | Limits reset after the window | DROP | The limiter uses `Date.now()` directly; it would mean waiting 10 minutes |
| 69 | Browser autofill fills the honeypot | DROP | Could not make Chromium autofill it on purpose; listed in the test plan |
| 70 | `/api/stock` lists stock 0, 2 and missing, not 3 | KEEP | api/stock-and-health, Postman |
| 71 | `/api/stock` does not publish quantities | KEEP | api/stock-and-health |
| 72 | No stock file: everything for sale | KEEP | api/stock-and-health (server B) |
| 73 | Half-written stock file: last good one is kept | DROP | Needs rewriting the stock file in the middle of a parallel run |
| 74 | Server answers 409 for each kind of sold-out product | KEEP | api/stock-and-health, Postman |
| 75 | Stock exactly 3 can be ordered | KEEP | api/stock-and-health, e2e/stock |
| 76 | Sold-out product page disables the buttons | KEEP | e2e/stock |
| 77 | Sold-out item removed from the cart at checkout | KEEP | e2e/stock |
| 78 | Stale stock list in the browser: the 409 removes the item | KEEP | e2e/stock |
| 79 | Costa Rica sold-out product | DROP | Duplicate: same function as Panamá |
| 80 | Approved payment ends "pagado" | KEEP | api/payment, e2e/online-payment, Postman |
| 81 | Declined payment ends "rechazado" | KEEP | api/payment, e2e/online-payment |
| 82 | Back without paying: "pendiente" | KEEP | api/payment, e2e/online-payment |
| 83 | Forged `Estado=Aprobada` is not enough | KEEP | api/payment, e2e/online-payment, Postman |
| 84 | Return call without token or with a wrong token | KEEP | api/payment, Postman |
| 85 | Retry after a decline: new link, then paid | KEEP | api/payment, e2e/online-payment |
| 86 | Switch to cash on delivery after a decline, without discount | KEEP | api/payment, e2e/online-payment |
| 87 | Paid order cannot switch to cash on delivery | KEEP | api/payment |
| 88 | Order in "verificando" cannot switch to cash on delivery | KEEP | api/payment, found BUG-002 |
| 89 | One payment's `Oper` used for another order | KEEP | api/payment, found BUG-001 |
| 90 | Costa Rica online order paid in USD | KEEP | api/payment, e2e/costa-rica |
| 91 | Two payment links paid for the same order | DROP | The double charge happens at the gateway; nothing to observe without it |
| 92 | Real `MerchantTransactions` answer shapes (`txList`) | DROP | Impossible to check without the real gateway |
| 93 | Pixel `Purchase` only after the payment is confirmed | DROP | Analytics, out of scope |
| 94 | Return page polls while "verificando" | DROP | Low risk, UI only |
| 95 | Webhook with a wrong secret answers 404 | KEEP | api/webhooks, Postman |
| 96 | GET on the webhook answers 405 | KEEP | api/webhooks |
| 97 | Valid webhook marks paid; repeating it changes nothing | KEEP | api/webhooks, Postman |
| 98 | Order number found in `description` | KEEP | api/webhooks |
| 99 | `status` 0, an amount one cent short, a refund operation | KEEP | api/webhooks (amount also in Postman) |
| 100 | Webhook for an unknown order | KEEP | api/webhooks |
| 101 | Webhook for a cash-on-delivery order | KEEP | api/webhooks |
| 102 | Broken %-escape in the webhook path | KEEP | api/webhooks, found BUG-004 |
| 103 | Outgoing order webhook signed with HMAC | KEEP | api/webhooks |
| 104 | Order saved even if the outgoing webhook is down | DROP | Needs a server whose receiver is down; not worth a third process |
| 105 | `/admin` without a session shows no customer data | KEEP | api/admin |
| 106 | CSV and Excel without a session: 401 | KEEP | api/admin, Postman |
| 107 | Admin API without a session: 401 | KEEP | api/admin |
| 108 | Forged session cookie | KEEP | api/admin |
| 109 | Wrong admin token | KEEP | api/admin, e2e/cash-on-delivery, Postman |
| 110 | 9th login attempt blocked | KEEP | api/admin |
| 111 | Session cookie is HttpOnly and SameSite=Strict | KEEP | api/admin, Postman |
| 112 | CSV has the BOM and the fields Dropi needs | KEEP | api/admin |
| 113 | CSV formula injection | KEEP | api/admin |
| 114 | Admin changes need the `X-Admin` header | KEEP | api/admin |
| 115 | Invalid order state refused | KEEP | api/admin |
| 116 | Dropi Excel needs a country and is a real .xlsx | KEEP | api/admin |
| 117 | Unpaid online orders left out of the Dropi Excel | KEEP | api/admin |
| 118 | Admin pages send `no-store`, `DENY` and a CSP | KEEP | api/admin |
| 119 | State change from the admin page is saved | KEEP | e2e/cash-on-delivery |
| 120 | Session expires after 12 h | DROP | Server time cannot be moved per test |
| 121 | Test orders hidden unless "Ver pruebas" | DROP | Low risk for money |
| 122 | Customer text with HTML is escaped in the admin page | KEEP | api/admin |
| 123 | "Marcar pagado" by hand with a note | DROP | Admin-only action, low risk |
| 124 | Batch "Cargado en Dropi" touches only the listed ids | DROP | Low risk |
| 125 | Product page = cart = checkout = stored order | KEEP | e2e/cart-and-totals |
| 126 | + and - in the cart move between unit price and offer | KEEP | e2e/cart-and-totals |
| 127 | Cart survives a reload | KEEP | e2e/cart-and-totals |
| 128 | Cart emptied after the order | KEEP | e2e/cart-and-totals |
| 129 | Quantities edited on the checkout update the total and button | KEEP | e2e/cart-and-totals |
| 130 | Online and cash totals when switching the payment option | KEEP | e2e/cart-and-totals |
| 131 | "Pedir ahora" does not touch the cart | KEEP | e2e/cash-on-delivery |
| 132 | Mobile sticky "Pedir ahora" keeps the chosen offer | KEEP | e2e/checkout-errors (mobile project only) |
| 133 | Network failure: message, form kept, retry works | KEEP | e2e/checkout-errors |
| 134 | Empty submit marks every field and sends nothing | KEEP | e2e/checkout-validation |
| 135 | Phone error clears once fixed | KEEP | e2e/checkout-validation |
| 136 | City disabled until a province is chosen | KEEP | e2e/checkout-validation |
| 137 | Product search | DROP | No effect on orders or money |
| 138 | Cart synced between tabs | DROP | Low risk |
| 139 | Thank-you page shows the number and the server total | KEEP | e2e/cash-on-delivery, e2e/promo |
| 140 | Full Costa Rica order with district | KEEP | e2e/costa-rica |
| 141 | No unexpected errors in the server log | KEEP | log/server-log |
| 142 | Prefix mode `/tienda` behind nginx | DROP | Production setup, out of scope (test plan) |
| 143 | Dropi Excel: `CON RECAUDO` is NO for paid online orders and SI for cash | KEEP | api/admin, added after mutation M10 escaped |

143 ideas, 115 kept and 28 dropped. Several kept ideas share one test file, and some are covered at two levels (API and browser) on purpose: the API test shows the server rule, the browser test shows that the customer sees the same number.

## Where the generated tests were wrong

These happened while building the suite. Each one was caught by running the test, not by review.

1. Phone formats overlap between countries. A generated test expected a Costa Rica order with a Panamá mobile number (`6xxxxxxx`) to be rejected. The server accepted it, correctly: Costa Rica mobiles also start with 6 and the CR rule is `^[2-8]\d{7}$`. The test was removed (idea 31).
2. Wrong default payment option. The first browser tests looked for "Total a pagar al recibir" right after opening the checkout. With online payment enabled, "Paga ahora en línea" is preselected and the row says "Total a pagar ahora", so 2 tests failed with "element not found" on both projects (4 failures). The tests now assert the default and pick cash on delivery explicitly.
3. Response body after navigation. The online-payment helper read the `/api/pedido` answer with `waitForResponse().json()`. The checkout leaves for the gateway as soon as the answer arrives, Chromium drops the body, and all 10 tests failed with "No resource with given identifier found". Fixed with `page.route` and `route.fetch`.
4. Same text in two places. Promo checks used `page.getByText('Antes $49.99')` and hit strict-mode errors, because the related products under the main one repeat the text. Scoped to the product block (testability finding in the plan).
5. A check that kept failing for the wrong reason. "No strike-through after the promo" searched for visible text starting with "Antes " and always found one: the FAQ heading "Antes de pedir". The prices were right; the locator was wrong. It now looks for `Antes $`.
6. A "bad" value that was valid. The Postman request meant to send an invalid phone used `7123456`, which is a valid 7-digit Panamá landline. The server created an order. Changed to `71234567` (8 digits must start with 6).
7. Naive CSV parsing. The Postman check split each CSV line on commas. The address cell is quoted and contains a comma, so the "total" column landed on the Dropi product id (11378 instead of 49.99). It now splits quoted cells properly.
8. A flaky test. "/api/stock does not publish quantities" looked for the number 50 (units in the stock file) in the JSON text. It failed once, when the `actualizado` timestamp was `19:29:50.638Z`. It now checks the exact list of fields in the answer. In the 3 full runs after the fix nothing failed on its own.
9. A check of the checker that proved nothing. To confirm the `server-log` project catches errors, one expected log pattern was removed and the suite was run. The flaky test above failed in that run, so Playwright skipped `server-log` (it depends on the other projects) and the check said nothing. It was redone after the fix: `server-log` failed with the `URIError` stack trace, as it should, and the pattern was put back.
10. A gap found by the suite's own check. The first version only read the Dropi Excel's header (the order numbers), never its cells. Mutation M10, which makes every row say `CON RECAUDO = SI`, passed every test. A small `.xlsx` reader (`support/xlsx.ts`) and a test for that column were added (idea 143), see `docs/mutation-check.md`.
