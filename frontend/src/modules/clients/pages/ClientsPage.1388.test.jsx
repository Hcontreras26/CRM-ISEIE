// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Gemela de CRM#1388 · Clientes: «Estado de pago» también en ISEIE.

  El 360 tenía «Estado de pago» y no «Estado de cuotas»; ISEIE, al revés.
  Unificados (CRM#1380, tanda 4): los dos en los dos CRM, y los dos se piden al
  servidor (`estadoPago` e `installmentStatus`).
*/

const { api, AMBITO } = vi.hoisted(() => {
  const campus = { id: 1, nombre: 'Campus Uno' };
  // El mismo objeto en cada pintado, como el contexto de verdad: uno nuevo cada
  // vez y la lista lo toma por un cambio de campus y se vuelve a pedir sin parar.
  return { api: { get: vi.fn() }, AMBITO: { activeProject: campus, projects: [campus] } };
});

vi.mock('@/shared/api/client', () => ({
  default: { get: (...a) => api.get(...a), post: vi.fn(async () => ({ success: true })) },
  API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {},
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 41, role: 'admin' } }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => AMBITO }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true, veGestoras: false, llevaEquipo: false }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/lib/suspensionesMoodle', () => ({ useSuspensionesMoodleEncendidas: () => false }));
vi.mock('@/modules/reports/components/ComoVoy', () => ({ default: () => null }));

const { default: ClientsPage } = await import('./ClientsPage');

// Ana está pagada del todo: si la lista filtrara el pago en el navegador, con
// «Sin pagar» desaparecería. Se enseña lo que manda el servidor.
const CLIENTES = [
  { id: 7, nombre: 'Ana Ruiz', email: 'ana@ejemplo.com', total_compras: 900, total_pagado: 900, pendiente: 0,
    total_cuotas: 2, cuotas_pagadas: 2, cuotas_pendientes: 0, total_pagos: 2 },
];

const ultimaPeticion = () => {
  const urls = api.get.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/leads?'));
  return new URLSearchParams(urls.at(-1).split('?')[1]);
};

beforeEach(() => {
  api.get.mockImplementation(async (url) => (String(url).startsWith('/leads?')
    ? { success: true, data: CLIENTES, pagination: { total: 1, totalPages: 1 } }
    : { success: true, data: [] }));
});
afterEach(() => { cleanup(); api.get.mockReset(); });

const pintar = async () => {
  render(<MemoryRouter initialEntries={['/clients']}><ClientsPage /></MemoryRouter>);
  await waitFor(() => expect(within(screen.getByRole('table')).getByText('Ana Ruiz')).toBeInTheDocument());
};
const abrirFiltros = () => fireEvent.click(screen.getByRole('button', { name: /Filtros/ }));
const elegir = (etiqueta, valor) => {
  const fila = screen.getByText(etiqueta).parentElement;
  fireEvent.change(within(fila).getByRole('combobox'), { target: { value: valor } });
};

describe('Clientes de ISEIE · «Estado de pago» (gemela de CRM#1388)', () => {
  it('el panel lo ofrece, con las mismas cuatro opciones que el 360', async () => {
    await pintar();
    abrirFiltros();
    const fila = screen.getByText('Estado de pago').parentElement;
    const opciones = within(fila).getAllByRole('option').map((o) => o.textContent);
    expect(opciones).toEqual(['Cualquier estado de pago', 'Pagados', 'Pago parcial', 'Sin pagar', 'Sin compras registradas']);
  });

  it('se manda al servidor como estadoPago, y la lista no vuelve a filtrar', async () => {
    await pintar();
    abrirFiltros();
    elegir('Estado de pago', 'sin_pagar');
    await waitFor(() => expect(ultimaPeticion().get('estadoPago')).toBe('sin_pagar'));
    expect(within(screen.getByRole('table')).getByText('Ana Ruiz')).toBeInTheDocument();
    // Y sale su píldora, para quitarlo sin abrir el panel.
    expect(screen.getByRole('button', { name: 'Quitar filtro Sin pagar' })).toBeInTheDocument();
  });

  it('el de cuotas que ya tenía ISEIE sigue igual', async () => {
    await pintar();
    abrirFiltros();
    elegir('Estado de cuotas', 'pending');
    await waitFor(() => expect(ultimaPeticion().get('installmentStatus')).toBe('pending'));
  });

  it('sin filtros no se manda ninguno de los dos', async () => {
    await pintar();
    expect(ultimaPeticion().has('estadoPago')).toBe(false);
    expect(ultimaPeticion().has('installmentStatus')).toBe(false);
  });
});
