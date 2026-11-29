# BUG-003: an order body over 32 KB gets no response instead of 413

Summary: For a body above the 32 KB limit the server means to answer 413, but it destroys the socket first, so the client sees "socket hang up".

Severity: Low. The store's own form cannot reach 32 KB (every field has a `maxlength`, at most 20 lines), so customers do not hit it. It matters for clients of the API and for monitoring: a 413 is a clear answer, a reset connection looks like the server is down. The checkout would show its generic "No pudimos registrar el pedido" message either way.

Environment: App commit `92c8b966fa775b6cc8e05f3bcb7207f34a8cb6eb`, local server on Node 22.

Steps:

1. `POST /api/pedido` with `Content-Type: application/json` and a valid order whose `notas` field is 33 KB long.

Expected: HTTP 413 with `{"ok":false,"error":"Cuerpo inválido"}`.

Actual: No response. Playwright reports `apiRequestContext.post: socket hang up (ECONNRESET)`, Node's `fetch` reports `fetch failed (UND_ERR_SOCKET)`, curl exits with code 52 (empty reply). Nothing is logged by the server.

Evidence: `docs/bugs/evidence/BUG-003-api-trace.txt`. Covered by `tests/api/order-limits.spec.ts` › "a body over 32 KB gets 413" (`test.fail`).

Suspected cause: `server.js:200`: `readBody` calls `req.destroy()` right after rejecting with status 413. Destroying the request also closes the socket, so the `json(res, 413, ...)` in `apiPedido` (`server.js:473`) has nowhere to write. Answering first and closing after, or just stop reading, would let the 413 out.
