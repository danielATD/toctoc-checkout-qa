# BUG-001: one approved online payment can mark a second order as paid

Status: Fixed in the store on 2026-11-29 (app commit `d6c6a66`). The report below describes commit `92c8b96`, where it was found.

Summary: The payment check accepts any approved operation with the same amount, so the operation number from one paid order makes another unpaid order "pagado".

Severity: High. A paid order goes to Dropi with `CON RECAUDO = NO`, so the courier delivers without collecting. With one real payment of $26.99 a customer can get two (or more) orders delivered for free after the first. The only thing the customer needs is the `Oper` value, which is in their own browser's return URL after paying.

Environment: App commit `92c8b966fa775b6cc8e05f3bcb7207f34a8cb6eb` (see `app.lock`), local server with `PF_MOCK=1`, `PF_ENV=sandbox`, Node 22. Reproduced with the PagueloFácil simulator. The simulator only replaces the HTTP call to PagueloFácil; the decision is made by the same `verify()` code that runs in production.

Steps:

1. Create order A with `pago: "online"` for 1 projector (`POST /api/pedido`). It answers a payment link and a token.
2. Pay A in the simulator (Aprobar). The redirect back carries `Oper=MOCK-...` and `Estado=Aprobada`.
3. Create order B, also online, for the same product (same amount, $26.99). Do not pay it.
4. Call `POST /api/pago/retorno` for B with B's own number and token, and `params: { Estado: "Aprobada", Oper: <A's Oper>, TotalPagado: "26.99" }`.

Expected: B stays "verificando" or "pendiente": operation A belongs to order A.

Actual: B answers `estado_pago: "pagado"`. A paid online order is exported to Dropi with `CON RECAUDO = NO` (`server.js:916`; that column is checked in `tests/api/admin.spec.ts`), so once B is confirmed it would ship without collecting.

Evidence: `docs/bugs/evidence/BUG-001-api-trace.txt` (full request and response log). Covered by `tests/api/payment.spec.ts` › "one approved payment cannot mark a second order as paid" (`test.fail` until the fix).

Suspected cause:
- `server.js:562`: the return call stores the `Oper` sent by the browser on the order (`pf_oper`) when it has none yet.
- `lib/pagos.js:100-102` (`verify`): the query result is filtered by `codOper` and accepted when it is approved and `txCents(tx) === cents`. Nothing compares the transaction with this order (`description` "Toc Toc PA-1003", or `PARM_1`). The webhook path does check the order number (`server.js:602-604`), the return path does not.
- Nothing stops the same `pf_oper` from being stored on two orders.

A possible fix, for whoever owns the code: only accept a transaction whose description or PARM_1 names this order, and reject an `Oper` already stored on another order.

What the fix does:
- The return call refuses an `Oper` that already paid another order.
- `verify` skips a transaction whose description or `PARM_1` names a different order.
- When an order is confirmed, any unpaid order that had stored the same `Oper` goes back to "pendiente". The webhook does the same from its side, because it says which order the operation belongs to.

A second test covers the other order of events, where the unpaid order sends the `Oper` before the paid order's own return call: "an unpaid order cannot claim the operation before the paid order does".

Still open: the real transaction query has not been recorded yet, so it is not known whether its answer names the order. If it does not, the first check and the webhook are what protect the store.
