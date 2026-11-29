// Pay online with the local PagueloFácil simulator (PF_MOCK=1). The simulator creates the link, shows an
// approve/decline page and answers the verification query, so the server code runs the same path as with
// the real gateway except for the HTTP call itself.
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { adminLogin, crOrder, exportedOrder, mockPay, paOrder, payAction, postOrder } from '../../support/api.ts';
import { CR_WASHER, PROJECTOR } from '../../support/catalog.ts';
import { PF_WEBHOOK_SECRET } from '../../support/env.ts';

async function onlineOrder(request: Parameters<typeof postOrder>[0], tel: string) {
  const { res, json } = await postOrder(request, paOrder(tel, [{ id: PROJECTOR.id, qty: 1 }], { pago: 'online' }));
  expect(res.status()).toBe(200);
  expect(json.pago.metodo).toBe('online');
  expect(json.pago.url).toMatch(/\/pf-mock\/pagar\/\?code=LK-MOCK/);
  return { numero: json.pedido.numero as string, token: json.pago.token as string, url: json.pago.url as string };
}

test('approved payment: the return page call verifies it with the gateway and marks it paid', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  const params = await mockPay(request, o.url, true);
  expect(params.Estado).toBe('Aprobada');
  const { json } = await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params });
  expect(json.pedido.estado_pago).toBe('pagado');
  await adminLogin(request);
  const row = await exportedOrder(request, o.numero);
  expect(row?.estado_pago).toBe('pagado');
  expect(row?.cobro_usd).toBe('26.99');
});

test('declined payment ends as "rechazado"', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  const params = await mockPay(request, o.url, false);
  const { json } = await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params });
  expect(json.pedido.estado_pago).toBe('rechazado');
});

test('coming back without paying leaves the order "pendiente"', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  const { json } = await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params: {} });
  expect(json.pedido.estado_pago).toBe('pendiente');
});

test('a forged "Aprobada" in the return URL is not enough to mark it paid', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  const params = { Estado: 'Aprobada', TotalPagado: '26.99', Oper: 'FORGED-123', PARM_1: o.numero };
  const { json } = await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params });
  expect(json.pedido.estado_pago).not.toBe('pagado');
  expect(json.pedido.estado_pago).toBe('verificando');
});

test('the return call needs the order token', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  const params = await mockPay(request, o.url, true);
  for (const t of ['', '0'.repeat(32), o.token.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))]) {
    const { res } = await payAction(request, 'retorno', { pedido: o.numero, t, params });
    expect(res.status(), `token "${t}"`).toBe(404);
  }
});

test('after a decline the customer can retry with a new link and pay', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params: await mockPay(request, o.url, false) });
  const retry = await payAction(request, 'reintentar', { pedido: o.numero, t: o.token });
  expect(retry.json.url).toMatch(/LK-MOCK/);
  expect(retry.json.url).not.toBe(o.url);
  const { json } = await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params: await mockPay(request, retry.json.url, true) });
  expect(json.pedido.estado_pago).toBe('pagado');
});

test('after a decline the customer can switch to cash on delivery, without the discount', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params: await mockPay(request, o.url, false) });
  const { json } = await payAction(request, 'contra-entrega', { pedido: o.numero, t: o.token });
  expect(json.pedido.metodo).toBe('cod');
  expect(json.pedido.estado_pago).toBe('no_aplica');
  expect(json.pedido.total_fmt).toBe('$29.99');
});

test('a paid order cannot be switched to cash on delivery', async ({ request, phone }) => {
  const o = await onlineOrder(request, phone());
  await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params: await mockPay(request, o.url, true) });
  const { res } = await payAction(request, 'contra-entrega', { pedido: o.numero, t: o.token });
  expect(res.status()).toBe(409);
});

test('Costa Rica: the simulated gateway is asked for USD and the order ends paid', async ({ request, phone }) => {
  const { json } = await postOrder(request, crOrder(phone('cr'), [{ id: CR_WASHER.id, qty: 1 }], { pago: 'online' }));
  expect(json.ok).toBe(true);
  const params = await mockPay(request, json.pago.url, true);
  expect(params.TotalPagado).toBe('32.00'); // (17900 - 1500) / 512.5
  const r = await payAction(request, 'retorno', { pedido: json.pedido.numero, t: json.pago.token, params });
  expect(r.json.pedido.estado_pago).toBe('pagado');
  expect(r.json.pedido.total_fmt).toBe('₡16.400');
});

// BUG-001 (fixed in the store, kept as a regression test): the verification only checked that the operation
// existed, was approved and had the same amount, so one payment could mark several orders paid.
test('one approved payment cannot mark a second order as paid', { annotation: { type: 'issue', description: 'docs/bugs/BUG-001-payment-reused-across-orders.md' } }, async ({ request, phone }) => {
  const first = await onlineOrder(request, phone());
  const paid = await mockPay(request, first.url, true);
  await payAction(request, 'retorno', { pedido: first.numero, t: first.token, params: paid });
  const second = await onlineOrder(request, phone()); // same items, same amount, never paid
  const { json } = await payAction(request, 'retorno', { pedido: second.numero, t: second.token, params: { ...paid, PARM_1: second.numero } });
  expect(json.pedido.estado_pago).not.toBe('pagado');
});

// Same defect, other order of events: the unpaid order claims the operation before the paid order's own return call.
test('an unpaid order cannot claim the operation before the paid order does', { annotation: { type: 'issue', description: 'docs/bugs/BUG-001-payment-reused-across-orders.md' } }, async ({ request, phone }) => {
  const first = await onlineOrder(request, phone());
  const second = await onlineOrder(request, phone());
  const paid = await mockPay(request, first.url, true);
  const early = await payAction(request, 'retorno', { pedido: second.numero, t: second.token, params: { ...paid, PARM_1: second.numero } });
  expect(early.json.pedido.estado_pago).not.toBe('pagado');
  const own = await payAction(request, 'retorno', { pedido: first.numero, t: first.token, params: paid });
  expect(own.json.pedido.estado_pago).toBe('pagado');
});

// BUG-002: an order whose payment is being verified can be switched to cash on delivery. If the gateway then
// confirms the payment, the webhook is ignored and the customer pays again at the door.
test('an order in "verificando" cannot be switched to cash on delivery', { annotation: { type: 'issue', description: 'docs/bugs/BUG-002-verifying-order-switches-to-cod.md' } }, async ({ request, phone }) => {
  test.fail(true, 'BUG-002: the switch is accepted and the later webhook is ignored');
  const o = await onlineOrder(request, phone());
  // An Oper the gateway cannot confirm yet: this is how "verificando" looks when the query is not conclusive.
  const r = await payAction(request, 'retorno', { pedido: o.numero, t: o.token, params: { Estado: 'Aprobada', Oper: 'NOT-YET-VISIBLE', TotalPagado: '26.99' } });
  expect(r.json.pedido.estado_pago).toBe('verificando');
  const sw = await payAction(request, 'contra-entrega', { pedido: o.numero, t: o.token });
  const hook = await request.post(`/api/pf/webhook/${PF_WEBHOOK_SECRET}`, {
    data: { status: 1, operationType: 'AUTH_CAPTURE', totalPay: '26.99', codOper: 'NOT-YET-VISIBLE', PARM_1: o.numero },
  });
  expect.soft(sw.res.status(), 'switch to COD while verifying').toBe(409);
  expect((await hook.json()).ok, 'webhook confirming the payment').toBe(true);
});
