# BUG-006: the "order before December 15" notice disappears at 19:00 on December 15 (Panamá)

Summary: The notice is compared with today's date in UTC, so in Panamá (UTC-5) it is hidden from 19:00 on the 15th, and in Costa Rica (UTC-6) from 18:00, while the configured last day is the 15th.

Severity: Low. No price or order changes. It removes a delivery promise ("te llega antes de Navidad") during the evening of its last day, when people shop on their phones. It is shown on the home page and the Christmas pages.

Environment: App commit `92c8b966fa775b6cc8e05f3bcb7207f34a8cb6eb`, site built during the promo, Chromium with `timezoneId: America/Panama`, browser clock set with Playwright's `page.clock`.

Steps:

1. Set the browser clock to 2026-12-15 10:00 Panamá time and open `/pa/`. The Navidad section shows "Pide antes del 15 de diciembre y te llega antes de Navidad."
2. Set the clock to 2026-12-15 20:00 Panamá time and open `/pa/` again.

Expected: The notice is still shown: `christmas.until` is `2026-12-15` and the code hides it only when today is after that date.

Actual: The notice is hidden. At 20:00 in Panamá it is already 2026-12-16 in UTC.

Evidence: `docs/bugs/evidence/BUG-006-dec15-1000.png` (notice shown) and `BUG-006-dec15-2000.png` (gone), plus `BUG-006-trace.txt`. Covered by `tests/e2e/promo.spec.ts` › "is still shown on the last day" (`test.fail`, both projects). The 10:00 and Dec 16 cases pass.

Suspected cause: `src/app.js:431`: `var today = new Date().toISOString().slice(0, 10);` gives the UTC date. `build.js:505` does the same at build time. The country config already has `timezone: 'America/Panama'`, which could be used to get the local date.
