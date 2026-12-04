// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

/*
  Gemela de CRM#1388 · Los colores de la ficha del cliente.

  En el 360 la ficha usa los colores del tema (success, info, warning,
  destructive): cambian con el modo oscuro y con la marca. ISEIE tenía los de
  Tailwind fijos (emerald, blue, amber, green, red, violet...). Esta prueba pinta
  todo lo que lleva color (avatar, insignia «Cliente», tarjetas, WhatsApp,
  Fusionar, Eliminar y las cuatro clases de interacción) y comprueba que no
  queda ninguno fijo.
*/

const LEAD = {
  id: 5, nombre: 'Ana Ruiz', email: 'ana@ejemplo.com', telefono: '+34600000000', responsable_id: 41, project_id: 1,
  interactions: [
    { id: 1, tipo: 'llamada', nota: 'Llamada', created_at: '2026-12-01T10:00:00Z' },
    { id: 2, tipo: 'email', nota: 'Correo', created_at: '2026-12-01T11:00:00Z' },
    { id: 3, tipo: 'whatsapp', nota: 'Mensaje', created_at: '2026-12-01T12:00:00Z' },
    { id: 4, tipo: 'nota', nota: 'Nota', created_at: '2026-12-01T13:00:00Z' },
  ],
};

vi.mock('@/shared/api/client', () => ({
  default: { get: vi.fn(async () => ({ success: true, data: LEAD })), post: vi.fn() },
  API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {},
}));
vi.mock('@/modules/conversions/api/conversions.api', () => ({ conversionsApi: { byLead: vi.fn(async () => ({ success: true, data: [] })) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'superadmin' } }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus Uno' } }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('../hooks/useAvanceMoodle', () => ({ useAvanceMoodle: () => ({ datos: null, cargando: false, error: null }) }));
vi.mock('../hooks/useSuspensionesMoodle', () => ({ useSuspensionesMoodle: () => ({ datos: null, cargando: false, error: null }) }));
vi.mock('@/modules/apostillas/components/ApostillasBloque', () => ({ default: () => null }));
vi.mock('@/modules/conversions/components/ConversionsTab', () => ({ default: () => null }));

const { default: ClientDetailPage } = await import('./ClientDetailPage');

afterEach(() => { cleanup(); });

// bg-emerald-100, dark:text-sky-300, hover:bg-green-50, focus:ring-red-400/40...
const COLOR_FIJO = /(?:^|[\s:])(?:bg|text|border|ring)-(?:rose|sky|emerald|amber|violet|blue|green|orange|red)-\d{2,3}/;

function clasesConColorFijo() {
  return [...document.querySelectorAll('[class]')]
    .map((el) => el.getAttribute('class'))
    .filter((c) => COLOR_FIJO.test(c));
}

async function pintarFicha() {
  render(
    <MemoryRouter initialEntries={['/clients/5']}>
      <Routes><Route path="/clients/:id" element={<ClientDetailPage />} /></Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getAllByText('Ana Ruiz').length).toBeGreaterThan(0));
}

describe('Ficha del cliente de ISEIE · colores del tema (gemela de CRM#1388)', () => {
  it('salen las piezas con color (si no, la prueba no probaría nada)', async () => {
    await pintarFicha();
    expect(screen.getByText('Cliente')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir el chat en el CRM' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fusionar cliente duplicado' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eliminar cliente (soft delete)' })).toBeInTheDocument();
  });

  it('cabecera, tarjetas y botones: ningún color fijo', async () => {
    await pintarFicha();
    expect(clasesConColorFijo()).toEqual([]);
  });

  it('las cuatro clases de interacción: ningún color fijo', async () => {
    await pintarFicha();
    fireEvent.click(screen.getByRole('button', { name: /Interacciones/ }));
    await waitFor(() => expect(screen.getByText('Mensaje')).toBeInTheDocument());
    expect(clasesConColorFijo()).toEqual([]);
  });
});
