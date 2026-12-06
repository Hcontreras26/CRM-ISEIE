// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

/*
  Gemela de CRM#1389 · Árbol de categorías igual que en MultiCRM: el mismo
  subtítulo y la hora de la última sincronización en castellano.
*/

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 15, nombre: 'Campus' } }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const { default: CategoriesTreePage } = await import('./CategoriesTreePage');

const ARBOL = [
  { id: 10, parent_id: null, nombre: 'Psicología', source: 'manual', productos_count: 1, children: [
    { id: 11, parent_id: 10, nombre: 'Psicología infantil', source: 'manual', productos_count: 1, children: [] },
  ] },
];
const SYNC = { id: 1, status: 'success', total_fetched: 4, total_created: 0, total_updated: 4, total_skipped: 0, elapsed_seconds: 6, started_at: '2026-12-05T13:41:26Z', finished_at: '2026-12-05T13:41:32Z' };

beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async (url) => (String(url).startsWith('/product-categories/tree') ? { success: true, data: ARBOL }
    : String(url).startsWith('/woocommerce/runs/current') ? { success: true, data: SYNC } : { success: true, data: null }));
});
afterEach(cleanup);

describe('Árbol de categorías (gemela de CRM#1389)', () => {
  it('el subtítulo es el mismo que en MultiCRM', async () => {
    render(<CategoriesTreePage />);
    expect(await screen.findByText('Jerarquía de N niveles. Pasa el ratón sobre un nodo para ver sus acciones.')).toBeInTheDocument();
  });

  it('la hora de la última sincronización, en castellano (sin AM/PM)', async () => {
    render(<CategoriesTreePage />);
    const linea = await screen.findByText(/finalizó/);
    expect(linea.textContent).toMatch(/finalizó \d{1,2}:\d{2}:\d{2}$/);
    expect(linea.textContent).not.toMatch(/AM|PM/);
  });
});
