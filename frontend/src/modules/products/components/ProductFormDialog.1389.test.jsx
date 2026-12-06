// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';

/*
  Gemela de CRM#1389 · La categoría en el formulario del producto, como en
  MultiCRM. Antes ISEIE no dejaba elegirla: solo la ponía la sincronización de
  WooCommerce, y quien creaba un producto a mano lo dejaba sin categoría.
*/

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/hooks/useDialogA11y', () => ({ useEscapeKey: () => {} }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 15, producto_label: 'Producto' } }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a) } }));
vi.mock('@/modules/products/api/products.api', () => ({
  uploadProductImage: vi.fn(), deleteProductImage: vi.fn(), getProductImageUrl: vi.fn(),
}));

const { default: ProductFormDialog } = await import('./ProductFormDialog');

const ARBOL = [
  { id: 10, parent_id: null, nombre: 'Psicología' },
  { id: 11, parent_id: 10, nombre: 'Psicología infantil' },
  { id: 20, parent_id: null, nombre: 'Educación' },
  { id: 21, parent_id: 20, nombre: 'Educación primaria' },
];
const MASTER = { id: 1, nombre: 'Máster en Psicología Infantil', precio: '1200.00', moneda: 'EUR', categoria_id: 10, subcategoria_id: 11 };

// `Select` elige con onMouseDown, no con click, y el texto hay que buscarlo
// dentro de la lista abierta (lo mismo que en la prueba de la cascada).
function elegirEn(nivel, texto) {
  fireEvent.click(screen.getByLabelText(`Categoría ${nivel}`));
  fireEvent.mouseDown(within(screen.getByRole('listbox')).getByText(texto));
}

async function abrir(product, onSubmit = vi.fn().mockResolvedValue(undefined)) {
  render(<ProductFormDialog open onClose={() => {}} product={product} onSubmit={onSubmit} />);
  await waitFor(() => expect(get).toHaveBeenCalledWith('/product-categories/project/15'));
  await screen.findByLabelText('Categoría 1');
  return onSubmit;
}

beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async (url) => (String(url).startsWith('/product-categories/project/')
    ? { success: true, data: ARBOL }
    : { success: true, data: [] }));
});
afterEach(cleanup);

describe('Formulario del producto · categoría (gemela de CRM#1389)', () => {
  it('pide las categorías de su campus y enseña la del producto', async () => {
    await abrir(MASTER);
    expect(screen.getByText('Categorización')).toBeInTheDocument();
    expect(screen.getByLabelText('Categoría 1')).toHaveTextContent('Psicología');
  });

  it('editar otra cosa no toca la categoría ni la subcategoría', async () => {
    const onSubmit = await abrir(MASTER);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ categoria_id: 10, subcategoria_id: 11 });
  });

  it('cambiar la categoría la guarda, y la subcategoría vieja se limpia', async () => {
    const onSubmit = await abrir(MASTER);
    elegirEn(1, 'Educación');
    elegirEn(2, 'Educación primaria');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ categoria_id: 21, subcategoria_id: null });
  });

  it('las secciones en el orden de MultiCRM: programa, convocatoria y luego «Sin desarrollar»', async () => {
    await abrir(MASTER);
    const antes = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const programa = screen.getByText(/Datos del programa/i);
    const convocatoria = screen.getByText(/^Convocatoria/i);
    const sinDesarrollar = screen.getByText('Sin desarrollar');
    expect(antes(programa, convocatoria)).toBe(true);
    expect(antes(convocatoria, sinDesarrollar)).toBe(true);
  });

  it('un producto nuevo sale con la categoría elegida', async () => {
    const onSubmit = await abrir(null);
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Curso nuevo' } });
    elegirEn(1, 'Psicología');
    fireEvent.click(screen.getByRole('button', { name: /^Crear / }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ nombre: 'Curso nuevo', categoria_id: 10, subcategoria_id: null });
  });
});
