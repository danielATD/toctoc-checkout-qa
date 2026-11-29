// Helpers for talking to the store API directly (orders, simulated payments, admin).
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { ADMIN_TOKEN } from './env.ts';
import { CR_LOC, PA_LOC } from './catalog.ts';

export type Item = { id: string; qty: number | unknown; price?: unknown };
export type OrderBody = Record<string, unknown>;

export function paOrder(phone: string, items: Item[], extra: OrderBody = {}): OrderBody {
  return {
    pais: 'pa', origen: 'carrito', pago: 'cod', items,
    cliente: { nombre: 'Prueba', apellido: 'QA', telefono: phone },
    entrega: { provincia_id: PA_LOC.panama.id, ciudad_id: PA_LOC.panama.city.id, district_id: null, direccion: 'Calle 50, edificio de prueba, apto 4B', referencias: 'PRUEBA QA' },
    notas: '', website: '',
    ...extra,
  };
}

export function crOrder(phone: string, items: Item[], extra: OrderBody = {}): OrderBody {
  const a = CR_LOC.alajuela;
  return {
    pais: 'cr', origen: 'carrito', pago: 'cod', items,
    cliente: { nombre: 'Prueba', apellido: 'QA', telefono: phone },
    entrega: { provincia_id: a.id, ciudad_id: a.cantonWithDistricts.id, district_id: a.cantonWithDistricts.district.id, direccion: '200 m norte de la iglesia, casa esquinera', referencias: '' },
    notas: '', website: '',
    ...extra,
  };
}

export async function postOrder(request: APIRequestContext, body: unknown, base = ''): Promise<{ res: APIResponse; json: any }> {
  const res = await request.post(`${base}/api/pedido`, { data: body as object });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

/** Pays (or declines) a simulated PagueloFácil link and returns the parameters the gateway adds to the return URL. */
export async function mockPay(request: APIRequestContext, payUrl: string, approve: boolean, base = ''): Promise<Record<string, string>> {
  const code = new URL(payUrl, 'http://x').searchParams.get('code') || '';
  const res = await request.post(`${base}/pf-mock/pagar/`, { form: { code, accion: approve ? 'aprobar' : 'rechazar' }, maxRedirects: 0 });
  if (res.status() !== 303) throw new Error(`mock payment answered ${res.status()}`);
  const loc = new URL(res.headers()['location']);
  return Object.fromEntries(loc.searchParams);
}

export async function payAction(request: APIRequestContext, action: 'retorno' | 'estado' | 'reintentar' | 'contra-entrega', body: unknown, base = '') {
  const res = await request.post(`${base}/api/pago/${action}`, { data: body as object });
  return { res, json: await res.json().catch(() => ({})) };
}

export async function adminLogin(request: APIRequestContext, base = '', token = ADMIN_TOKEN): Promise<APIResponse> {
  return request.post(`${base}/admin/login`, { form: { token }, maxRedirects: 0 });
}

/** Minimal CSV parser for the admin export (quoted cells, CRLF, BOM). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export async function exportedOrder(request: APIRequestContext, numero: string, base = ''): Promise<Record<string, string> | undefined> {
  const res = await request.get(`${base}/admin/pedidos.csv?pruebas=1`);
  if (!res.ok()) throw new Error(`CSV export answered ${res.status()}`);
  return parseCsv(await res.text()).find((r) => r.numero === numero);
}
