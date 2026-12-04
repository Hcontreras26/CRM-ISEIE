// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

/*
  Gemela de CRM#1388 · La ficha del cliente: quién gestiona sus ventas.

  Como en el 360 (y como pide la norma de permisos, CRM#423): hacen falta las dos
  cosas, el permiso `conversions.edit` (QUÉ puede hacer) y que el cliente sea suyo
  o ser admin (SOBRE QUIÉN). Antes ISEIE solo miraba el rol: a una gestora a la que
  le quitaban «editar ventas» le seguían saliendo los botones, y el servidor le
  contestaba 403 al pulsarlos.

  Se mira el botón «Editar datos del cliente», que sale solo con `canManage`.
*/

const { yo, permisos } = vi.hoisted(() => ({ yo: { current: null }, permisos: { current: new Set() } }));

const LEAD = { id: 5, nombre: 'Ana Ruiz', email: 'ana@ejemplo.com', telefono: '+34600000000', responsable_id: 41, project_id: 1 };

vi.mock('@/shared/api/client', () => ({
  default: { get: vi.fn(async () => ({ success: true, data: LEAD })), post: vi.fn() },
  API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {},
}));
vi.mock('@/modules/conversions/api/conversions.api', () => ({ conversionsApi: { byLead: vi.fn(async () => ({ success: true, data: [] })) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: yo.current }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus Uno' } }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.current.has(k) }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('../hooks/useAvanceMoodle', () => ({ useAvanceMoodle: () => ({ datos: null, cargando: false, error: null }) }));
vi.mock('../hooks/useSuspensionesMoodle', () => ({ useSuspensionesMoodle: () => ({ datos: null, cargando: false, error: null }) }));
vi.mock('@/modules/apostillas/components/ApostillasBloque', () => ({ default: () => null }));
vi.mock('@/modules/conversions/components/ConversionsTab', () => ({ default: () => null }));

const { default: ClientDetailPage } = await import('./ClientDetailPage');

afterEach(() => { cleanup(); });

async function fichaComo(user, conPermiso) {
  yo.current = user;
  permisos.current = new Set(conPermiso ? ['conversions.edit'] : []);
  render(
    <MemoryRouter initialEntries={['/clients/5']}>
      <Routes><Route path="/clients/:id" element={<ClientDetailPage />} /></Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getAllByText('Ana Ruiz').length).toBeGreaterThan(0));
  return screen.queryByRole('button', { name: 'Editar datos del cliente' });
}

const GESTORA_DUENA = { id: 41, role: 'gestor' };
const OTRA_GESTORA = { id: 42, role: 'gestor' };
const ADMIN = { id: 1, role: 'admin' };

describe('Ficha del cliente de ISEIE · quién gestiona sus ventas (gemela de CRM#1388)', () => {
  it('la gestora dueña, con el permiso: sí', async () => {
    expect(await fichaComo(GESTORA_DUENA, true)).toBeInTheDocument();
  });

  it('la gestora dueña, SIN el permiso: no (antes sí, y el servidor daba 403)', async () => {
    expect(await fichaComo(GESTORA_DUENA, false)).toBeNull();
  });

  it('otra gestora, aunque tenga el permiso: no', async () => {
    expect(await fichaComo(OTRA_GESTORA, true)).toBeNull();
  });

  it('un admin con el permiso: sí, aunque el cliente no sea suyo', async () => {
    expect(await fichaComo(ADMIN, true)).toBeInTheDocument();
  });

  it('un admin al que le han quitado el permiso: no (antes sí)', async () => {
    expect(await fichaComo(ADMIN, false)).toBeNull();
  });
});
