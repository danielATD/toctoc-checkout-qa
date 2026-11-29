# BUG-004: a broken %-escape in the payment webhook path answers 500 and prints a stack trace

Summary: `POST /api/pf/webhook/%E0%A4%A` makes `decodeURIComponent` throw; the router answers 500 "Error interno" and logs a `URIError` stack trace, where any other wrong secret answers 404.

Severity: Low. No order or payment changes. Two small costs: anyone can fill the error log with stack traces from outside (the webhook path is public), and the 500 tells a scanner that this path is handled differently from a plain 404, which is what the code tries to avoid ("Secreto equivocado o sin configurar → 404").

Environment: App commit `92c8b966fa775b6cc8e05f3bcb7207f34a8cb6eb`, local server.

Steps:

1. `POST /api/pf/webhook/wrong-secret` with any body. Answer: 404 "No encontrado".
2. `POST /api/pf/webhook/%E0%A4%A` with any body.

Expected: 404, same as step 1, and nothing in stderr.

Actual: HTTP 500 `{"ok":false,"error":"Error interno"}`, and stderr gets `[error] URIError: URI malformed at decodeURIComponent ... at pfWebhook (server.js:597:18)`.

Evidence: `docs/bugs/evidence/BUG-004-api-trace.txt` (responses and the log lines). Covered by `tests/api/webhooks.spec.ts` › "a malformed secret in the path answers 404" (`test.fail`). The log check in `tests/log/server-log.spec.ts` lists this stack trace as expected and points here; when the bug is fixed, that entry can go.

Suspected cause: `server.js:597`: `decodeURIComponent(url.pathname.slice(...))` without a try/catch. `serveStatic` (`server.js:1073`) already guards the same call and answers 400.
