// What the customer sees when a field is wrong. Each error is read through the field's accessible
// description (aria-describedby), the same text a screen reader would announce.
import { test, expect } from '../../support/fixtures.ts';
import { Checkout, PLACES, seedCart } from '../../support/pages.ts';
import { AIR_FRYER, CR_CAMERA } from '../../support/catalog.ts';

test.beforeEach(async ({ page }) => {
  await seedCart(page, 'pa', [{ id: AIR_FRYER.id, qty: 1 }]);
});

test('submitting an empty form marks every required field and sends nothing', async ({ page }) => {
  const co = new Checkout(page);
  await co.open();
  let posted = false;
  page.on('request', (r) => { if (r.url().endsWith('/api/pedido')) posted = true; });
  await co.payCod.check();
  await co.submit.click();
  await expect(co.alert).toHaveText('Revisa los datos marcados en rojo.');
  for (const field of [co.name, co.lastName, co.phone, co.province, co.address]) {
    await expect(field).toHaveAttribute('aria-invalid', 'true');
  }
  await expect(co.name).toBeFocused();
  expect(posted).toBe(false);
});

test('an invalid phone shows the rule, and the error clears once it is fixed', async ({ page }) => {
  const co = new Checkout(page);
  await co.open();
  await co.phone.fill('7123 4567');
  await co.phone.blur();
  await expect(co.phone).toHaveAccessibleDescription(/celular de 8 dígitos que empiece con 6, o fijo de 7/);
  await expect(co.phone).toHaveAttribute('aria-invalid', 'true');
  await co.phone.fill('6123 4567');
  await expect(co.phone).not.toHaveAttribute('aria-invalid', 'true');
});

test('the +507 prefix typed by the customer is accepted', async ({ page, phone }) => {
  const co = new Checkout(page);
  await co.open();
  await co.fillAll(`+507 ${phone()}`, PLACES.paPanama);
  await co.payCod.check();
  await co.submit.click();
  await expect(page).toHaveURL(/\/gracias\/$/);
});

test('city stays disabled until a province is chosen, and lists only that province', async ({ page }) => {
  const co = new Checkout(page);
  await co.open();
  await expect(co.city).toBeDisabled();
  await co.province.selectOption({ label: 'Los Santos' });
  await expect(co.city).toBeEnabled();
  // El Muñoz (Los Santos) has no cash on delivery and must not be offered
  await expect(co.city.getByRole('option', { name: 'El Muñoz' })).toHaveCount(0);
  await expect(co.city.getByRole('option', { name: '24 de Diciembre' })).toHaveCount(0);
  await co.province.selectOption({ label: 'Panama' });
  await expect(co.city.getByRole('option', { name: '24 de Diciembre' })).toHaveCount(1);
});

test('Panamá has no district field', async ({ page }) => {
  const co = new Checkout(page);
  await co.open();
  await expect(co.province).toBeEnabled();
  await expect(co.district).toHaveCount(0);
});

test('a short address is rejected before sending', async ({ page, phone }) => {
  const co = new Checkout(page);
  await co.open();
  await co.fillCustomer(phone());
  await co.choosePlace(PLACES.paPanama.province, PLACES.paPanama.city);
  await co.address.fill('Casa 1');
  await co.payCod.check();
  await co.submit.click();
  await expect(co.address).toHaveAccessibleDescription(/mínimo 8 caracteres/);
});

test.describe('Costa Rica: province, canton, district', () => {
  test.beforeEach(async ({ page }) => {
    await seedCart(page, 'cr', [{ id: CR_CAMERA.id, qty: 1 }]);
  });

  test('district is required when the canton has districts', async ({ page, phone }) => {
    const co = new Checkout(page, 'cr');
    await co.open();
    await co.fillCustomer(phone('cr'));
    await co.choosePlace(PLACES.crAlajuela.province, PLACES.crAlajuela.city);
    await expect(co.district).toBeEnabled();
    await co.address.fill('200 m norte de la iglesia');
    await co.payCod.check();
    await co.submit.click();
    await expect(co.district).toHaveAttribute('aria-invalid', 'true');
    await expect(co.district).toHaveAccessibleDescription('Elija su distrito.');
  });

  test('a canton without districts hides the field and the order goes through', async ({ page, phone }) => {
    const co = new Checkout(page, 'cr');
    await co.open();
    await co.fillCustomer(phone('cr'));
    await co.choosePlace(PLACES.crAguasClaras.province, PLACES.crAguasClaras.city);
    await expect(co.district).toBeHidden();
    await co.address.fill('200 m norte de la iglesia');
    await co.payCod.check();
    await co.submit.click();
    await expect(page).toHaveURL(/\/cr\/gracias\/$/);
  });
});
