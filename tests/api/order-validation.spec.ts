// Field validation in POST /api/pedido. The browser validates too, but anyone can skip the browser,
// so the server answer is what decides whether a bad order reaches the dispatch list.
import { apiTest as test, expect } from '../../support/fixtures.ts';
import { adminLogin, crOrder, exportedOrder, paOrder, postOrder } from '../../support/api.ts';
import { CR_CAMERA, CR_LOC, PA_LOC, PROJECTOR } from '../../support/catalog.ts';

const one = [{ id: PROJECTOR.id, qty: 1 }];

test.describe('phone numbers', () => {
  const paCases: [string, boolean][] = [
    ['61234567', true], // mobile, 8 digits starting with 6
    ['+507 6123-4567', true], // prefix and separators are removed
    ['50761234567', true], // prefix without +
    ['2345678', true], // landline, 7 digits
    ['71234567', false], // 8 digits must start with 6
    ['6123456', true], // 7 digits starting with 6 matches the landline rule [2-9]\d{6}
    ['612345678', false], // 9 digits
    ['1234567', false], // landlines do not start with 1
    ['', false],
    ['abcdefgh', false],
  ];
  for (const [tel, ok] of paCases) {
    test(`PA "${tel}" is ${ok ? 'accepted' : 'rejected'}`, async ({ request }) => {
      const { res, json } = await postOrder(request, paOrder(tel, one));
      if (ok) expect(res.status()).toBe(200);
      else {
        expect(res.status()).toBe(422);
        expect(json.errores).toHaveProperty('telefono');
      }
    });
  }
  const crCases: [string, boolean][] = [
    ['88123456', true], ['+506 8812 3456', true], ['22123456', true], ['98123456', false], ['12345678', false], ['8812345', false],
  ];
  for (const [tel, ok] of crCases) {
    test(`CR "${tel}" is ${ok ? 'accepted' : 'rejected'}`, async ({ request }) => {
      const { res } = await postOrder(request, crOrder(tel, [{ id: CR_CAMERA.id, qty: 1 }]));
      expect(res.status()).toBe(ok ? 200 : 422);
    });
  }
});

test.describe('name and address', () => {
  test('one-letter name and last name are rejected', async ({ request, phone }) => {
    const { res, json } = await postOrder(request, paOrder(phone(), one, { cliente: { nombre: 'A', apellido: ' B ', telefono: phone() } }));
    expect(res.status()).toBe(422);
    expect(Object.keys(json.errores).sort()).toEqual(['apellido', 'nombre']);
  });

  test('an address shorter than 8 characters is rejected', async ({ request, phone }) => {
    const body = paOrder(phone(), one);
    (body.entrega as Record<string, unknown>).direccion = 'Casa 1 ';
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores).toHaveProperty('direccion');
  });

  test('all field errors come back together, one message per field', async ({ request }) => {
    const { res, json } = await postOrder(request, { pais: 'pa', items: one, cliente: {}, entrega: {} });
    expect(res.status()).toBe(422);
    expect(Object.keys(json.errores).sort()).toEqual(['apellido', 'direccion', 'nombre', 'provincia_id', 'telefono']);
  });
});

test.describe('Panamá: province -> city', () => {
  test('a city from another province is rejected', async ({ request, phone }) => {
    const body = paOrder(phone(), one);
    body.entrega = { ...(body.entrega as object), provincia_id: PA_LOC.losSantos.id, ciudad_id: PA_LOC.panama.city.id };
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores).toHaveProperty('ciudad_id');
  });

  test('a city without cash on delivery is rejected', async ({ request, phone }) => {
    const body = paOrder(phone(), one);
    body.entrega = { ...(body.entrega as object), provincia_id: PA_LOC.losSantos.id, ciudad_id: PA_LOC.losSantos.cityWithoutCod.id };
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores.ciudad_id).toMatch(/contra entrega/);
  });

  test('a province id that does not exist is rejected', async ({ request, phone }) => {
    const body = paOrder(phone(), one);
    body.entrega = { ...(body.entrega as object), provincia_id: 999 };
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores).toHaveProperty('provincia_id');
  });
});

test.describe('Costa Rica: province -> canton -> district', () => {
  const a = CR_LOC.alajuela;
  const item = [{ id: CR_CAMERA.id, qty: 1 }];

  test('a canton with districts needs a district', async ({ request, phone }) => {
    const body = crOrder(phone('cr'), item);
    body.entrega = { ...(body.entrega as object), district_id: null };
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores).toHaveProperty('district_id');
  });

  test('a district from another canton is rejected', async ({ request, phone }) => {
    const body = crOrder(phone('cr'), item);
    body.entrega = { ...(body.entrega as object), district_id: a.districtOfAnotherCanton.id };
    const { res, json } = await postOrder(request, body);
    expect(res.status()).toBe(422);
    expect(json.errores).toHaveProperty('district_id');
  });

  test('a canton without districts is accepted without one', async ({ request, phone }) => {
    const body = crOrder(phone('cr'), item);
    body.entrega = { ...(body.entrega as object), ciudad_id: a.cantonWithoutDistricts.id, district_id: null };
    const { res } = await postOrder(request, body);
    expect(res.status()).toBe(200);
  });

  test('the district is stored with its id and name', async ({ request, phone }) => {
    const { res, json } = await postOrder(request, crOrder(phone('cr'), item));
    expect(res.status()).toBe(200);
    expect(json.pedido.numero).toMatch(/^CR-\d+$/);
    await adminLogin(request);
    const row = await exportedOrder(request, json.pedido.numero);
    expect(row?.district_id).toBe(String(a.cantonWithDistricts.district.id));
    expect(row?.district_name).toBe(a.cantonWithDistricts.district.name);
  });
});
