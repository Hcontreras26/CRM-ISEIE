// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

/*
  Gemela de CRM#1389 · el Catálogo de ISEIE, con lo que tiene el del 360.

  1a. «Nuevo producto» sale solo con `products.create` (en el catálogo, solo
      admin y soporte). Antes salía a todos y a la gestora el servidor le
      contestaba 403 al guardar.
  1b. «Editar» en cada producto, con `products.edit`: abre el formulario con sus
      datos y guarda con PATCH. ISEIE no tenía forma de editar un producto.
  1c. «Desactivar» (la papelera), con `products.delete`: pide confirmación y el
      producto queda inactivo, no se borra (DELETE en el servidor = active false).
  1d. Los filtros del 360: el árbol de categorías (una rama recorta la lista, y
      cuenta la subcategoría) y el estado, que por defecto enseña los activos.
  1e. «Sincronizar WC», con `woocommerce.sync`, y su aviso mientras corre. El
      estado solo se pregunta con `woocommerce.view` (sin él, el servidor da 403
      en cada vuelta: CRM#631).
*/

const { api, permisos } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  permisos: new Set(),
}));

vi.mock('@/shared/api/client', () => ({
  default: {
    get: (...a) => api.get(...a), post: (...a) => api.post(...a),
    patch: (...a) => api.patch(...a), delete: (...a) => api.delete(...a),
  },
  API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {},
}));
const CAMPUS = { id: 15, nombre: 'Campus Uno' };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 41, role: 'admin' }, activeProject: CAMPUS }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.has(k) }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/layout/Sidebar', () => ({ rutaPermitida: () => false }));
// El formulario de verdad tiene su propia prueba: aquí basta con saber con qué
// producto se abre y que «Guardar» llama a onSubmit.
vi.mock('../components/ProductFormDialog', () => ({
  default: ({ open, product, onSubmit, onClose }) => (open ? (
    <div role="dialog" aria-label={product ? `Editar ${product.nombre}` : 'Nuevo producto'}>
      <button type="button" onClick={async () => { try { await onSubmit({ nombre: 'Nombre nuevo' }); onClose(); } catch { /* sigue abierto */ } }}>Guardar</button>
    </div>
  ) : null),
}));

const { default: ProductsPage } = await import('./ProductsPage');

const PRODUCTOS = [
  { id: 1, nombre: 'Máster en Psicología Infantil', sku: 'MPI-01', precio: '1200.00', moneda: 'EUR', active: true, categoria_id: 10, subcategoria_id: 11, has_dossier: true, dossier_version: 2, subcategoria_nombre: 'Psicología infantil' },
  { id: 2, nombre: 'Curso de Lectoescritura', sku: 'CLE-05', precio: '290.00', moneda: 'EUR', active: true, categoria_id: 20, subcategoria_id: 21 },
  { id: 3, nombre: 'Curso de Pizarra Digital', sku: 'CPD-06', precio: '190.00', moneda: 'EUR', active: false, categoria_id: 20, subcategoria_id: 21 },
];
const ACTIVOS = PRODUCTOS.filter((p) => p.active).length;

// Psicología › Psicología infantil, Psicología clínica · Educación › Educación primaria
const nodo = (id, nombre, children = [], productos_count = 0) => ({ id, nombre, children, productos_count });
const ARBOL = [
  nodo(10, 'Psicología', [nodo(11, 'Psicología infantil'), nodo(12, 'Psicología clínica')], 1),
  nodo(20, 'Educación', [nodo(21, 'Educación primaria')], 2),
];

let productos = PRODUCTOS;
let corrida = null;
beforeEach(() => {
  productos = PRODUCTOS;
  corrida = null;
  api.get.mockImplementation(async (url) => {
    const u = String(url);
    if (u.startsWith('/products')) return { success: true, data: productos };
    if (u.startsWith('/product-categories/tree')) return { success: true, data: ARBOL };
    if (u.startsWith('/woocommerce/runs/current')) return { success: true, data: corrida };
    return { success: true, data: [] };
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); permisos.clear(); });

const pintar = async () => {
  render(
    <MemoryRouter initialEntries={['/products']}>
      <Routes>
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:id" element={<div>FICHA DEL PRODUCTO</div>} />
      </Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByText('Máster en Psicología Infantil')).toBeInTheDocument());
};

