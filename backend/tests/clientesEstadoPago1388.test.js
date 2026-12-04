import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * Gemela de CRM#1388 · Clientes: el filtro «Estado de pago», en el servidor.
 *
 * El 360 tenía este filtro (en el navegador) y ISEIE no; ISEIE tenía «Estado de
 * cuotas» y el 360 no. Unificados (CRM#1380, tanda 4): los dos en los dos CRM, y
 * los dos en el servidor.
 *
 * Primera parte: la validación de `estadoPago`. Segunda: la consulta, contra la
 * base, con cinco clientes en un campus propio:
 *
 *   PAGADO   · 900 facturado, 900 cobrado                    → «pagado»
 *   PARCIAL  · 900 facturado, 300 cobrado                    → «parcial»
 *   NADA     · 900 facturado, 0 cobrado                      → «sin_pagar»
 *   CERO     · una venta de 0 €                              → «sin_ventas»
 *   DOS      · dos ventas: 500 cobrada entera y 400 sin nada → «parcial» (suma las dos)
 *
 *   npx vitest run tests/clientesEstadoPago1388.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const leadModel = await import('../src/modules/leads/lead.model.js');
const { listLeadsSchema } = await import('../src/modules/leads/lead.validation.js');

const MARCA = `PAG${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { projects: [], leads: [], conversions: [] };
let P;
const L = {};

async function cliente(clave, ventas) {
  const [l] = await q(`INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id`,
    [P, `${MARCA} ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`]);
  ids.leads.push(l.id);
  L[clave] = l.id;
  for (const [total, pagado] of ventas) {
    const [v] = await q(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado)
                         VALUES ($1, $2, 'Máster 1388', $3, $4) RETURNING id`, [l.id, P, total, pagado]);
    ids.conversions.push(v.id);
  }
}

const quienes = async (estadoPago, extra = {}) => {
  const r = await leadModel.findAll({ projectId: P, page: 1, limit: 50, conConversion: true, estadoPago, ...extra });
  return r.leads.map((l) => l.id).sort((a, b) => a - b);
};
const de = (...claves) => claves.map((c) => L[c]).sort((a, b) => a - b);

beforeAll(async () => {
  const [p] = await q(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} Campus`, MARCA.toLowerCase(), `${MARCA}-key`]);
  P = p.id; ids.projects.push(P);
  await cliente('PAGADO', [[900, 900]]);
  await cliente('PARCIAL', [[900, 300]]);
  await cliente('NADA', [[900, 0]]);
  await cliente('CERO', [[0, 0]]);
  await cliente('DOS', [[500, 500], [400, 0]]);
}, 60000);

afterAll(async () => {
  await q(`DELETE FROM conversions WHERE id = ANY($1)`, [ids.conversions]);
  await q(`DELETE FROM leads WHERE id = ANY($1)`, [ids.leads]);
  await q(`DELETE FROM projects WHERE id = ANY($1)`, [ids.projects]);
});

describe('Clientes · estadoPago en la consulta (gemela de CRM#1388)', () => {
  it('los importes quedan como se han puesto (nada los recalcula por detrás)', async () => {
    const [r] = await q(`SELECT SUM(importe_pagado)::int AS cobrado FROM conversions WHERE lead_id = $1`, [L.DOS]);
    expect(r.cobrado).toBe(500);
  });

  it('sin filtro salen los cinco', async () => {
    expect(await quienes(undefined)).toEqual(de('PAGADO', 'PARCIAL', 'NADA', 'CERO', 'DOS'));
  });

  it('«pagado»: lo cobrado llega a lo facturado', async () => {
    expect(await quienes('pagado')).toEqual(de('PAGADO'));
  });

  it('«parcial»: algo cobrado y no todo, sumando todas sus ventas', async () => {
    expect(await quienes('parcial')).toEqual(de('PARCIAL', 'DOS'));
  });

  it('«sin_pagar»: facturado y nada cobrado', async () => {
    expect(await quienes('sin_pagar')).toEqual(de('NADA'));
  });

  it('«sin_ventas»: lo facturado es 0', async () => {
    expect(await quienes('sin_ventas')).toEqual(de('CERO'));
  });

  it('se junta con el de cuotas que ya tenía ISEIE: ninguno de estos tiene cuotas', async () => {
    expect(await quienes('parcial', { installmentStatus: 'no_plan' })).toEqual(de('PARCIAL', 'DOS'));
  });

  it('el total de la paginación cuenta lo filtrado', async () => {
    const r = await leadModel.findAll({ projectId: P, page: 1, limit: 1, conConversion: true, estadoPago: 'parcial' });
    expect(Number(r.total)).toBe(2);
    expect(r.leads).toHaveLength(1);
  });
});

describe('Clientes · estadoPago en la validación (gemela de CRM#1388)', () => {
  it('acepta los cuatro valores y los deja pasar tal cual', () => {
    for (const v of ['pagado', 'parcial', 'sin_pagar', 'sin_ventas']) {
      const r = listLeadsSchema.safeParse({ projectId: '1', estadoPago: v });
      expect(r.success).toBe(true);
      expect(r.data.estadoPago).toBe(v);
    }
  });

  it('rechaza un valor inventado', () => {
    expect(listLeadsSchema.safeParse({ projectId: '1', estadoPago: 'todo' }).success).toBe(false);
  });

  it('sin estadoPago sigue valiendo (es opcional)', () => {
    expect(listLeadsSchema.safeParse({ projectId: '1' }).success).toBe(true);
  });
});
