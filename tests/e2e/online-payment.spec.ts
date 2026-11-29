// Pay online through the PagueloFácil simulator (PF_MOCK=1): approve, decline, and come back without paying.
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, seedCart } from '../../support/pages.ts';
import { PROJECTOR } from '../../support/catalog.ts';
import { adminLogin, exportedOrder } from '../../support/api.ts';

async function startOnlineCheckout(page: import('@playwright/test').Page, tel: string) {
  await seedCart(page, 'pa', [{ id: PROJECTOR.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await co.fillAll(tel, PLACES.paPanama);
  await co.payOnline.check();
  await expect(co.submit).toHaveText('Pagar $26.99 en línea');
  // The page leaves for the gateway as soon as the answer arrives, so the body is read while passing it through.
  let body: { pedido: { numero: string }; pago: { token: string } } | undefined;
  await page.route('**/api/pedido', async (route) => {
    const res = await route.fetch();
    body = await res.json();
    await route.fulfill({ response: res });
  });
  await co.submit.click();
  await expect(page).toHaveURL(/\/pf-mock\/pagar\/\?code=LK-MOCK/);
  await expect(page.getByText('$26.99 USD')).toBeVisible();
  return { numero: body!.pedido.numero, token: body!.pago.token };
}

test('approved: the return page says paid and the admin export agrees', async ({ page, phone, request }) => {
  await startOnlineCheckout(page, phone());
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect(page).toHaveURL(/\/pa\/pago\/retorno\/\?pedido=PA-\d+&t=[0-9a-f]{32}&.*Estado=Aprobada/);
  await expect(page.getByRole('heading', { name: '¡Pago recibido!' })).toBeVisible();
  await expect(page.getByText(/Pagaste \$26\.99 en línea/)).toBeVisible();
  const numero = (await page.getByText(/^PA-\d+$/).textContent())!;
  await adminLogin(request);
  const row = await exportedOrder(request, numero);
  expect(row?.estado_pago).toBe('pagado');
  expect(row?.total).toBe('26.99');
});

test('declined: the customer can switch to cash on delivery and pays the full price', async ({ page, phone, request }) => {
  await startOnlineCheckout(page, phone());
  await page.getByRole('button', { name: 'Rechazar pago' }).click();
  await expect(page.getByRole('heading', { name: 'No se pudo completar el pago' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Intentar pagar de nuevo' })).toBeVisible();
  await page.getByRole('button', { name: 'Pagar al recibir en efectivo' }).click();
  await expect(page.getByRole('heading', { name: '¡Pedido recibido!' })).toBeVisible();
  const numero = (await page.getByText(/^PA-\d+$/).textContent())!;
  await adminLogin(request);
  const row = await exportedOrder(request, numero);
  expect(row).toMatchObject({ metodo_pago: 'cod', estado_pago: 'no_aplica', total: '29.99' });
});

test('declined, then retry: a new link is created and the second attempt is paid', async ({ page, phone }) => {
  await startOnlineCheckout(page, phone());
  const firstLink = page.url();
  await page.getByRole('button', { name: 'Rechazar pago' }).click();
  await page.getByRole('button', { name: 'Intentar pagar de nuevo' }).click();
  await expect(page).toHaveURL(/\/pf-mock\/pagar\//);
  expect(page.url()).not.toBe(firstLink);
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect(page.getByRole('heading', { name: '¡Pago recibido!' })).toBeVisible();
});

test('leaving the gateway without paying: the order is kept, not paid, and both options are offered', async ({ page, phone, request }) => {
  await startOnlineCheckout(page, phone());
  // What the browser has after the order was created: number and token in sessionStorage.
  // Opening the return page without the gateway parameters is the "came back without paying" case.
  await page.goto('/pa/pago/retorno/');
  await expect(page.getByRole('heading', { name: 'No se pudo completar el pago' })).toBeVisible();
  await expect(page.getByText('Tu pedido quedó guardado y no se te cobró nada.', { exact: false })).toBeVisible();
  const numero = (await page.getByText(/^PA-\d+$/).textContent())!;
  await adminLogin(request);
  expect((await exportedOrder(request, numero))?.estado_pago).toBe('pendiente');
});

test('a hand-made return URL with Estado=Aprobada does not show "paid"', async ({ page, phone, request }) => {
  const saved = await startOnlineCheckout(page, phone());
  // keep pedido and t from the real flow, fake what the gateway would add
  await page.goto(`/pa/pago/retorno/?pedido=${saved.numero}&t=${saved.token}&Estado=Aprobada&TotalPagado=26.99&Oper=FAKE-1`);
  await expect(page.getByRole('heading', { name: 'Estamos confirmando tu pago' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '¡Pago recibido!' })).toHaveCount(0);
  await adminLogin(request);
  expect((await exportedOrder(request, saved.numero))?.estado_pago).toBe('verificando');
});
