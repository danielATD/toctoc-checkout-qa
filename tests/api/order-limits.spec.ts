// Bad input, odd types, limits and abuse controls on POST /api/pedido.
import fs from 'node:fs';
import path from 'node:path';
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { adminLogin, crOrder, parseCsv, paOrder, postOrder } from '../../support/api.ts';
import { CR_LOC, NOT_IN_STOCK_FILE, PROJECTOR, SOLD_OUT_TWO, SOLD_OUT_ZERO } from '../../support/catalog.ts';
import { APP_DIR, BASE_A } from '../../support/env.ts';

test.describe('quantities', () => {
  const bad: [string, unknown][] = [['0', 0], ['-1', -1], ['11', 11], ['1.5', 1.5], ['1e9', 1e9], ['null', null], ['"abc"', 'abc'], ['missing', undefined]];
  for (const [label, qty] of bad) {
    test(`qty ${label} is rejected`, async ({ request, phone }) => {
      const { res, json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty }]));
      expect(res.status()).toBe(400);
      expect(json.error).toBe('Cantidad inválida.');
    });
  }

  test('qty 10 (the maximum) is accepted', async ({ request, phone }) => {
    const { res } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 10 }]));
    expect(res.status()).toBe(200);
  });

  // Not a defect, but worth knowing: Number() is used, so "2" and true are read as 2 and 1.
  test('numeric strings are coerced to numbers (current behaviour)', async ({ request, phone }) => {
    const { res, json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: '2' }]));
    expect(res.status()).toBe(200);
    expect(json.pedido.items[0].qty).toBe(2);
  });
});

test.describe('items', () => {
  test('an empty item list is rejected', async ({ request, phone }) => {
    const { res } = await postOrder(request, paOrder(phone(), []));
    expect(res.status()).toBe(400);
  });

  test('a product id that does not exist is rejected', async ({ request, phone }) => {
    const { res, json } = await postOrder(request, paOrder(phone(), [{ id: 'pa-000000', qty: 1 }]));
    expect(res.status()).toBe(400);
    expect(json.error).toMatch(/ya no está disponible/);
  });

  test('20 lines are accepted, 21 are rejected', async ({ request, phone }) => {
    const soldOut = new Set([SOLD_OUT_ZERO.id, SOLD_OUT_TWO.id, NOT_IN_STOCK_FILE.id]);
    const ids = (JSON.parse(fs.readFileSync(path.join(APP_DIR, 'data/pa/products.json'), 'utf8')) as { id: string }[])
      .map((p) => p.id).filter((id) => !soldOut.has(id));
    expect(ids.length).toBeGreaterThanOrEqual(21);
    const ok = await postOrder(request, paOrder(phone(), ids.slice(0, 20).map((id) => ({ id, qty: 1 }))));
    expect(ok.res.status()).toBe(200);
    const tooMany = await postOrder(request, paOrder(phone(), ids.slice(0, 21).map((id) => ({ id, qty: 1 }))));
    expect(tooMany.res.status()).toBe(400);
  });
});

test.describe('countries', () => {
  test('a Panamá product in a Costa Rica order is rejected', async ({ request, phone }) => {
    const { res } = await postOrder(request, crOrder(phone('cr'), [{ id: PROJECTOR.id, qty: 1 }]));
    expect(res.status()).toBe(400);
  });

  test('Costa Rica location ids in a Panamá order are rejected', async ({ request, phone }) => {
    const body = paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]);
    const a = CR_LOC.alajuela;
    body.entrega = { provincia_id: a.id, ciudad_id: a.cantonWithDistricts.id, district_id: a.cantonWithDistricts.district.id, direccion: 'Calle de prueba 123' };
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores).toHaveProperty('ciudad_id');
  });

  test('an unknown country is rejected', async ({ request, phone }) => {
    const { res, json } = await postOrder(request, { ...paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]), pais: 'mx' });
    expect(res.status()).toBe(400);
    expect(json.error).toBe('País inválido.');
  });
});

