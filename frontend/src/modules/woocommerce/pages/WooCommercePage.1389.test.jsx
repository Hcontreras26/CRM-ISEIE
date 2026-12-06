// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

/*
  Gemela de CRM#1389 · WooCommerce como en MultiCRM: la guía paso a paso de
  las credenciales (#1279 allí) y los textos con sus tildes.
*/

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 15, nombre: 'Campus' } }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a), put: vi.fn(), post: vi.fn() } }));
vi.mock('../components/WebsDelCatalogo', () => ({ default: () => null }));

const { default: WooCommercePage } = await import('./WooCommercePage');

const CREDS = { store_url: 'https://tienda.test', consumer_key: 'ck_x', auto_sync_enabled: false, default_currency: 'EUR', source_strategy: 'wc_only' };

function conCredenciales(creds) {
  get.mockImplementation(async (url) => (String(url).startsWith('/woocommerce/credentials')
    ? { success: true, data: creds }
    : { success: true, data: [] }));
}

beforeEach(() => { get.mockReset(); });
afterEach(cleanup);

describe('WooCommerce · guía de las credenciales (gemela de CRM#1389)', () => {
  it('sin credenciales, la guía sale abierta, con un ejemplo que no es de ninguna web real', async () => {
    conCredenciales(null);
    render(<WooCommercePage />);
    expect(await screen.findByRole('button', { name: /Ocultar los pasos/ })).toHaveAttribute('aria-expanded', 'true');
    const guia = document.querySelector('[data-paso-a-paso="woocommerce"]');
    expect(guia).toHaveTextContent('https://tu-tienda.com');
    expect(guia.textContent).not.toMatch(/psikoaprende/i);
    expect(guia).toHaveTextContent('WooCommerce › Ajustes › Avanzado › API REST › Añadir clave');
    // La estrategia que solo tiene ISEIE también se nombra.
    expect(guia).toHaveTextContent('«Páginas WordPress»');
  });

  it('con credenciales, la guía sale cerrada y se abre al pulsar', async () => {
    conCredenciales(CREDS);
    render(<WooCommercePage />);
    const boton = await screen.findByRole('button', { name: /Cómo se rellena, paso a paso/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Qué es')).toBeNull();
    fireEvent.click(boton);
    expect(screen.getByText('Qué es')).toBeInTheDocument();
    expect(screen.getByText('Cómo saber que funciona')).toBeInTheDocument();
  });

  it('enseña la última importación, en castellano (el mismo recuadro que MultiCRM)', async () => {
    const run = { id: 7, status: 'success', started_at: '2026-12-05T11:30:09Z', finished_at: '2026-12-05T11:30:10Z', elapsed_seconds: 1, total_fetched: 4, total_created: 1, total_updated: 3, total_skipped: 0 };
    get.mockImplementation(async (url) => (String(url).startsWith('/woocommerce/credentials') ? { success: true, data: CREDS }
      : String(url).startsWith('/woocommerce/runs/current') ? { success: true, data: run } : { success: true, data: [] }));
    render(<WooCommercePage />);
    const recuadro = await screen.findByRole('status', { name: 'Última importación' });
    expect(recuadro.textContent).toMatch(/Correcta/);
    expect(recuadro.textContent).toMatch(/Traídos: 4/);
    expect(recuadro.textContent).not.toMatch(/success/i);
  });

  it('mientras corre pregunta cada 2 s; al terminar recarga el historial y deja de preguntar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let corriendo = true;
      const run = () => ({ id: 8, status: corriendo ? 'running' : 'success', started_at: '2026-12-05T11:30:09Z', finished_at: corriendo ? null : '2026-12-05T11:30:20Z', elapsed_seconds: 3, total_fetched: 2 });
      get.mockImplementation(async (url) => (String(url).startsWith('/woocommerce/credentials') ? { success: true, data: CREDS }
        : String(url).startsWith('/woocommerce/runs/current') ? { success: true, data: run() } : { success: true, data: [] }));
      render(<WooCommercePage />);
      expect((await screen.findByRole('status', { name: 'Última importación' })).textContent).toMatch(/En curso/);
      const historial = () => get.mock.calls.filter(([u]) => /\/woocommerce\/runs\?/.test(u)).length;
      const antes = historial();
      corriendo = false;
      await vi.advanceTimersByTimeAsync(2100);
      expect((await screen.findByRole('status', { name: 'Última importación' })).textContent).toMatch(/Correcta/);
      expect(historial()).toBeGreaterThan(antes);
      const preguntas = get.mock.calls.filter(([u]) => String(u).includes('/runs/current')).length;
      await vi.advanceTimersByTimeAsync(12000);
      expect(get.mock.calls.filter(([u]) => String(u).includes('/runs/current')).length).toBe(preguntas);
    } finally { vi.useRealTimers(); }
  });

  it('el historial, en castellano y con las palabras del recuadro', async () => {
    const runs = [
      { id: 2, status: 'success', started_at: '2026-12-05T11:30:09Z', total_fetched: 4, total_created: 1, total_updated: 3, total_skipped: 0 },
      { id: 1, status: 'error', started_at: '2026-12-04T10:00:00Z', total_fetched: 0, total_created: 0, total_updated: 0, total_skipped: 0, error_message: 'WC fetch 401' },
    ];
    get.mockImplementation(async (url) => (String(url).startsWith('/woocommerce/credentials') ? { success: true, data: CREDS }
      : /\/woocommerce\/runs\?/.test(url) ? { success: true, data: runs } : { success: true, data: [] }));
    render(<WooCommercePage />);
    expect(await screen.findByText('Historial de importaciones')).toBeInTheDocument();
    const tabla = document.querySelector('table');
    const titulos = [...tabla.querySelectorAll('th')].map((th) => th.textContent);
    expect(titulos).toEqual(['Inicio', 'Estado', 'Traídos', 'Creados', 'Actualizados', 'Saltados', 'Error']);
    expect(tabla.textContent).toMatch(/Correcta/);
    expect(tabla.textContent).toMatch(/Con error/);
    expect(document.body.textContent).not.toMatch(/Fetched|Created|Updated|Skipped|imports/);
    // Los colores del tema, no los escritos a mano (en oscuro no se leían).
    expect(tabla.innerHTML).not.toMatch(/emerald-|red-\d|amber-\d|blue-\d/);
  });

  it('sin colores escritos a mano: los del tema, como MultiCRM (en oscuro se leen)', async () => {
    const { default: fuente } = await import('./WooCommercePage.tsx?raw');
    expect(fuente.match(/(bg|text|border)-(emerald|red|blue|amber|green)-\d/g) || []).toEqual([]);
  });

  it('los textos llevan sus tildes', async () => {
    conCredenciales(CREDS);
    const { container } = render(<WooCommercePage />);
    await screen.findByRole('button', { name: /Cómo se rellena, paso a paso/ });
    expect(screen.getByText(/Sin auto-sync: deberás pulsar/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('(sin cambios — dejar vacío para mantener)')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b(deberas|vacio|automatica)\b/);
  });
});
