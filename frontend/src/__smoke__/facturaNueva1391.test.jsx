// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Tanda 7 de unificar pantallas (#1391) · Nueva factura y la ficha de la
  factura (la misma pantalla con ?editId=).
*/

const ctx = vi.hoisted(() => ({
  proyecto: { id: 1, nombre: 'Campus A', sociedad_emisora_id: 7 },
  proyectos: [{ id: 1, nombre: 'Campus A', sociedad_emisora_id: 7 }, { id: 2, nombre: 'Campus B', sociedad_emisora_id: 7 }],
  factura: null,
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: ctx.proyecto, projects: ctx.proyectos, activeIssuerId: null }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin' } }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/api/client', () => ({
  default: {
    get: vi.fn((url) => Promise.resolve(url.startsWith('/products')
      ? { success: true, data: [{ id: 5, nombre: 'Máster TCC', precio: 900 }] }
      : url.startsWith('/invoices/siguiente-numero')
        ? { success: true, data: { codigo: '2026/0007', siguiente: 7, serie: 'A', huecos: [] } }
        : { success: false })),
  },
}));
vi.mock('@/modules/conversions/api/conversions.api', () => ({
  conversionsApi: { byLead: vi.fn().mockResolvedValue({ success: true, data: [] }) },
}));
vi.mock('@/modules/invoices/api/invoices.api', () => ({
  invoicesApi: {
    getConfig: vi.fn().mockResolvedValue({ success: true, data: {} }),
    listIssuers: vi.fn().mockResolvedValue({ success: true, data: [{ id: 3, razon_social: 'Campus A SL', nif: 'B1', es_default: true }] }),
    listRegimenes: vi.fn().mockResolvedValue({ success: true, data: [{ id: 9, nombre: 'España', aplica_iva: true, iva_pct: 21 }] }),
    resolveRegimen: vi.fn().mockResolvedValue({ success: false }),
    list: vi.fn().mockResolvedValue({ success: true, data: [] }),
    leadFiscalData: vi.fn().mockResolvedValue({ success: false }),
    getOne: vi.fn(() => Promise.resolve({ success: true, data: ctx.factura })),
  },
}));

import InvoiceCreatePage from '@/modules/invoices/pages/InvoiceCreatePage';

const FACTURA = {
  id: 599, tipo: 'factura', estado: 'emitida', numero: 4, codigo: '2026/0004', project_id: 1, issuer_id: 3,
  cliente_tipo: 'empresa', cliente_nombre: 'Empresa Ejemplo SL', cliente_nif: 'B12345678', cliente_pais: 'ES',
  iva_pct: 21, iva_incluido: false, moneda: 'EUR', fecha_emision: '2026-12-01',
  items: [{ descripcion: 'Formación a medida', cantidad: 1, precio_unitario: 12345.5 }],
};

const abrir = async (ruta = '/facturas/nueva') => {
  const r = render(<MemoryRouter initialEntries={[ruta]}><InvoiceCreatePage /></MemoryRouter>);
  await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
  await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
  return r;
};

describe('Nueva factura y su ficha (#1391)', () => {
  beforeEach(() => {
    ctx.proyecto = { id: 1, nombre: 'Campus A', sociedad_emisora_id: 7 };
    ctx.factura = { ...FACTURA };
  });
  afterEach(cleanup);

  // Antes salían con punto («12345.50»), y en la lista y en el PDF con coma.
  it('los importes se leen como en el resto del CRM: con coma y punto de millar', async () => {
    const { container } = await abrir('/facturas/nueva?editId=599');
    expect(screen.getByText(/Total conceptos: 12\.345,50/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/12345\.50/);
  });

  // En el móvil la cabecera de columnas no sale, y los conceptos quedaban sin título.
  it('en el móvil, los conceptos llevan su título', async () => {
    await abrir();
    const titulo = screen.getByText('Conceptos');
    expect(titulo.className).toMatch(/sm:hidden/);
  });

  // Como en el 360: con «Todos» puesto pregunta de qué campus es, en vez de
  // dejar una pantalla con «Selecciona un proyecto.» y nada que hacer.
  it('sin campus puesto, pregunta cuál, con el desplegable ya enfocado', async () => {
    ctx.proyecto = { id: -1, nombre: 'Todos' };
    const { container } = await abrir();
    expect(container.querySelector('select')).toBeNull();
    const campus = screen.getByRole('combobox', { name: 'Campus de la factura' });
    expect(document.activeElement).toBe(campus);
  });
});