test.describe('request format', () => {
  test('GET is not allowed', async ({ request }) => {
    const res = await request.get('/api/pedido');
    expect(res.status()).toBe(405);
    expect(res.headers()['allow']).toBe('POST');
  });

  test('a body that is not JSON content-type gets 415', async ({ request }) => {
    const res = await request.post('/api/pedido', { data: 'pais=pa', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    expect(res.status()).toBe(415);
  });

  for (const [label, raw] of [['broken JSON', '{"pais":'], ['null', 'null'], ['a number', '42'], ['an array', '[]']]) {
    test(`${label} as body gets 400`, async ({ request }) => {
      const res = await request.post('/api/pedido', { data: raw, headers: { 'Content-Type': 'application/json' } });
      expect(res.status()).toBe(400);
    });
  }

  test('wrong types inside the body do not crash the server', async ({ request }) => {
    const res = await request.post('/api/pedido', {
      data: { pais: 'pa', items: [{ id: 123, qty: {} }], cliente: 'x', entrega: [1, 2], atribucion: 'y' },
    });
    expect(res.status()).toBe(400);
  });

  test('an Origin that is not the store gets 403', async ({ request, phone }) => {
    const res = await request.post('/api/pedido', { data: paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]), headers: { Origin: 'https://evil.example' } });
    expect(res.status()).toBe(403);
  });

  test('the store Origin is allowed', async ({ request, phone }) => {
    const res = await request.post('/api/pedido', { data: paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]), headers: { Origin: BASE_A } });
    expect(res.status()).toBe(200);
  });

  // BUG-003: the server means to answer 413 but destroys the socket first, so the client gets no answer.
  test('a body over 32 KB gets 413', { annotation: { type: 'issue', description: 'docs/bugs/BUG-003-large-body-no-413.md' } }, async ({ request, phone }) => {
    test.fail(true, 'BUG-003: connection is closed without a response');
    const body = paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }], { notas: 'x'.repeat(33 * 1024) });
    const res = await request.post('/api/pedido', { data: body }).catch((e: Error) => e);
    expect(res instanceof Error ? `no response: ${res.message.split('\n')[0]}` : res.status()).toBe(413);
  });
});

test.describe('abuse controls', () => {
  test('honeypot: a filled "website" field answers ok but stores nothing', async ({ request, phone }) => {
    const tel = phone();
    const { res, json } = await postOrder(request, paOrder(tel, [{ id: PROJECTOR.id, qty: 1 }], { website: 'http://spam.example' }));
    expect(res.status()).toBe(200);
    expect(json.pedido.numero).toBe('PEDIDO-RECIBIDO');
    await adminLogin(request);
    const rows = parseCsv(await (await request.get('/admin/pedidos.csv?pruebas=1')).text());
    expect(rows.filter((r) => r.telefono === tel)).toHaveLength(0);
  });

  test('the same event_id from the same IP returns the same order (double click)', async ({ request, phone }) => {
    const body = paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }], { event_id: `dbl-${Date.now()}-${Math.random().toString(36).slice(2)}` });
    const first = await postOrder(request, body);
    const second = await postOrder(request, body);
    expect(second.json.pedido.numero).toBe(first.json.pedido.numero);
  });

  test('the same event_id from another IP creates a separate order', async ({ request, phone, clientIp }) => {
    const body = paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }], { event_id: `ip-${Date.now()}-${Math.random().toString(36).slice(2)}` });
    const first = await postOrder(request, body);
    const res = await request.post('/api/pedido', { data: body, headers: { 'X-Real-IP': clientIp.replace(/^10\./, '11.') } });
    expect((await res.json()).pedido.numero).not.toBe(first.json.pedido.numero);
  });

  test('a 7th order from one IP within 10 minutes gets 429', async ({ request, phone }) => {
    for (let i = 0; i < 6; i++) {
      const { res } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]));
      expect(res.status(), `order ${i + 1}`).toBe(200);
    }
    const { res, json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]));
    expect(res.status()).toBe(429);
    expect(res.headers()['retry-after']).toBe('600');
    expect(json.ok).toBe(false);
  });

  test('a 4th order with the same phone within 24 h gets 429, even from other IPs', async ({ request, phone, clientIp }) => {
    const tel = phone();
    for (let i = 0; i < 3; i++) {
      const res = await request.post('/api/pedido', { data: paOrder(tel, [{ id: PROJECTOR.id, qty: 1 }]), headers: { 'X-Real-IP': `${clientIp.replace(/^10\./, '12.')}${i}` } });
      expect(res.status(), `order ${i + 1}`).toBe(200);
    }
    const res = await request.post('/api/pedido', { data: paOrder(tel, [{ id: PROJECTOR.id, qty: 1 }]), headers: { 'X-Real-IP': clientIp.replace(/^10\./, '13.') } });
    expect(res.status()).toBe(429);
  });

  test('more than 40 attempts from one IP in 10 minutes get 429, even invalid ones', async ({ request }) => {
    for (let i = 0; i < 40; i++) {
      const res = await request.post('/api/pedido', { data: { pais: 'mx' } });
      expect(res.status()).toBe(400);
    }
    const res = await request.post('/api/pedido', { data: { pais: 'mx' } });
    expect(res.status()).toBe(429);
  });
});
