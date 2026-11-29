// Sold-out products (stock < 3 in the Dropi stock file, or missing from it).
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, ProductPage, seedCart } from '../../support/pages.ts';
import { AIR_FRYER, SOLD_OUT_TWO, SOLD_OUT_ZERO, STOCK_EXACTLY_THREE } from '../../support/catalog.ts';

test('a sold-out product page disables both buttons and says why', async ({ page }) => {
  const product = new ProductPage(page);
  await product.open(SOLD_OUT_ZERO.slug);
  await expect(page.getByRole('button', { name: 'Agotado' }).first()).toBeDisabled();
  await expect(product.addToCart()).toBeDisabled();
  await expect(page.getByText('Se agotó por ahora.', { exact: false })).toBeVisible();
});

test('stock 3 is still for sale', async ({ page }) => {
  const product = new ProductPage(page);
  await product.open(STOCK_EXACTLY_THREE.slug);
  await expect(product.addToCart()).toBeEnabled();
  await expect(product.buyNow()).toBeEnabled();
});

test('a product that sold out while in the cart is removed at checkout with a message', async ({ page }) => {
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }, { id: SOLD_OUT_TWO.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await expect(page.getByText(/^Quitamos .+ de tu pedido porque se agotó\.$/).first()).toBeVisible();
  await expect(co.summary.getByRole('link')).toHaveCount(1);
  await expect(co.summary.getByRole('link', { name: AIR_FRYER.name })).toBeVisible();
});

test('if the browser has a stale stock list, the server answer (409) removes the item', async ({ page, phone }) => {
  // /api/stock is cached for 5 minutes, so a product can sell out after the browser fetched the list.
  await page.route('**/api/stock?pais=pa', (route) => route.fulfill({ json: { ok: true, pais: 'pa', control: true, agotados: [] } }));
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }, { id: SOLD_OUT_ZERO.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await expect(co.summary.getByRole('link')).toHaveCount(2);
  await co.fillAll(phone(), PLACES.paPanama);
  await co.payCod.check();
  const answer = page.waitForResponse((r) => r.url().endsWith('/api/pedido'));
  await co.submit.click();
  expect((await answer).status()).toBe(409);
  await expect(co.alert).toContainText('porque se agotó');
  await expect(co.summary.getByRole('link')).toHaveCount(1);
  // second try goes through with what is left
  await co.submit.click();
  await expect(page).toHaveURL(/\/gracias\/$/);
});
