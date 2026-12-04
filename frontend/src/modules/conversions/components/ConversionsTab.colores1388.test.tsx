// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';

/*
  Gemela de CRM#1388 · Los colores de «Compras y cobros» (la pestaña de la ficha).

  En el 360 esta pestaña ya usa los colores del tema (success, warning,
  destructive, info, primary): cambian con el modo oscuro y con la marca.
  ISEIE tenía 27 sitios con los de Tailwind fijos (green, orange, red, sky,
  violet, amber, emerald, indigo). En la ficha se notaba: la tarjeta de arriba
  decía «Pendiente» en ámbar y la de dentro en naranja.

  1) Se pinta todo lo que lleva color: una venta pagada, una vencida (fraccionada,
     con descuento, un abono, un pago por Stripe con factura en borrador y dos
     cuotas, una cobrada y otra vencida), una pendiente y el diálogo de borrar.
  2) Y por si algo no llega a pintarse, el fichero entero, sin un solo color fijo.
*/

const PASADO = '2026-11-15';
const FUTURO = '2099-01-01';

const VENTAS = [
  { id: 1, lead_id: 41, project_id: 1, producto_contratado: 'Curso pagado', importe_total: 500, importe_pagado: 500, metodo_pago: 'transferencia', fecha_conversion: '2026-10-01', descuento_tipo: 'none', descuento_importe: 0 },
  { id: 2, lead_id: 41, project_id: 1, producto_contratado: 'Máster vencido', importe_total: 1200, importe_pagado: 400, metodo_pago: 'fraccionado', fecha_conversion: '2026-10-02', fecha_compromiso_pago: PASADO, descuento_tipo: 'porcentaje', descuento_valor: 10, descuento_importe: 120, payments_count: 1 },
  { id: 3, lead_id: 41, project_id: 1, producto_contratado: 'Diplomado pendiente', importe_total: 300, importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: '2026-10-03', fecha_compromiso_pago: FUTURO, descuento_tipo: 'none', descuento_importe: 0 },
];

const DETALLE = {
  payments: [{ id: 7, importe: 400, fecha: '2026-11-01', metodo: 'tarjeta_stripe', pagado_por_stripe: true, factura_id: 9, factura_tipo: 'factura', factura_estado: 'borrador' }],
  installments: [
    { id: 1, numero: 1, importe: 400, fecha_vencimiento: '2026-11-01', fecha_cobro: '2026-11-01', metodo: 'tarjeta_stripe', pagado_por_stripe: true },
    { id: 2, numero: 2, importe: 400, fecha_vencimiento: PASADO, fecha_cobro: null },
  ],
};

vi.mock('../api/conversions.api', () => ({
  conversionsApi: new Proxy({}, {
    get: (_t, nombre) => {
      if (nombre === 'byLead') return () => Promise.resolve({ success: true, data: VENTAS });
      if (nombre === 'getById') return () => Promise.resolve({ success: true, data: DETALLE });
      if (nombre === 'listRefunds') {
        return (id: number) => Promise.resolve({ success: true, data: id === 2 ? [{ id: 5, importe: 50, fecha: '2026-11-20', motivo: 'Material no entregado' }] : [] });
      }
      return () => Promise.resolve({ success: true, data: [] });
    },
  }),
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/invoices/api/invoices.api', () => ({
  invoicesApi: new Proxy({}, { get: () => () => Promise.resolve({ success: true, data: [] }) }),
}));
vi.mock('@/modules/invoices/components/InvoiceButton', () => ({ default: () => null }));
vi.mock('@/modules/invoices/components/EmitirBorradorDialog', () => ({ default: () => null }));
vi.mock('@/modules/invoices/components/SendInvoiceDialog', () => ({ default: () => null }));
vi.mock('./ConversionDialog', () => ({ default: () => null }));
vi.mock('./PaymentDialog', () => ({ default: () => null }));
vi.mock('./RefundDialog', () => ({ default: () => null }));
vi.mock('./EditConversionDialog', () => ({ default: () => null }));
vi.mock('./InstallmentsDialog', () => ({ default: () => null }));

const { default: ConversionsTab } = await import('./ConversionsTab');

afterEach(() => { cleanup(); });

// bg-green-100, dark:text-sky-300, hover:bg-red-50, border-amber-400...
const PALETA = 'rose|sky|emerald|amber|violet|blue|green|orange|red|indigo|yellow|purple|teal|lime|pink|fuchsia|cyan';
const COLOR_FIJO = new RegExp(`(?:^|[\\s:'"\`])(?:bg|text|border|ring)-(?:${PALETA})-\\d{2,3}`);

function clasesConColorFijo() {
  return [...document.querySelectorAll('[class]')]
    .map((el) => el.getAttribute('class') || '')
    .filter((c) => COLOR_FIJO.test(c));
}

async function pintarPestana() {
  render(<ConversionsTab lead={{ id: 41 } as never} projectId={1} canManage />);
  await screen.findByText('Máster vencido');
  // Lo que llega en una segunda petición: abono, pagos y cuotas.
  await screen.findByText(/Material no entregado/);
  await screen.findByText('Inicial pagada');
  await waitFor(() => expect(screen.getAllByText('Pagado por Stripe').length).toBe(2));
  await screen.findByText(/vencida/);
}

describe('«Compras y cobros» de ISEIE · colores del tema (gemela de CRM#1388)', () => {
  it('salen las piezas con color (si no, la prueba no probaría nada)', async () => {
    await pintarPestana();
    expect(screen.getByText('Pagado', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Vencido', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getAllByText('Pendiente', { selector: 'span' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Inicial pagada')).toBeInTheDocument();
    expect(screen.getAllByText('Pagado por Stripe').length).toBe(2);
  });

  it('ventas, insignias, descuento, abonos, pagos y cuotas: ningún color fijo', async () => {
    await pintarPestana();
    expect(clasesConColorFijo()).toEqual([]);
  });

  it('el diálogo de borrar una venta: ningún color fijo', async () => {
    await pintarPestana();
    fireEvent.click(screen.getAllByTitle('Eliminar')[0]);
    await waitFor(() => expect(document.querySelector('.fixed.inset-0')).not.toBeNull());
    expect(clasesConColorFijo()).toEqual([]);
  });

  it('el fichero entero, también lo que no se ha pintado: ningún color fijo', () => {
    // Vitest corre desde frontend/ (en jsdom, import.meta.url no es una ruta de disco).
    const fuente = readFileSync('src/modules/conversions/components/ConversionsTab.tsx', 'utf8');
    // Se busca en la línea entera; se recorta solo para el mensaje.
    const lineas = fuente.split('\n')
      .map((l, i) => ({ n: i + 1, l }))
      .filter(({ l }) => COLOR_FIJO.test(l))
      .map(({ n, l }) => `${n}: ${l.trim().slice(0, 90)}`);
    expect(lineas).toEqual([]);
  });
});