describe('Catálogo de ISEIE · «Nuevo producto» con su permiso (gemela de CRM#1389)', () => {
  it('con products.create, sale el botón', async () => {
    permisos.add('products.view').add('products.create');
    await pintar();
    expect(screen.getByRole('button', { name: /Nuevo producto/i })).toBeInTheDocument();
  });

  it('sin products.create (la gestora), no sale', async () => {
    permisos.add('products.view');
    await pintar();
    expect(screen.queryByRole('button', { name: /Nuevo producto/i })).toBeNull();
  });

  it('con el catálogo vacío y sin el permiso, tampoco sale «Crear primer producto»', async () => {
    permisos.add('products.view');
    productos = [];
    render(<MemoryRouter initialEntries={['/products']}><ProductsPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/Sin productos todavía/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Crear primer producto/i })).toBeNull();
  });
});

describe('Catálogo de ISEIE · «Editar» en cada producto (gemela de CRM#1389)', () => {
  it('sin products.edit, no hay «Editar»', async () => {
    permisos.add('products.view');
    await pintar();
    expect(screen.queryByRole('button', { name: /^Editar /i })).toBeNull();
  });

  it('con products.edit, cada producto tiene su «Editar», también en la vista de lista', async () => {
    permisos.add('products.view').add('products.edit');
    await pintar();
    expect(screen.getAllByRole('button', { name: /^Editar /i })).toHaveLength(ACTIVOS);
    fireEvent.click(screen.getByTitle('Vista de lista'));
    expect(screen.getAllByRole('button', { name: /^Editar /i })).toHaveLength(ACTIVOS);
    // Los inactivos también se editan (por ejemplo, para reactivarlos).
    fireEvent.click(screen.getByRole('button', { name: 'Todos los estados' }));
    expect(screen.getAllByRole('button', { name: /^Editar /i })).toHaveLength(PRODUCTOS.length);
  });

  it('abre el formulario con ese producto, sin irse a la ficha, y guarda con PATCH en su campus', async () => {
    permisos.add('products.view').add('products.edit');
    api.patch.mockResolvedValue({ success: true, data: { id: 1 } });
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Máster en Psicología Infantil' }));
    expect(screen.getByRole('dialog', { name: 'Editar Máster en Psicología Infantil' })).toBeInTheDocument();
    expect(screen.queryByText('FICHA DEL PRODUCTO')).toBeNull();
    const pedidasAntes = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/products/1?projectId=15', { nombre: 'Nombre nuevo' }));
    // Y la lista se vuelve a pedir, para enseñar el cambio.
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(pedidasAntes));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('si el servidor falla, el formulario no se cierra (no se pierde lo escrito)', async () => {
    permisos.add('products.view').add('products.edit');
    api.patch.mockRejectedValue(new Error('El SKU ya existe'));
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Curso de Lectoescritura' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(screen.getByRole('dialog', { name: 'Editar Curso de Lectoescritura' })).toBeInTheDocument();
  });
});

describe('Catálogo de ISEIE · «Desactivar» un producto (gemela de CRM#1389)', () => {
  it('sin products.delete, no hay papelera', async () => {
    permisos.add('products.view').add('products.edit');
    await pintar();
    expect(screen.queryByRole('button', { name: /^Desactivar /i })).toBeNull();
  });

  it('con products.delete, solo los activos tienen papelera (uno inactivo ya lo está)', async () => {
    permisos.add('products.view').add('products.delete');
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: 'Todos los estados' }));
    expect(screen.getByText('Curso de Pizarra Digital')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desactivar Máster en Psicología Infantil' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desactivar Curso de Pizarra Digital' })).toBeNull();
    fireEvent.click(screen.getByTitle('Vista de lista'));
    expect(screen.getAllByRole('button', { name: /^Desactivar /i })).toHaveLength(2);
  });

  it('pide confirmación; al cancelar no se llama al servidor', async () => {
    permisos.add('products.view').add('products.delete');
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Curso de Lectoescritura' }));
    expect(await screen.findByText(/dejará de estar visible pero no se eliminará/)).toBeInTheDocument();
    expect(screen.queryByText('FICHA DEL PRODUCTO')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('al confirmar, DELETE en su campus y la lista se vuelve a pedir', async () => {
    permisos.add('products.view').add('products.delete');
    api.delete.mockResolvedValue({ success: true, data: { id: 2, active: false } });
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Curso de Lectoescritura' }));
    const confirmar = await screen.findByRole('button', { name: /^Desactivar$/ });
    const pedidasAntes = api.get.mock.calls.length;
    fireEvent.click(confirmar);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/products/2?projectId=15'));
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(pedidasAntes));
    await waitFor(() => expect(screen.queryByText(/dejará de estar visible/)).toBeNull());
  });
});

