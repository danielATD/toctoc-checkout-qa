// Runs after every other project. A server that printed an error nobody expected is a failure even
// when all the tests that caused it passed (for example a 500 that a test accepted by mistake).
import { test, expect } from '@playwright/test';
import { readLog, unexpectedErrors } from '../../support/server-log.ts';

for (const server of ['a', 'b'] as const) {
  test(`server ${server.toUpperCase()} wrote no unexpected errors`, () => {
    expect(readLog(server).length, 'the log should not be empty').toBeGreaterThan(0);
    const bad = unexpectedErrors(server).map((l) => `${l.time} ${l.text}`);
    expect(bad, `unexpected stderr lines in logs/server-${server}.log`).toEqual([]);
  });
}
