// The server must compute every price from products.json and its own clock. These tests send orders
// straight to /api/pedido, sometimes with fields a tampered browser could add, and check what is stored.
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { adminLogin, crOrder, exportedOrder, paOrder, postOrder } from '../../support/api.ts';
import { AIR_FRYER, CR_CAMERA, CR_WASHER, DOUBLE_PROJECTOR, PROJECTOR } from '../../support/catalog.ts';
import { BASE_B } from '../../support/env.ts';

test.describe('quantity offers (server A, promo on)', () => {
  for (const [qty, cents] of Object.entries(PROJECTOR.promoCents)) {
    test(`${qty} x projector costs ${cents} cents`, async ({ request, phone }) => {
      const { res, json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: Number(qty) }]));
      expect(res.status()).toBe(200);
      expect(Math.round(json.pedido.total * 100)).toBe(cents);
    });
  }

  test('a product without an offer is just unit price x quantity', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: AIR_FRYER.id, qty: 2 }]));
    expect(Math.round(json.pedido.total * 100)).toBe(AIR_FRYER.promoCents[2]);
  });

  test('two products, each with its own offer, add up', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 2 }, { id: DOUBLE_PROJECTOR.id, qty: 2 }]));
    expect(Math.round(json.pedido.total * 100)).toBe(PROJECTOR.promoCents[2] + DOUBLE_PROJECTOR.promoCents[2]);
  });

  test('the same product in two lines is merged before the offer is applied', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }, { id: PROJECTOR.id, qty: 1 }]));
    expect(json.pedido.items).toHaveLength(1);
    expect(Math.round(json.pedido.total * 100)).toBe(PROJECTOR.promoCents[2]);
  });
});

test.describe('the server does not trust prices from the client', () => {
  test('price, total and discount fields in the request are ignored', async ({ request, phone }) => {
    const body = paOrder(phone(), [{ id: PROJECTOR.id, qty: 2, price: 0.01 }], {
      total: 0.01, subtotal: 0.01, descuento: 49.98, envio: -10,
    });
    const { json } = await postOrder(request, body);
    expect(json.ok).toBe(true);
    expect(json.pedido.total).toBe(49.99);
    expect(json.pedido.items[0].total_fmt).toBe('$49.99');
  });

  test('what the admin export shows is what the server computed', async ({ request, phone, clientIp }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 3, price: 1 }], { total: 3 }));
    expect((await adminLogin(request)).status()).toBe(303);
    const row = await exportedOrder(request, json.pedido.numero);
    expect(row?.total).toBe('79.98');
    expect(row?.cantidades).toBe('3');
    expect(row?.moneda).toBe('USD');
    expect(row?.ip, 'X-Real-IP reaches the server (TRUST_PROXY=1)').toBe(clientIp);
  });

  test('pay online: the $3 discount is applied by the server, once', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }], { pago: 'online', descuento: 29.99 }));
    expect(json.ok).toBe(true);
    expect(json.pedido.total).toBe(26.99);
    expect(json.pedido.descuento_fmt).toBe('$3.00');
    expect(json.pedido.cobro_usd_fmt).toBe('$26.99');
  });
});

test.describe('after the promo (server B, NOW_OVERRIDE after 2026-12-26)', () => {
  test('one unit is charged at the regular price', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]), BASE_B);
    expect(Math.round(json.pedido.total * 100)).toBe(PROJECTOR.regularCents[1]);
  });

  test('the 2-unit offer uses its regular price, not the promo one', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 2 }]), BASE_B);
    expect(Math.round(json.pedido.total * 100)).toBe(PROJECTOR.regularCents[2]);
  });
});

test.describe('Costa Rica (colones, no decimals)', () => {
  test('totals are whole colones and formatted with a dot for thousands', async ({ request, phone }) => {
    const { json } = await postOrder(request, crOrder(phone('cr'), [{ id: CR_CAMERA.id, qty: 2 }]));
    expect(json.ok).toBe(true);
    expect(json.pedido.moneda).toBe('CRC');
    expect(json.pedido.total).toBe(CR_CAMERA.promoColones[2]);
    expect(json.pedido.total_fmt).toBe('₡32.900');
  });

  test('3 cameras = offer of 2 + 1 unit', async ({ request, phone }) => {
    const { json } = await postOrder(request, crOrder(phone('cr'), [{ id: CR_CAMERA.id, qty: 3 }]));
    expect(json.pedido.total).toBe(CR_CAMERA.promoColones[3]);
  });

  test('pay online in CR: discount of 1500 colones, charged in USD at CR_USD_RATE rounded up', async ({ request, phone }) => {
    const { json } = await postOrder(request, crOrder(phone('cr'), [{ id: CR_WASHER.id, qty: 1 }], { pago: 'online' }));
    expect(json.ok).toBe(true);
    expect(json.pedido.total).toBe(17900 - 1500);
    // 16400 / 512.5 = 32.0 exactly; check the rounding with a case that is not exact below
    expect(json.pedido.cobro_usd_fmt).toBe('$32.00');
  });

  test('USD conversion rounds up to the next cent', async ({ request, phone }) => {
    const { json } = await postOrder(request, crOrder(phone('cr'), [{ id: CR_CAMERA.id, qty: 1 }], { pago: 'online' }));
    // (18900 - 1500) / 512.5 = 33.9512... -> $33.96
    expect(json.pedido.cobro_usd_fmt).toBe('$33.96');
  });

  test('the CSV keeps colones as an integer', async ({ request, phone }) => {
    const { json } = await postOrder(request, crOrder(phone('cr'), [{ id: CR_CAMERA.id, qty: 1 }]));
    await adminLogin(request);
    const row = await exportedOrder(request, json.pedido.numero);
    expect(row?.total).toBe('18900');
    expect(row?.moneda).toBe('CRC');
  });
});