describe('Catálogo de ISEIE · filtros de categoría y estado (gemela de CRM#1389)', () => {
  const lista = () => ['Máster en Psicología Infantil', 'Curso de Lectoescritura', 'Curso de Pizarra Digital']
    .filter((n) => screen.queryByText(n));

  it('pide el árbol de categorías de su campus y lo enseña', async () => {
    permisos.add('products.view');
    await pintar();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/product-categories/tree?projectId=15'));
    expect(await screen.findByText('Psicología')).toBeInTheDocument();
    expect(screen.getByText('Educación')).toBeInTheDocument();
  });

  it('por defecto, solo los activos; «Todos» y «Inactivos» enseñan el resto', async () => {
    permisos.add('products.view');
    await pintar();
    expect(lista()).toEqual(['Máster en Psicología Infantil', 'Curso de Lectoescritura']);
    fireEvent.click(screen.getByRole('button', { name: 'Todos los estados' }));
    expect(lista()).toEqual(['Máster en Psicología Infantil', 'Curso de Lectoescritura', 'Curso de Pizarra Digital']);
    fireEvent.click(screen.getByRole('button', { name: 'Solo inactivos' }));
    expect(lista()).toEqual(['Curso de Pizarra Digital']);
  });

  it('una rama recorta la lista, con sus hijas', async () => {
    permisos.add('products.view');
    await pintar();
    fireEvent.click(await screen.findByText('Educación'));
    expect(lista()).toEqual(['Curso de Lectoescritura']);
    fireEvent.click(screen.getByText('Psicología'));
    expect(lista()).toEqual(['Máster en Psicología Infantil']);
  });

  it('una subcategoría también filtra (el producto la lleva en subcategoria_id)', async () => {
    permisos.add('products.view');
    await pintar();
    const panel = await screen.findByRole('complementary', { name: 'Filtros del catálogo' });
    fireEvent.click(await within(panel).findByText('Psicología infantil'));
    expect(lista()).toEqual(['Máster en Psicología Infantil']);
  });

  it('sin resultados lo dice, y «Limpiar» lo deja todo como al entrar', async () => {
    permisos.add('products.view');
    await pintar();
    fireEvent.click(await screen.findByText('Psicología clínica'));
    expect(lista()).toEqual([]);
    expect(screen.getByText(/Sin resultados/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Limpiar/ })[0]);
    expect(lista()).toEqual(['Máster en Psicología Infantil', 'Curso de Lectoescritura']);
  });

  it('«Ocultar filtros» quita el panel y «Filtros» lo vuelve a poner', async () => {
    permisos.add('products.view');
    await pintar();
    expect(await screen.findByText('Psicología')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar filtros' }));
    expect(screen.queryByText('Psicología')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }));
    expect(screen.getByText('Psicología')).toBeInTheDocument();
  });
});

describe('Catálogo de ISEIE · «Sincronizar WC» (gemela de CRM#1389)', () => {
  const pidioEstado = () => api.get.mock.calls.some(([u]) => String(u).startsWith('/woocommerce/runs/current'));

  it('sin woocommerce.sync no hay botón, y sin woocommerce.view no se pregunta el estado', async () => {
    permisos.add('products.view');
    await pintar();
    expect(screen.queryByRole('button', { name: /Sincronizar WC/ })).toBeNull();
    expect(pidioEstado()).toBe(false);
  });

  it('con woocommerce.view se pregunta el estado de su campus', async () => {
    permisos.add('products.view').add('woocommerce.view');
    await pintar();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/woocommerce/runs/current?projectId=15'));
  });

  it('al pulsarlo lanza la importación de su campus y enseña que está corriendo', async () => {
    permisos.add('products.view').add('woocommerce.view').add('woocommerce.sync');
    api.post.mockImplementation(async () => {
      corrida = { id: 9, status: 'running', elapsed_seconds: 4, total_fetched: 12 };
      return { success: true, data: { run_id: 9, status: 'running' } };
    });
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar WC/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/woocommerce/runs/start?projectId=15'));
    expect(await screen.findByText(/Sincronizando WooCommerce/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sincronizando/ })).toBeDisabled();
  });

  it('otro error: el mensaje del servidor, tal cual', async () => {
    permisos.add('products.view').add('woocommerce.sync');
    api.post.mockRejectedValue(Object.assign(new Error('Ya hay una importación en marcha'), { status: 409, data: { code: 'RUNNING' } }));
    const { toast } = await import('@/shared/hooks/useToast');
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar WC/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'No se pudo iniciar', description: 'Ya hay una importación en marcha',
    })));
  });

  it('sin credenciales, lo dice y dónde ponerlas', async () => {
    permisos.add('products.view').add('woocommerce.sync');
    // Como lo lanza el cliente de la API (ApiError): el mensaje del servidor, el 400 y su code.
    api.post.mockRejectedValue(Object.assign(new Error('Credenciales WC no configuradas'), {
      status: 400, data: { success: false, error: 'Credenciales WC no configuradas', code: 'NO_CREDS' },
    }));
    const { toast } = await import('@/shared/hooks/useToast');
    await pintar();
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar WC/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'No se pudo iniciar', description: 'Configura primero las credenciales en la pestaña WooCommerce',
    })));
  });
});

