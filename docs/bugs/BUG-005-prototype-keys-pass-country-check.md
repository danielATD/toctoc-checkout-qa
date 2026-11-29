# BUG-005: `pais=constructor` (and other built-in object keys) passes the country check

Summary: `/api/stock?pais=constructor`, `__proto__` or `toString` answers 200 with `control: true`, where an unknown country like `mx` answers 400.

Severity: Low. No way was found to turn it into a wrong order: `/api/pedido` with `pais: "constructor"` still ends in 400 because that "country" has no products. It is a validation hole in a function that several routes share (`validarPedido`, the admin filters, `/api/stock`), so a later change could make it matter. The `control: true` answer is also simply false: there is no stock data for that key.

Environment: App commit `92c8b966fa775b6cc8e05f3bcb7207f34a8cb6eb`, local server with a stock file.

Steps:

1. `GET /api/stock?pais=mx` → 400 `País inválido` (correct).
2. `GET /api/stock?pais=constructor`.
3. Same with `__proto__` and `toString`.

Expected: 400 for all of them.

Actual: 200 `{"ok":true,"pais":"constructor","control":true,"agotados":[],...}` (same for the other two).

Evidence: `docs/bugs/evidence/BUG-005-api-trace.txt`. Covered by `tests/api/stock-and-health.spec.ts` › "object prototype keys are not countries" (`test.fail`).

Suspected cause: `server.js:50` builds `COUNTRIES` with `Object.fromEntries`, a plain object, so `COUNTRIES['constructor']` is `Object` and is truthy. The checks at `server.js:1116`, `331` and `721` use `COUNTRIES[cc]` as "is this a country". `stockData()[cc]` has the same problem (`server.js:163`, `1118`). `Object.hasOwn(COUNTRIES, cc)` or a `Map` would close it.
