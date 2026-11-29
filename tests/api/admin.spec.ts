// /admin holds every customer's name, phone and address. Without a valid session nothing should leak.
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { adminLogin, exportedOrder, mockPay, paOrder, payAction, postOrder } from '../../support/api.ts';
import { PROJECTOR } from '../../support/catalog.ts';

test.describe('without a session', () => {
  test('/admin shows only the login form', async ({ request, phone }) => {
    const tel = phone();
    await postOrder(request, paOrder(tel, [{ id: PROJECTOR.id, qty: 1 }]));
    const res = await request.get('/admin');
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('name="token"');
    expect(html).not.toContain(tel);
    expect(html).not.toMatch(/PA-\d{4}/);
  });

  for (const path of ['/admin/pedidos.csv', '/admin/dropi.xlsx?pais=pa']) {
    test(`${path} answers 401`, async ({ request }) => {
      expect((await request.get(path)).status()).toBe(401);
    });
  }

  test('state changes answer 401', async ({ request }) => {
    const res = await request.post('/admin/api/estado', { data: { id: 1, estado: 'cancelado' }, headers: { 'X-Admin': '1' } });
    expect(res.status()).toBe(401);
  });

  test('a forged session cookie is rejected', async ({ request }) => {
    const exp = Date.now() + 3600_000;
    const res = await request.get('/admin/pedidos.csv', { headers: { Cookie: `adm=${exp}.${'0'.repeat(64)}` } });
    expect(res.status()).toBe(401);
  });

  test('a wrong token gets 401 and no cookie', async ({ request }) => {
    const res = await adminLogin(request, '', 'wrong-token-wrong-token-wrong');
    expect(res.status()).toBe(401);
    expect(res.headers()['set-cookie']).toBeUndefined();
  });

  test('the 9th login attempt in 15 minutes is blocked, even with the right token', async ({ request }) => {
    for (let i = 0; i < 8; i++) await adminLogin(request, '', `wrong-${i}-wrong-token-wrong-token`);
    const res = await adminLogin(request);
    expect(res.status()).toBe(401);
    expect(await res.text()).toContain('Demasiados intentos');
  });
});

test.describe('with a session', () => {
  test.beforeEach(async ({ request }) => {
    const res = await adminLogin(request);
    expect(res.status()).toBe(303);
    expect(res.headers()['set-cookie']).toMatch(/HttpOnly; SameSite=Strict/);
  });

  test('the CSV export has the order with the fields Dropi needs', async ({ request, phone }) => {
    const tel = phone();
    const { json } = await postOrder(request, paOrder(tel, [{ id: PROJECTOR.id, qty: 2 }]));
    const res = await request.get('/admin/pedidos.csv?pruebas=1');
    expect(res.headers()['content-type']).toBe('text/csv; charset=utf-8');
    const text = await res.text();
    expect(text.charCodeAt(0)).toBe(0xfeff); // BOM so Excel reads the accents
    const row = await exportedOrder(request, json.pedido.numero);
    expect(row).toMatchObject({ telefono: tel, telefono_internacional: '507' + tel, provincia_id: '1', ciudad_id: '497', dropi_ids: String(PROJECTOR.dropiId), cantidades: '2', total: '49.99', metodo_pago: 'cod' });
  });

  test('cells that start with = + - @ are escaped in the CSV (formula injection)', async ({ request, phone }) => {
    const body = paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]);
    body.cliente = { nombre: '=HYPERLINK("http://x")', apellido: '+QA', telefono: phone() };
    const { json } = await postOrder(request, body);
    const row = await exportedOrder(request, json.pedido.numero);
    expect(row?.nombre).toBe('\'=HYPERLINK("http://x")');
    expect(row?.apellido).toBe("'+QA");
  });

  test('changing the state needs the X-Admin header (CSRF guard)', async ({ request, phone }) => {
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]));
    const id = Number(json.pedido.numero.split('-')[1]) - 1000;
    expect((await request.post('/admin/api/estado', { data: { id, estado: 'confirmado' } })).status()).toBe(403);
    expect((await request.post('/admin/api/estado', { data: { id, estado: 'confirmado' }, headers: { 'X-Admin': '1' } })).status()).toBe(200);
    expect((await request.post('/admin/api/estado', { data: { id, estado: 'pagado-ya' }, headers: { 'X-Admin': '1' } })).status()).toBe(400);
    expect((await exportedOrder(request, json.pedido.numero))?.estado).toBe('Confirmado');
  });

  test('the Dropi Excel needs a country and exports confirmed orders as .xlsx', async ({ request, phone }) => {
    expect((await request.get('/admin/dropi.xlsx')).status()).toBe(400);
    const { json } = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]));
    const id = Number(json.pedido.numero.split('-')[1]) - 1000;
    await request.post('/admin/api/estado', { data: { id, estado: 'confirmado' }, headers: { 'X-Admin': '1' } });
    const res = await request.get('/admin/dropi.xlsx?pais=pa&pruebas=1');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(res.headers()['x-dropi-numeros']?.split(',')).toContain(json.pedido.numero);
    const buf = await res.body();
    expect(buf.subarray(0, 2).toString()).toBe('PK'); // zip container
  });

  test('a confirmed online order that is not paid yet is left out of the Dropi Excel', async ({ request, phone }) => {
    const unpaid = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }], { pago: 'online' }));
    const paidOrder = await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }], { pago: 'online' }));
    const params = await mockPay(request, paidOrder.json.pago.url, true);
    await payAction(request, 'retorno', { pedido: paidOrder.json.pedido.numero, t: paidOrder.json.pago.token, params });
    for (const o of [unpaid, paidOrder]) {
      const id = Number(o.json.pedido.numero.split('-')[1]) - 1000;
      await request.post('/admin/api/estado', { data: { id, estado: 'confirmado' }, headers: { 'X-Admin': '1' } });
    }
    const nums = (await request.get('/admin/dropi.xlsx?pais=pa&pruebas=1')).headers()['x-dropi-numeros']?.split(',') ?? [];
    expect(nums).toContain(paidOrder.json.pedido.numero);
    expect(nums).not.toContain(unpaid.json.pedido.numero);
  });

  test('the admin page sends no-store, DENY and a CSP', async ({ request }) => {
    const res = await request.get('/admin');
    expect(res.headers()['cache-control']).toBe('no-store');
    expect(res.headers()['x-frame-options']).toBe('DENY');
    expect(res.headers()['content-security-policy']).toMatch(/script-src 'nonce-/);
  });
});
