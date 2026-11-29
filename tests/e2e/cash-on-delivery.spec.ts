// The main flow of the store: "Pedir ahora" (buy now, pay on delivery) from the product page to the
// thank-you page, and the order showing up in the admin.
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, ProductPage, seedCart } from '../../support/pages.ts';
import { AIR_FRYER, PROJECTOR } from '../../support/catalog.ts';
import { ADMIN_TOKEN } from '../../support/env.ts';
import { adminLogin, parseCsv } from '../../support/api.ts';

test('buy now with the 2-unit offer, pay on delivery, see it in the admin', async ({ page, phone }) => {
  const tel = phone();
  const product = new ProductPage(page);
  await product.open(PROJECTOR.slug);
  await product.offer(2).check();
  await product.buyNow().click();

  await expect(page).toHaveURL(/\/pa\/pedido\/\?directo=1$/);
  const co = new Checkout(page);
  // buy now does not touch the cart, so "Editar carrito" is hidden
  await expect(co.summary.getByRole('button', { name: 'Editar carrito' })).toBeHidden();
  await co.fillAll(tel, PLACES.paPanama);
  await co.payCod.check();
  await co.submit.click();

  await expect(page.getByRole('heading', { name: '¡Pedido recibido!' })).toBeVisible();
  const numero = (await page.getByText(/^PA-\d+$/).textContent())!;
  await expect(page.getByText(/Pronto te escribimos/)).toBeVisible();

  await page.goto('/admin');
  await page.getByLabel('Token de acceso').fill(ADMIN_TOKEN);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('searchbox', { name: 'Buscar' }).fill(numero);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const row = page.getByRole('row').filter({ hasText: numero });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`2 × ${PROJECTOR.name}`);
  await expect(row).toContainText('$49.99');
  await expect(row).toContainText(`+507 ${tel}`);
  await expect(row.getByRole('combobox', { name: `Estado de ${numero}` })).toHaveValue('nuevo');
});

test('the admin can confirm the order and the change is saved', async ({ page, phone }) => {
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  await co.fillAll(phone(), PLACES.paPanama);
  await co.payCod.check();
  await co.submit.click();
  const numero = (await page.getByText(/^PA-\d+$/).textContent())!;

  await page.goto('/admin');
  await page.getByLabel('Token de acceso').fill(ADMIN_TOKEN);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.goto(`/admin?q=${numero}`);
  const state = page.getByRole('combobox', { name: `Estado de ${numero}` });
  await state.selectOption('confirmado');
  await expect(page.getByRole('row').filter({ hasText: numero }).getByText('Guardado')).toBeVisible();
  await page.reload();
  await expect(state).toHaveValue('confirmado');
});

test('a double click on confirm creates one order', async ({ page, phone, request }) => {
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }]);
  const co = new Checkout(page);
  await co.open();
  const tel = phone();
  await co.fillAll(tel, PLACES.paPanama);
  await co.payCod.check();
  await co.submit.dblclick();
  await expect(page).toHaveURL(/\/gracias\/$/);
  await adminLogin(request);
  const rows = parseCsv(await (await request.get('/admin/pedidos.csv?pruebas=1')).text()).filter((r) => r.telefono === tel);
  expect(rows).toHaveLength(1);
});

test('the admin rejects a wrong token', async ({ page }) => {
  await page.goto('/admin');
  await page.getByLabel('Token de acceso').fill('not-the-token-not-the-token');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText('Token incorrecto.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});
