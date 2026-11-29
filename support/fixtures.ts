import { test as base, expect } from '@playwright/test';
import { PROMO_ON_ISO } from './env.ts';
import { lineCount, linesSince } from './server-log.ts';

let seq = 0;
const pad = (n: number, w: number) => String(n).padStart(w, '0');

type ApiFixtures = {
  /** A client IP of its own for this test, sent as X-Real-IP (the server runs with TRUST_PROXY=1, like behind nginx). */
  clientIp: string;
  /** A valid phone number nobody else in this run uses (the server allows 3 orders per phone in 24 h). */
  phone: (cc?: 'pa' | 'cr') => string;
  /** On failure, attaches what the servers logged while the test ran. */
  serverLog: void;
};

export const apiTest = base.extend<ApiFixtures>({
  clientIp: async ({}, use, testInfo) => {
    seq++;
    await use(`10.${testInfo.workerIndex % 250}.${(seq >> 8) & 255}.${seq & 255}`);
  },
  phone: async ({}, use, testInfo) => {
    await use((cc = 'pa') => {
      seq++;
      // PA mobile: 6 + 7 digits. CR: 8 digits starting with 8.
      return (cc === 'pa' ? '6' : '8') + pad(testInfo.workerIndex % 100, 2) + pad(seq % 100000, 5);
    });
  },
  extraHTTPHeaders: async ({ clientIp }, use) => {
    await use({ 'X-Real-IP': clientIp });
  },
  serverLog: [async ({}, use, testInfo) => {
    const a = lineCount('a');
    const b = lineCount('b');
    await use();
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('server-a.log (during this test)', { body: linesSince('a', a), contentType: 'text/plain' });
      await testInfo.attach('server-b.log (during this test)', { body: linesSince('b', b), contentType: 'text/plain' });
    }
  }, { auto: true }],
});

type E2EFixtures = {
  /** Browser clock. Defaults to a moment inside the promo, the same time server A uses. null = real clock. */
  clockAt: string | null;
  /** Uncaught exceptions in the page. The test fails if any happened. */
  pageErrors: string[];
};

export const test = apiTest.extend<E2EFixtures>({
  clockAt: [PROMO_ON_ISO, { option: true }],
  page: async ({ page, clockAt }, use) => {
    if (clockAt) await page.clock.install({ time: new Date(clockAt) });
    await use(page);
  },
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
    expect(errors, 'uncaught JavaScript errors in the store pages').toEqual([]);
  }, { auto: true }],
});

export { expect };
