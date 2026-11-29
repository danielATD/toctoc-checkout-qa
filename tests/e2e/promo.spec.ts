// Christmas promo with a real end date (PA: 2026-12-26 23:59:59 -05:00).
// The site is static, so the browser switches prices on its own when the date passes (src/app.js), and the
// server decides by its own clock. Browser time is set with page.clock; server time with NOW_OVERRIDE
// (server A inside the promo, server B after it).
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, ProductPage, seedCart } from '../../support/pages.ts';
import { PROJECTOR } from '../../support/catalog.ts';
import { BASE_B, PROMO_END_PA_ISO, PROMO_OFF_ISO } from '../../support/env.ts';
import { adminLogin, exportedOrder } from '../../support/api.ts';

const thirtySecondsBeforeEnd = new Date(Date.parse(PROMO_END_PA_ISO) - 30_000).toISOString();

test('during the promo the product shows the promo price, the old price and the discount', async ({ page }) => {
  const product = new ProductPage(page);
  await product.open(PROJECTOR.slug);
  await expect(product.price()).toHaveText(`Precio ${PROJECTOR.promo[1]}`);
  await expect(product.info().getByText('Antes $49.99')).toBeVisible();
  await expect(product.info().getByText('-40%')).toBeVisible();
  await expect(page.getByText('Precio de Navidad válido hasta el 26/12; después, $49.99.')).toBeVisible();
});

test.describe('the page is open when the promo ends', () => {
  test.use({ clockAt: thirtySecondsBeforeEnd, baseURL: BASE_B });

  test('prices switch to regular without a reload, and the order is charged regular', async ({ page, phone }) => {
    const product = new ProductPage(page);
    await product.open(PROJECTOR.slug);
    await expect(product.price()).toHaveText(`Precio ${PROJECTOR.promo[1]}`);
    await expect(product.offer(2)).toHaveAccessibleName(/\$49\.99/);

    await page.clock.fastForward('01:00');

    await expect(product.price()).toHaveText(`Precio ${PROJECTOR.regular[1]}`);
    await expect(product.info().getByText('Antes $49.99')).toBeHidden();
    await expect(product.info().getByText('-40%')).toBeHidden();
    // related products further down switch too
    await expect(page.getByText(/^-\d+%$/).filter({ visible: true })).toHaveCount(0);
    await expect(product.offer(2)).toHaveAccessibleName(/\$83\.99/);

    await product.offer(2).check();
    await product.addToCart().click();
    await product.cart().getByRole('link', { name: 'Continuar con el pedido' }).click();
    const co = new Checkout(page);
    await co.payCod.check();
    await expect(co.grandTotal()).toContainText(PROJECTOR.regular[2]);
    await co.fillAll(phone(), PLACES.paPanama);
    await co.submit.click();
    await expect(page).toHaveURL(/\/gracias\/$/);
    await expect(page.getByText(/Ten listos \$83\.99 en efectivo/)).toBeVisible();
  });
});

test.describe('browser clock still in the promo, server already past it', () => {
  // A phone with the wrong time, or a page served from a cache. The server must not follow the browser.
  test.use({ baseURL: BASE_B });

  test('the server charges the regular price and the thank-you page says so', async ({ page, phone, request }) => {
    await seedCart(page, 'pa', [{ id: PROJECTOR.id, qty: 1 }]);
    const co = new Checkout(page);
    await co.open();
    await co.payCod.check();
    await expect(co.submit).toHaveText(`Confirmar pedido — pagas ${PROJECTOR.promo[1]} al recibir`);
    await co.fillAll(phone(), PLACES.paPanama);
    await co.submit.click();
    await expect(page.getByText(/Ten listos \$49\.99 en efectivo/)).toBeVisible();
    const numero = (await page.getByText(/^PA-\d+$/).textContent())!;
    await adminLogin(request, BASE_B);
    expect((await exportedOrder(request, numero, BASE_B))?.total).toBe('49.99');
  });
});

test.describe('after the promo, on a fresh page', () => {
  test.use({ clockAt: PROMO_OFF_ISO, baseURL: BASE_B });

  test('no strike-through, no discount badge, regular offer', async ({ page }) => {
    const product = new ProductPage(page);
    await product.open(PROJECTOR.slug);
    await expect(product.price()).toHaveText(`Precio ${PROJECTOR.regular[1]}`);
    await expect(page.getByText(/^-\d+%$/).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByText(/^Antes \$/).filter({ visible: true })).toHaveCount(0);
    await expect(product.offer(2)).toHaveAccessibleName(/\$83\.99/);
  });
});

test.describe('"order before Dec 15" notice', () => {
  // BUG-006: the date is compared in UTC (toISOString), so in Panamá (UTC-5) the notice disappears at 19:00 on the 15th.
  test.describe('Dec 15, 20:00 in Panamá', () => {
    test.use({ clockAt: '2026-12-15T20:00:00-05:00' });
    test('is still shown on the last day', { annotation: { type: 'issue', description: 'docs/bugs/BUG-006-christmas-notice-utc-date.md' } }, async ({ page }) => {
      test.fail(true, 'BUG-006: hidden 5 hours early');
      await page.goto('/pa/');
      await expect(page.getByText('Pide antes del 15 de diciembre y te llega antes de Navidad.')).toBeVisible({ timeout: 2000 });
    });
  });
  test.describe('Dec 15, 10:00 in Panamá', () => {
    test.use({ clockAt: '2026-12-15T10:00:00-05:00' });
    test('is shown', async ({ page }) => {
      await page.goto('/pa/');
      await expect(page.getByText('Pide antes del 15 de diciembre y te llega antes de Navidad.')).toBeVisible();
    });
  });
  test.describe('Dec 16, 09:00 in Panamá', () => {
    test.use({ clockAt: '2026-12-16T09:00:00-05:00' });
    test('is hidden', async ({ page }) => {
      await page.goto('/pa/');
      await expect(page.getByText('Pide antes del 15 de diciembre y te llega antes de Navidad.')).toBeHidden();
    });
  });
});
