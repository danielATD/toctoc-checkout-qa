// Test data taken from the app's data/pa/products.json and data/cr/products.json at the commit in app.lock.
// Expected prices are written by hand from those files (not computed with the app's own pricing.js),
// so a pricing bug cannot make the tests agree with it.

export const PROJECTOR = {
  id: 'pa-11378', dropiId: 11378, slug: 'proyector-navideno-giratorio', name: 'Proyector navideño de luces giratorias',
  // promo: price 29.99, 2 for 49.99. After the promo: compare_at 49.99, 2 for 83.99 (qty x 49.99 x 0.85 rounded down to .99)
  promo: { 1: '$29.99', 2: '$49.99', 3: '$79.98' },
  regular: { 1: '$49.99', 2: '$83.99' },
  promoCents: { 1: 2999, 2: 4999, 3: 7998, 4: 9998 },
  regularCents: { 1: 4999, 2: 8399 },
};

// No quantity offer: 2 units are just 2 x 59.99
export const AIR_FRYER = { id: 'pa-10767', slug: 'freidora-de-aire-3-8-litros', name: 'Freidora de aire 3.8 L negro y dorado', promoCents: { 1: 5999, 2: 11998 } };

// Another product with a 2-unit offer (2 for 59.99 in promo)
export const DOUBLE_PROJECTOR = { id: 'pa-12709', slug: 'proyector-navideno-doble-copos', promoCents: { 1: 3499, 2: 5999 } };

// Stock file written by scripts/start-app.ts for server A. The app treats stock < 3, or a product
// missing from the file, as sold out.
export const SOLD_OUT_ZERO = { id: 'pa-5872', dropiId: 5872, slug: 'soplador-inalambrico-recargable' };
export const SOLD_OUT_TWO = { id: 'pa-9056', dropiId: 9056, slug: 'consola-retro-p6-620-juegos' };
export const STOCK_EXACTLY_THREE = { id: 'pa-2539', dropiId: 2539, slug: 'audifonos-bluetooth-estuche-power-bank' };
export const NOT_IN_STOCK_FILE = { id: 'pa-5737', dropiId: 5737, slug: 'escaner-obd2-bluetooth-elm327' };
export const CR_SOLD_OUT = { id: 'cr-373', dropiId: 373 };

export const STOCK_OVERRIDES: Record<string, Record<string, number | null>> = {
  pa: { [SOLD_OUT_ZERO.dropiId]: 0, [SOLD_OUT_TWO.dropiId]: 2, [STOCK_EXACTLY_THREE.dropiId]: 3, [NOT_IN_STOCK_FILE.dropiId]: null },
  cr: { [CR_SOLD_OUT.dropiId]: 0 },
};

// Costa Rica: colones without decimals. Camera: 18900, 2 for 32900 in promo; regular 29900.
export const CR_CAMERA = { id: 'cr-2665', slug: 'mini-camara-wifi-sensor-movimiento', promo: { 1: '₡18.900', 2: '₡32.900' }, promoColones: { 1: 18900, 2: 32900, 3: 51800 } };
export const CR_WASHER = { id: 'cr-331', slug: 'mini-lavadora-portatil-1-litro', promoColones: { 1: 17900 } };

// Locations (Dropi ids)
export const PA_LOC = {
  panama: { id: 1, name: 'PANAMA', city: { id: 497, name: '24 DE DICIEMBRE' } },
  losSantos: { id: 13, name: 'LOS SANTOS', cityWithoutCod: { id: 706, name: 'EL MUÑOZ' } },
};
export const CR_LOC = {
  alajuela: {
    id: 2, name: 'ALAJUELA',
    cantonWithDistricts: { id: 497, name: 'ALAJUELA', district: { id: 496, name: 'CARRIZAL' } },
    cantonWithoutDistricts: { id: 198, name: 'AGUAS CLARAS' },
    districtOfAnotherCanton: { id: 864, name: 'CANGREJAL' }, // belongs to ACOSTA (San José)
  },
  sanJose: { id: 1, name: 'SAN JOSE' },
};
