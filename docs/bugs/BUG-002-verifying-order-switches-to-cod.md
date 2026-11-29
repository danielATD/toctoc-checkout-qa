# BUG-002: an order whose payment is being verified can switch to cash on delivery, and the later payment confirmation is dropped

Summary: `/api/pago/contra-entrega` only refuses orders that are already "pagado". An order in "verificando" (the gateway said Aprobada but the check has not confirmed it yet) can be switched to cash on delivery, and when PagueloFácil then confirms the payment through the webhook, the server ignores it.

Severity: Medium. The customer pays online and is then asked to pay again in cash at the door (the order is now cash on delivery, so the Dropi Excel would carry `CON RECAUDO = SI` and the full price, `server.js:916`). Somebody has to notice and refund. It needs two things at once: a payment check that is not conclusive yet (the README says the relation between `Oper` and `codOper` is not documented, so this may not be rare with the real gateway) and the customer asking for cash on delivery meanwhile. The return page hides the "Pagar al recibir" button while verifying, so in the browser it takes a second tab that is still showing the failure screen, or a direct API call with the order token.

Environment: App commit `92c8b966fa775b6cc8e05f3bcb7207f34a8cb6eb`, local server, `PF_MOCK=1`.

Steps:

1. Create an online order (`POST /api/pedido`, `pago: "online"`). Keep `numero` and `token`.
2. `POST /api/pago/retorno` with `params: { Estado: "Aprobada", Oper: "NOT-YET-VISIBLE", TotalPagado: "26.99" }`. The simulator does not know that `Oper`, so the check is inconclusive and the order is "verificando" (same state as when the real query fails or is late).
3. `POST /api/pago/contra-entrega` with the number and token.
4. Send the payment webhook for that order: `POST /api/pf/webhook/<secret>` with `status: 1, operationType: "AUTH_CAPTURE", totalPay: "26.99", PARM_1: <numero>`.
5. Ask for the state: `POST /api/pago/estado`.

Expected: Step 3 is refused (409, like a paid order) while the payment is being verified, or the webhook in step 4 still records the payment and flags the conflict.

Actual: Step 3 answers 200 and the order becomes `metodo: cod`, `estado_pago: no_aplica`, total $29.99. Step 4 answers `{"ok":false,"reason":"el pedido no es de pago en línea"}` and nothing is written to the server log (only to the order's `pf_log`). Step 5 still says cash on delivery.

Evidence: `docs/bugs/evidence/BUG-002-api-trace.txt`. Covered by `tests/api/payment.spec.ts` › "an order in "verificando" cannot be switched to cash on delivery" (`test.fail`).

Suspected cause:
- `server.js:583`: the guard is `if (row.estado_pago === 'pagado')`; "verificando" passes.
- `server.js:608`: the webhook returns early when `metodo_pago !== 'online'`, without logging.
