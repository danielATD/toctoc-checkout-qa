// When sending the order fails, the customer must see why and be able to send it again without retyping.
// A silent failure here is a lost order.
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, ProductPage, seedCart } from '../../support/pages.ts';
import { AIR_FRYER, PROJECTOR } from '../../support/catalog.ts';
import { paOrder, postOrder } from '../../support/api.ts';

test('network failure: error message, form kept, and the retry goes through', async ({ page, phone }) => {
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  const tel = phone();
  await co.fillAll(tel, PLACES.paPanama);
  await co.payCod.check();
  await page.route('**/api/pedido', (route) => route.abort('connectionreset'));
  await co.submit.click();
  await expect(co.alert).toContainText('No pudimos registrar el pedido.');
  await expect(co.submit).toBeEnabled();
  await expect(co.phone).toHaveValue(tel);
  await page.unroute('**/api/pedido');
  await co.submit.click();
  await expect(page).toHaveURL(/\/gracias\/$/);
});

test('too many orders from the same connection: the customer is told to wait or use WhatsApp', async ({ page, phone, request }) => {
  // 6 orders from this test's IP first (the page uses the same X-Real-IP)
  for (let i = 0; i < 6; i++) expect((await postOrder(request, paOrder(phone(), [{ id: PROJECTOR.id, qty: 1 }]))).res.status()).toBe(200);
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await co.fillAll(phone(), PLACES.paPanama);
  await co.payCod.check();
  await co.submit.click();
  await expect(co.alert).toHaveText(/Recibimos varios pedidos seguidos desde tu conexión/);
  await expect(page).toHaveURL(/\/pedido\/$/);
});

test('mobile: the sticky "Pedir ahora" bar keeps the chosen offer', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the sticky bar is only shown on small screens');
  const product = new ProductPage(page);
  await product.open(PROJECTOR.slug);
  await product.offer(2).check();
  await page.mouse.wheel(0, 3000);
  const bar = page.getByRole('button', { name: 'Pedir ahora', exact: true });
  await expect(bar).toBeVisible();
  await bar.click();
  const co = new Checkout(page);
  await co.payCod.check();
  await expect(co.grandTotal()).toContainText(PROJECTOR.promo[2]);
});
