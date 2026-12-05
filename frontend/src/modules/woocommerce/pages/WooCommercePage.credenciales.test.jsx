// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/*
  WooCommerce · guardar las credenciales (gemela del arreglo de MultiCRM).
  La ruta pide el campus en la dirección (`?projectId=`), que es lo que
  comprueba projectAccess; la pantalla lo mandaba solo en el cuerpo
  (`project_id`) y el servidor respondía 400 «projectId requerido». No se
  podían guardar, ni tampoco «Auto-detectar CPTs» ni probar el scraper, que
  guardan antes.
*/

const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 15, nombre: 'Campus' } }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a), put: (...a) => put(...a), post: vi.fn() } }));
vi.mock('../components/WebsDelCatalogo', () => ({ default: () => null }));

const { default: WooCommercePage } = await import('./WooCommercePage');

beforeEach(() => {
  get.mockReset(); put.mockReset();
  get.mockResolvedValue({ success: true, data: null });
  put.mockResolvedValue({ success: true, data: {} });
});
afterEach(cleanup);

describe('WooCommerce · guardar las credenciales', () => {
  it('manda el campus en la dirección, que es lo que comprueba el servidor', async () => {
    render(<WooCommercePage />);
    fireEvent.change(await screen.findByPlaceholderText('https://tu-tienda.com'), { target: { value: 'https://tienda.test' } });
    fireEvent.change(screen.getByPlaceholderText('Consumer key (ck_...)'), { target: { value: 'ck_x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const [url, cuerpo] = put.mock.calls[0];
    expect(url).toBe('/woocommerce/credentials?projectId=15');
    expect(cuerpo).toMatchObject({ store_url: 'https://tienda.test', consumer_key: 'ck_x' });
  });
});
