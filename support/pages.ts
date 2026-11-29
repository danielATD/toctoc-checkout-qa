// Page objects only for the two screens that most tests go through: the product page and the checkout.
// Locators use labels, roles and visible text. Where the app gives nothing stable to hold on to,
// the reason is written next to the locator (see "testability" in docs/test-plan.md).
import { expect, type Locator, type Page } from '@playwright/test';

type Cc = 'pa' | 'cr';
const T = {
  pa: { lastName: 'Apellido', city: 'Ciudad o corregimiento', summary: 'Tu pedido', total: 'Total a pagar al recibir', totalNow: 'Total a pagar ahora' },
  cr: { lastName: 'Apellidos', city: 'Cantón', summary: 'Su pedido', total: 'Total a pagar al recibir', totalNow: 'Total a pagar ahora' },
};

export class ProductPage {
  readonly page: Page;
  readonly cc: Cc;
  constructor(page: Page, cc: Cc = 'pa') { this.page = page; this.cc = cc; }

  async open(slug: string) {
    await this.page.goto(`/${this.cc}/p/${slug}/`);
  }
  offer(qty: number): Locator {
    return this.page.getByRole('radio', { name: new RegExp(`^${qty} unidad(es)?\\b`) });
  }
  /**
   * Title, price, offers and buttons. This block has no landmark or label of its own, and related products
   * below repeat the same texts ("Antes $49.99", "-40%"), so it is reached as the parent of the <h1>.
   */
  info(): Locator {
    return this.page.getByRole('heading', { level: 1 }).locator('..');
  }
  /** The main price under the title. The price has a visually hidden "Precio" label in front of it. */
  price(): Locator {
    return this.page.getByText(/^Precio [$₡]/).first();
  }
  buyNow(): Locator {
    return this.page.getByRole('button', { name: /^Pedir ahora — pag(as|a) al recibir$/ });
  }
  addToCart(): Locator {
    return this.page.getByRole('button', { name: 'Agregar al carrito' });
  }
  cart(): Locator {
    return this.page.getByRole('dialog', { name: /^(Tu|Su) carrito$/ });
  }
}

export class Checkout {
  readonly page: Page;
  readonly cc: Cc;
  constructor(page: Page, cc: Cc = 'pa') { this.page = page; this.cc = cc; }

  async open(direct = false) {
    await this.page.goto(`/${this.cc}/pedido/${direct ? '?directo=1' : ''}`);
  }
  get name() { return this.page.getByLabel('Nombre', { exact: true }); }
  get lastName() { return this.page.getByLabel(T[this.cc].lastName, { exact: true }); }
  get phone() { return this.page.getByLabel('Teléfono / WhatsApp'); }
  get province() { return this.page.getByLabel('Provincia'); }
  get city() { return this.page.getByLabel(T[this.cc].city); }
  get district() { return this.page.getByLabel('Distrito'); }
  get address() { return this.page.getByLabel('Dirección exacta'); }
  get payCod() { return this.page.getByRole('radio', { name: /al recibir, en efectivo/ }); }
  get payOnline() { return this.page.getByRole('radio', { name: /ahora en línea/ }); }
  get submit() { return this.page.getByRole('button', { name: /^(Confirmar pedido|Pagar )/ }); }
  get alert() { return this.page.getByRole('alert'); }
  get summary() { return this.page.getByRole('complementary', { name: T[this.cc].summary }); }

  /**
   * The amount next to a label in the totals box ("Subtotal", "Total a pagar al recibir"...).
   * The rows are plain <div>s with two <span>s, so the row is reached as the label's parent.
   */
  totalRow(label: string): Locator {
    return this.summary.getByText(label, { exact: true }).locator('..');
  }
  grandTotal(online = false): Locator {
    return this.totalRow(online ? T[this.cc].totalNow : T[this.cc].total);
  }

  async fillCustomer(phone: string, name = 'Prueba', lastName = 'QA') {
    await this.name.fill(name);
    await this.lastName.fill(lastName);
    await this.phone.fill(phone);
  }
  /** Options are the Dropi names in title case ("24 de Diciembre"), so they are picked by visible label. */
  async choosePlace(province: string, city: string, district?: string) {
    await expect(this.province).toBeEnabled();
    await this.province.selectOption({ label: province });
    await this.city.selectOption({ label: city });
    if (district) await this.district.selectOption({ label: district });
  }
  async fillAll(phone: string, place: { province: string; city: string; district?: string }) {
    await this.fillCustomer(phone);
    await this.choosePlace(place.province, place.city, place.district);
    await this.address.fill('Calle 50, edificio de prueba, apto 4B');
  }
}

/** Puts items in the cart through localStorage (setup only; the cart UI itself is tested in cart.spec.ts). */
export async function seedCart(page: Page, cc: Cc, items: { id: string; qty: number }[]) {
  await page.goto(`/${cc}/envios/`);
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [`cart_v1_${cc}`, JSON.stringify(items)]);
}

export const PLACES = {
  paPanama: { province: 'Panama', city: '24 de Diciembre' },
  crAlajuela: { province: 'Alajuela', city: 'Alajuela', district: 'Carrizal' },
  crAguasClaras: { province: 'Alajuela', city: 'Aguas Claras' },
};
