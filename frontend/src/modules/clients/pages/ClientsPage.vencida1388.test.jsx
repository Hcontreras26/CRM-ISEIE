// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Gemela de CRM#1388 · «Próximo vencimiento» en rojo si ya pasó.

  En el 360 la primera cuota sin cobrar sale en rojo y con «· vencida» cuando
  su fecha ya pasó; en ISEIE salía igual que una de la semana que viene.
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


// Ana tiene la próxima cuota en 2020 (vencida); Bea, en 2099.
const CLIENTES = [
  { id: 7, nombre: 'Ana Ruiz', email: 'ana@ejemplo.com', total_compras: 900, total_pagado: 300, pendiente: 600,
    total_cuotas: 3, cuotas_pagadas: 1, cuotas_pendientes: 2, total_pagos: 1, proximo_vencimiento: '2020-01-15' },
  { id: 8, nombre: 'Bea Gil', email: 'bea@ejemplo.com', total_compras: 600, total_pagado: 0, pendiente: 600,
    total_cuotas: 3, cuotas_pagadas: 0, cuotas_pendientes: 3, total_pagos: 0, proximo_vencimiento: '2099-03-01' },
  { id: 9, nombre: 'Carla Paz', email: 'carla@ejemplo.com', total_compras: 300, total_pagado: 300, pendiente: 0,
    total_cuotas: 0, cuotas_pagadas: 0, cuotas_pendientes: 0, total_pagos: 1, proximo_vencimiento: null },
];

beforeEach(() => {
  api.get.mockImplementation(async (url) => (String(url).startsWith('/leads?')
    ? { success: true, data: CLIENTES, pagination: { total: 3, totalPages: 1 } }
    : { success: true, data: [] }));
});
afterEach(() => { cleanup(); api.get.mockReset(); });

const pintar = async () => {
  render(<MemoryRouter initialEntries={['/clients']}><ClientsPage /></MemoryRouter>);
  await waitFor(() => expect(within(screen.getByRole('table')).getByText('Ana Ruiz')).toBeInTheDocument());
};

describe('Clientes de ISEIE · cuota vencida (gemela de CRM#1388)', () => {
  it('en la tabla, la cuota ya pasada sale en rojo y con «vencida»; la que no, solo con su fecha', async () => {
    await pintar();
    const tabla = screen.getByRole('table');
    const filaAna = within(tabla).getByText('Ana Ruiz').closest('tr');
    const filaBea = within(tabla).getByText('Bea Gil').closest('tr');
    expect(within(filaAna).getByText(/vencida/)).toHaveClass('text-destructive');
    expect(within(filaBea).queryByText(/vencida/)).toBeNull();
  });

  it('sin cuotas pendientes sale un guion, sin «vencida»', async () => {
    await pintar();
    const filaCarla = within(screen.getByRole('table')).getByText('Carla Paz').closest('tr');
    expect(within(filaCarla).queryByText(/vencida/)).toBeNull();
    expect(within(filaCarla).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('en las tarjetas del móvil, también', async () => {
    await pintar();
    // Las tarjetas son lo que queda fuera de la tabla: una «vencida» ahí, la de Ana.
    const fuera = screen.getAllByText(/vencida/).filter((e) => !e.closest('table'));
    expect(fuera).toHaveLength(1);
    expect(fuera[0]).toHaveClass('text-destructive');
  });
});
