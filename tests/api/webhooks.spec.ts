// Two webhooks:
//  1. incoming, from PagueloFácil: POST /api/pf/webhook/<secret>. The secret in the path is the only auth.
//  2. outgoing, to WEBHOOK_URL on every new order, signed with HMAC-SHA256 in X-Signature.
import crypto from 'node:crypto';
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { paOrder, payAction, postOrder } from '../../support/api.ts';
import { PROJECTOR } from '../../support/catalog.ts';
import { BASE_HOOK, ORDER_WEBHOOK_SECRET, PF_WEBHOOK_SECRET } from '../../support/env.ts';

const HOOK = `/api/pf/webhook/${PF_WEBHOOK_SECRET}`;

async function onlineOrder(request: Parameters<typeof postOrder>[0], tel: string) {
  const { json } = await postOrder(request, paOrder(tel, [{ id: PROJECTOR.id, qty: 1 }], { pago: 'online' }));
  return { numero: json.pedido.numero as string, token: json.pago.token as string };
}
const paid = (numero: string, extra: Record<string, unknown> = {}) => ({
  status: 1, operationType: 'AUTH_CAPTURE', totalPay: '26.99', codOper: `OP-${numero}`, PARM_1: numero, ...extra,
});

test.describe('PagueloFácil webhook', () => {
  test('a wrong secret answers 404, as if the route did not exist', async ({ request, phone }) => {
    const o = await onlineOrder(request, phone());
    const res = await request.post('/api/pf/webhook/not-the-secret', { data: paid(o.numero) });
    expect(res.status()).toBe(404);
    const st = await payAction(request, 'estado', { pedido: o.numero, t: o.token });
    expect(st.json.pedido.estado_pago).toBe('pendiente');
  });

  test('GET with the right secret answers 405', async ({ request }) => {
    expect((await request.get(HOOK)).status()).toBe(405);
  });

  test('a valid notification marks the order paid, and repeating it changes nothing', async ({ request, phone }) => {
    const o = await onlineOrder(request, phone());
    const first = await request.post(HOOK, { data: paid(o.numero) });
    expect(await first.json()).toEqual({ ok: true });
    const again = await request.post(HOOK, { data: paid(o.numero) });
    expect(await again.json()).toEqual({ ok: true, ya: true });
    const st = await payAction(request, 'estado', { pedido: o.numero, t: o.token });
    expect(st.json.pedido.estado_pago).toBe('pagado');
  });

  test('the order number can also come in "description"', async ({ request, phone }) => {
    const o = await onlineOrder(request, phone());
    const res = await request.post(HOOK, { data: paid(o.numero, { PARM_1: undefined, description: `Toc Toc ${o.numero}` }) });
    expect((await res.json()).ok).toBe(true);
  });

  for (const [label, extra, reason] of [
    ['status 0', { status: 0 }, 'status distinto de 1'],
    ['an amount one cent short', { totalPay: '26.98' }, 'totalPay no coincide'],
    ['a refund operation', { operationType: 'REVERSE' }, 'operationType no es un cobro'],
  ] as const) {
    test(`${label} does not mark the order paid`, async ({ request, phone }) => {
      const o = await onlineOrder(request, phone());
      const res = await request.post(HOOK, { data: paid(o.numero, extra) });
      expect(await res.json()).toEqual({ ok: false, reason });
      const st = await payAction(request, 'estado', { pedido: o.numero, t: o.token });
      expect(st.json.pedido.estado_pago).toBe('pendiente');
    });
  }

  test('a notification for an unknown order is answered without changing anything', async ({ request }) => {
    const res = await request.post(HOOK, { data: paid('PA-999999') });
    expect(await res.json()).toEqual({ ok: false, reason: 'pedido no encontrado' });
  });

  test('a cash-on-delivery order is never marked paid by the webhook', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]));
    const res = await request.post(HOOK, { data: paid(json.pedido.numero, { totalPay: '29.99' }) });
    expect(await res.json()).toEqual({ ok: false, reason: 'el pedido no es de pago en línea' });
  });

  // BUG-004: decodeURIComponent throws on a bad %-escape and the router answers 500 with a stack trace in the log.
  test('a malformed secret in the path answers 404', { annotation: { type: 'issue', description: 'docs/bugs/BUG-004-webhook-bad-escape-500.md' } }, async ({ request }) => {
    test.fail(true, 'BUG-004: answers 500');
    const res = await request.post('/api/pf/webhook/%E0%A4%A', { data: {} });
    expect(res.status()).toBe(404);
  });
});

test.describe('order webhook (outgoing)', () => {
  test('every new order is posted with a valid HMAC signature and the server-computed total', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 2, price: 0.01 }]));
    const numero = json.pedido.numero;
    let hit: { signature: string; body: string } | undefined;
    await expect.poll(async () => {
      const all = (await (await request.get(`${BASE_HOOK}/received`)).json()) as { signature: string; body: string }[];
      hit = all.find((h) => JSON.parse(h.body).pedido.numero === numero);
      return !!hit;
    }, { timeout: 5000 }).toBe(true);
    const expected = 'sha256=' + crypto.createHmac('sha256', ORDER_WEBHOOK_SECRET).update(hit!.body).digest('hex');
    expect(hit!.signature).toBe(expected);
    const payload = JSON.parse(hit!.body);
    expect(payload.evento).toBe('pedido.nuevo');
    expect(payload.pedido.total).toBe(4999); // minor units
    expect(payload.pedido.items[0].dropi_id).toBe(PROJECTOR.dropiId);
  });
});
