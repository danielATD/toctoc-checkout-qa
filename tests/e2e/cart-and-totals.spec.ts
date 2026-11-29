// Price shown on the product page = cart = checkout = what the server stores.
// The 2-unit offer is where a mismatch is most likely: the browser and the server each compute it.
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, ProductPage, seedCart } from '../../support/pages.ts';
import { AIR_FRYER, PROJECTOR } from '../../support/catalog.ts';
import { adminLogin, exportedOrder } from '../../support/api.ts';

test('2-unit offer: product page, cart, checkout and stored order all say $49.99', async ({ page, phone, request }) => {
  const product = new ProductPage(page);
  await product.open(PROJECTOR.slug);
  await expect(product.price()).toHaveText(`Precio ${PROJECTOR.promo[1]}`);
  await product.offer(2).check();
  await product.addToCart().click();

  const cart = product.cart();
  await expect(cart).toBeVisible();
  await expect(cart.getByText('Total a pagar al recibir').locator('..')).toContainText(PROJECTOR.promo[2]);
  await cart.getByRole('link', { name: 'Continuar con el pedido' }).click();

  const co = new Checkout(page);
  // "Pay online" is preselected while online payments are on, so the total row starts as "Total a pagar ahora"
  await expect(co.payOnline).toBeChecked();
  await expect(co.grandTotal(true)).toContainText('$46.99');
  await co.payCod.check();
  await expect(co.grandTotal()).toContainText(PROJECTOR.promo[2]);
  await co.fillAll(phone(), PLACES.paPanama);
  await expect(co.submit).toHaveText(`Confirmar pedido — pagas ${PROJECTOR.promo[2]} al recibir`);
  await co.submit.click();

  await expect(page).toHaveURL(/\/pa\/gracias\/$/);
  await expect(page.getByRole('heading', { name: '¡Pedido recibido!' })).toBeVisible();
  const numero = (await page.getByText(/^PA-\d+$/).textContent())!;
  await adminLogin(request);
  const row = await exportedOrder(request, numero);
  expect(row?.total).toBe('49.99');
  expect(row?.cantidades).toBe('2');
});

test('changing the quantity in the cart switches between unit price and offer', async ({ page }) => {
  const product = new ProductPage(page);
  await product.open(PROJECTOR.slug);
  await product.addToCart().click();
  const cart = product.cart();
  const total = cart.getByText('Total a pagar al recibir').locator('..');
  await expect(total).toContainText(PROJECTOR.promo[1]);
  await cart.getByRole('button', { name: 'Agregar uno' }).click();
  await expect(cart.getByRole('group', { name: `Cantidad de ${PROJECTOR.name}` })).toContainText('2');
  await expect(total).toContainText(PROJECTOR.promo[2]);
  await cart.getByRole('button', { name: 'Agregar uno' }).click();
  await expect(total).toContainText(PROJECTOR.promo[3]);
  await cart.getByRole('button', { name: 'Quitar uno' }).click();
  await cart.getByRole('button', { name: 'Quitar uno' }).click();
  await expect(total).toContainText(PROJECTOR.promo[1]);
});

test('the cart survives a reload and is shared by the pages of the same country', async ({ page }) => {
  const product = new ProductPage(page);
  await product.open(PROJECTOR.slug);
  await product.offer(2).check();
  await product.addToCart().click();
  await expect(product.cart()).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Abrir carrito (2)' }).first()).toBeAttached();
  const co = new Checkout(page);
  await co.open();
  await expect(co.summary.getByRole('link', { name: PROJECTOR.name })).toBeVisible();
  await co.payCod.check();
  await expect(co.grandTotal()).toContainText(PROJECTOR.promo[2]);
});

test('the cart is emptied after the order is placed', async ({ page, phone }) => {
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await co.fillAll(phone(), PLACES.paPanama);
  await co.payCod.check();
  await co.submit.click();
  await expect(page).toHaveURL(/\/gracias\/$/);
  await co.open();
  await expect(page.getByText('No tienes productos para pedir.')).toBeVisible();
});

test('editing quantities on the checkout updates the total and the button', async ({ page }) => {
  await seedCart(page, 'pa', [{ id: PROJECTOR.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await co.payCod.check();
  await expect(co.grandTotal()).toContainText(PROJECTOR.promo[1]);
  await co.summary.getByRole('button', { name: 'Agregar uno' }).click();
  await expect(co.grandTotal()).toContainText(PROJECTOR.promo[2]);
  await expect(co.submit).toContainText(PROJECTOR.promo[2]);
});

test('pay online shows the $3 discount and the button total matches', async ({ page }) => {
  await seedCart(page, 'pa', [{ id: PROJECTOR.id, qty: 2 }]);
  const co = new Checkout(page);
  await co.open();
  await co.payOnline.check();
  await expect(co.totalRow('Descuento por pagar en línea')).toContainText('$3.00');
  await expect(co.grandTotal(true)).toContainText('$46.99');
  await expect(co.submit).toHaveText('Pagar $46.99 en línea');
  await co.payCod.check();
  await expect(co.grandTotal()).toContainText('$49.99');
});
