// /api/salud, /api/stock and the server-side sold-out check. Server A reads the stock file written by
// scripts/start-app.ts; server B has no stock file.
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { paOrder, postOrder } from '../../support/api.ts';
import { NOT_IN_STOCK_FILE, PROJECTOR, SOLD_OUT_TWO, SOLD_OUT_ZERO, STOCK_EXACTLY_THREE } from '../../support/catalog.ts';
import { BASE_B } from '../../support/env.ts';

test('/api/salud answers ok', async ({ request }) => {
  const res = await request.get('/api/salud');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test('/api/stock lists stock 0, stock 2 and missing products as sold out, and stock 3 as available', async ({ request }) => {
  const res = await request.get('/api/stock?pais=pa');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toBe('public, max-age=300');
  const body = await res.json();
  expect(body.control).toBe(true);
  expect([...body.agotados].sort()).toEqual([NOT_IN_STOCK_FILE.id, SOLD_OUT_ZERO.id, SOLD_OUT_TWO.id].sort());
  expect(body.agotados).not.toContain(STOCK_EXACTLY_THREE.id);
  // quantities are not published: only these fields come back
  expect(Object.keys(body).sort()).toEqual(['actualizado', 'agotados', 'control', 'ok', 'pais']);
});

test('without a stock file everything is for sale', async ({ request }) => {
  const body = await (await request.get(`${BASE_B}/api/stock?pais=pa`)).json();
  expect(body).toMatchObject({ ok: true, control: false, agotados: [] });
});

test('an unknown country gets 400', async ({ request }) => {
  expect((await request.get('/api/stock?pais=mx')).status()).toBe(400);
  expect((await request.get('/api/stock')).status()).toBe(400);
});

// BUG-005: COUNTRIES is a plain object, so inherited keys pass the "is this a country" check.
test('object prototype keys are not countries', { annotation: { type: 'issue', description: 'docs/bugs/BUG-005-prototype-keys-pass-country-check.md' } }, async ({ request }) => {
  test.fail(true, 'BUG-005: answers 200 with control:true');
  for (const key of ['constructor', '__proto__', 'toString']) {
    expect.soft((await request.get(`/api/stock?pais=${key}`)).status(), key).toBe(400);
  }
});

test.describe('the server rejects sold-out products even if the browser lets them through', () => {
  for (const p of [SOLD_OUT_ZERO, SOLD_OUT_TWO, NOT_IN_STOCK_FILE]) {
    test(`${p.id} gets 409 with the id in "agotados"`, async ({ request, phone }) => {
      const { res, json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }, { id: p.id, qty: 1 }]));
      expect(res.status()).toBe(409);
      expect(json.agotados).toEqual([p.id]);
    });
  }

  test('stock exactly 3 can be ordered', async ({ request, phone }) => {
    const { res } = await postOrder(request, paOrder(phone(), [{ id: STOCK_EXACTLY_THREE.id, qty: 1 }]));
    expect(res.status()).toBe(200);
  });
});
