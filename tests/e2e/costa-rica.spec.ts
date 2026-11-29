// Costa Rica: colones without decimals (₡32.900), "usted" texts, province -> canton -> district.
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, ProductPage } from '../../support/pages.ts';
import { CR_CAMERA } from '../../support/catalog.ts';
import { adminLogin, exportedOrder } from '../../support/api.ts';

test.use({ locale: 'es-CR', timezoneId: 'America/Costa_Rica' });

test('2-unit offer in colones, from product page to stored order, with district', async ({ page, phone, request }) => {
  const product = new ProductPage(page, 'cr');
  await product.open(CR_CAMERA.slug);
  await expect(product.price()).toHaveText(`Precio ${CR_CAMERA.promo[1]}`);
  await expect(product.offer(2)).toHaveAccessibleName(/₡32\.900/);
  await product.offer(2).check();
  await product.addToCart().click();
  const cart = product.cart();
  await expect(cart.getByText('Total a pagar al recibir').locator('..')).toContainText(CR_CAMERA.promo[2]);
  await cart.getByRole('link', { name: 'Continuar con el pedido' }).click();

  const co = new Checkout(page, 'cr');
  await co.payCod.check();
  await expect(co.grandTotal()).toContainText(CR_CAMERA.promo[2]);
  // no decimals anywhere in the totals box
  await expect(co.summary).not.toContainText(/₡[\d.]+,\d{2}/);
  await co.fillAll(phone('cr'), PLACES.crAlajuela);
  await expect(co.submit).toHaveText(`Confirmar pedido — paga ${CR_CAMERA.promo[2]} al recibir`);
  await co.submit.click();

  await expect(page).toHaveURL(/\/cr\/gracias\/$/);
  const numero = (await page.getByText(/^CR-\d+$/).textContent())!;
  await adminLogin(request);
  const row = await exportedOrder(request, numero);
  expect(row).toMatchObject({ total: '32900', moneda: 'CRC', district_name: 'CARRIZAL', ciudad: 'ALAJUELA' });
});

test('pay online in Costa Rica shows the amount in US dollars before paying', async ({ page }) => {
  const product = new ProductPage(page, 'cr');
  await product.open(CR_CAMERA.slug);
  await product.buyNow().click();
  const co = new Checkout(page, 'cr');
  await co.payOnline.check();
  // (18900 - 1500) / 512.5 = 33.95 -> rounded up to $33.96
  await expect(co.grandTotal(true)).toContainText('₡17.400');
  await expect(co.summary.getByText('Se cobra en dólares: $33.96')).toBeVisible();
});