describe('Catálogo de ISEIE · el dossier en cada producto (gemela de CRM#1389)', () => {
  it('la tarjeta dice la versión del dossier activo, o que no hay', async () => {
    permisos.add('products.view');
    await pintar();
    expect(screen.getByText('Dossier v2')).toBeInTheDocument();
    // El otro activo (Lectoescritura) no tiene.
    expect(screen.getAllByText('Sin dossier')).toHaveLength(ACTIVOS - 1);
  });

  it('en la vista de lista también', async () => {
    permisos.add('products.view');
    await pintar();
    fireEvent.click(screen.getByTitle('Vista de lista'));
    expect(screen.getByText(/MPI-01 · .* · Dossier v2/)).toBeInTheDocument();
    expect(screen.getByText(/CLE-05 · .* · Sin dossier/)).toBeInTheDocument();
  });
});

describe('Catálogo de ISEIE · la categoría en cada producto (gemela de CRM#1389)', () => {
  it('la tarjeta y la fila dicen su subcategoría', async () => {
    permisos.add('products.view');
    await pintar();
    expect(screen.getByText('Máster en Psicología Infantil').closest('a')).toHaveTextContent('Psicología infantil');
    fireEvent.click(screen.getByTitle('Vista de lista'));
    expect(screen.getByText(/MPI-01 · Psicología infantil · /)).toBeInTheDocument();
  });
});

describe('Catálogo de ISEIE · botones de vista accesibles, como MultiCRM (gemela de CRM#1389)', () => {
  it('cuadrícula y lista se anuncian por su nombre y dicen cuál está activa', async () => {
    permisos.add('products.view');
    await pintar();
    const cuadricula = screen.getByRole('button', { name: 'Vista de cuadrícula' });
    const lista = screen.getByRole('button', { name: 'Vista de lista' });
    expect(cuadricula).toHaveAttribute('aria-pressed', 'true');
    expect(lista).toHaveAttribute('aria-pressed', 'false');
    expect(lista).toHaveAttribute('type', 'button');
    fireEvent.click(lista);
    expect(lista).toHaveAttribute('aria-pressed', 'true');
    expect(cuadricula).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('Catálogo de ISEIE · cabecera y buscador como MultiCRM (gemela de CRM#1389)', () => {
  it('el subtítulo dice cuántos se ven de cuántos hay, y en qué categoría', async () => {
    permisos.add('products.view');
    await pintar();
    expect(screen.getByText(`Campus Uno · ${ACTIVOS} de ${PRODUCTOS.length}`)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Educación primaria'));
    expect(screen.getByText(`Campus Uno · 1 de ${PRODUCTOS.length} en «Educación primaria»`)).toBeInTheDocument();
  });

  it('el buscador también mira la descripción', async () => {
    permisos.add('products.view');
    productos = PRODUCTOS.map((p) => (p.id === 2 ? { ...p, descripcion: 'Método fonológico para Infantil' } : p));
    await pintar();
    const buscador = screen.getByPlaceholderText('Buscar por nombre, SKU o descripción…');
    fireEvent.change(buscador, { target: { value: 'fonológico' } });
    expect(screen.getByText('Curso de Lectoescritura')).toBeInTheDocument();
    expect(screen.queryByText('Máster en Psicología Infantil')).toBeNull();
  });
});
