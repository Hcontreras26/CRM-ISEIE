import { useEffect, useMemo, useState, lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus, MagnifyingGlass, Package, SquaresFour, List as ListIcon,
  Tag, BookOpen, FolderSimple, PencilSimple, Trash, Tree, Funnel, X, ArrowsClockwise, FileText,
} from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { rutaPermitida } from '@/shared/components/layout/Sidebar';
import { RUTA_FORMACIONES } from '../lib/rutasFormacion';
import { etiquetaCatalogo, pasaFiltroCatalogo, CATALOGO_GENERAL } from '@/shared/lib/catalogoPorPais';
import { nombreDelPais } from '@/shared/lib/paises';
import {
  getTree, startWcSync, getCurrentSyncStatus, type CategoryNode, type WcRunStatus,
} from '@/modules/product-categories/api/categories.api';
import ArbolDeCategorias from '@/modules/product-categories/components/ArbolDeCategorias';

const ProductFormDialog = lazy(() => import('../components/ProductFormDialog'));
const ConfirmDialog = lazy(() => import('@/shared/components/ui/ConfirmDialog'));

function formatMoney(n: any, currency = 'EUR') {
  const value = Number(n || 0);
  try {
    // Con centimos: el precio del catalogo es el que se pone en la venta.
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch { return `${value.toFixed(2)} ${currency}`; }
}

/** «IE», «FR»: el producto viene de otra web del catálogo, con ese país. */
function EtiquetaPais({ pais }: { pais?: string | null }) {
  const e = etiquetaCatalogo(pais);
  if (!e) return null;
  return (
    <span
      title={`De la web de ${nombreDelPais(e)}`}
      className="flex-shrink-0 text-[10px] font-bold text-sky-800 bg-sky-100 dark:bg-sky-950/40 dark:text-sky-300 px-1.5 py-0.5 rounded"
    >
      {e}
    </span>
  );
}

// La categoría elegida y todas las que cuelgan de ella.
function idsDeLaRama(node: CategoryNode): Set<number> {
  const ids = new Set<number>([node.id]);
  const bajar = (n: CategoryNode) => { for (const c of n.children) { ids.add(c.id); bajar(c); } };
  bajar(node);
  return ids;
}

type Estado = 'all' | 'active' | 'inactive';
const ESTADOS: Array<{ v: Estado; texto: string; aria: string }> = [
  { v: 'all', texto: 'Todos', aria: 'Todos los estados' },
  { v: 'active', texto: 'Activos', aria: 'Solo activos' },
  { v: 'inactive', texto: 'Inactivos', aria: 'Solo inactivos' },
];

export default function ProductsPage() {
  const { activeProject } = useAuth();
  const { can } = usePermission();
  const projectId = activeProject?.id;
  const puedeCrear = can('products.create');
  const puedeEditar = can('products.edit');
  const puedeDesactivar = can('products.delete');
  const puedeSincronizar = can('woocommerce.sync');
  // Sin «Ver WooCommerce» el servidor da 403 en cada vuelta: no se pregunta (CRM#631).
  const veWoo = can('woocommerce.view');

  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  // Filtro por web de catálogo (migración 355): '' todas, 'general' sin país, 'IE'…
  const [webFiltro, setWebFiltro] = useState('');
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  // El producto que se está editando; null, uno nuevo.
  const [editing, setEditing] = useState<any>(null);
  // El que se va a desactivar (pide confirmación antes).
  const [aDesactivar, setADesactivar] = useState<any>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Filtros del 360 (gemela de CRM#1389): árbol de categorías y estado.
  const [tree, setTree] = useState<CategoryNode[]>([]);
  const [selectedCat, setSelectedCat] = useState<CategoryNode | null>(null);
  const [catSearch, setCatSearch] = useState('');
  const [estado, setEstado] = useState<Estado>('active');
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(true);
  // La importación de WooCommerce (como en el 360): estado y si se está lanzando.
  const [sync, setSync] = useState<WcRunStatus | null>(null);
  const [lanzando, setLanzando] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoading(true);
    client.get('/products', { params: { projectId, limit: 200, includeInactive: true } })
      .then((r: any) => { if (!cancelled) setProducts(Array.isArray(r?.data) ? r.data : (r?.data?.data || [])); })
      .catch(() => { if (!cancelled) setProducts([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, reloadKey]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    getTree(projectId)
      .then((t) => { if (!cancelled) setTree(Array.isArray(t) ? t : []); })
      .catch(() => { if (!cancelled) setTree([]); });
    return () => { cancelled = true; };
  }, [projectId]);

  // Cada 30 s (cada 3 mientras corre). Al acabar, se recargan productos y árbol.
  useEffect(() => {
    if (!projectId || !veWoo) return;
    let cancelled = false;
    async function vuelta() {
      try {
        const s = await getCurrentSyncStatus(projectId!);
        if (cancelled) return;
        if (sync?.status === 'running' && s && s.status !== 'running') {
          setReloadKey((k) => k + 1);
          getTree(projectId!).then((t) => { if (!cancelled) setTree(Array.isArray(t) ? t : []); }).catch(() => {});
        }
        setSync(s);
      } catch { /* silencioso: es un aviso, no la pantalla */ }
    }
    vuelta();
    const intervalo = setInterval(vuelta, sync?.status === 'running' ? 3000 : 30000);
    return () => { cancelled = true; clearInterval(intervalo); };
  }, [projectId, sync?.status, veWoo]);

  async function sincronizar() {
    if (!projectId) return;
    setLanzando(true);
    try {
      await startWcSync(projectId);
      setSync(await getCurrentSyncStatus(projectId).catch(() => ({ status: 'running' } as WcRunStatus)));
      toast({ title: 'Sincronización iniciada', description: 'Se está descargando WooCommerce…' });
    } catch (err: any) {
      const msg = String(err?.message || '');
      // El servidor contesta 400 con code NO_CREDS («Credenciales WC no configuradas»).
      const sinCredenciales = err?.data?.code === 'NO_CREDS' || msg.includes('NO_CREDS');
      toast({
        title: 'No se pudo iniciar',
        description: sinCredenciales
          ? 'Configura primero las credenciales en la pestaña WooCommerce'
          : msg || 'Error desconocido',
        variant: 'destructive',
      });
    } finally {
      setLanzando(false);
    }
  }

  const idsRama = useMemo(() => (selectedCat ? idsDeLaRama(selectedCat) : null), [selectedCat]);
  const hayFiltros = !!selectedCat || !!search.trim() || !!webFiltro || estado !== 'active';
  function limpiarFiltros() {
    setSelectedCat(null); setCatSearch(''); setSearch(''); setWebFiltro(''); setEstado('active');
  }

  function abrirNuevo() { setEditing(null); setFormOpen(true); }
  function abrirEditar(p: any) { setEditing(p); setFormOpen(true); }

  // Crear o guardar los cambios. Si falla, se avisa y se relanza: el formulario
  // no se cierra y no se pierde lo escrito (como en el 360).
  async function handleSubmit(data: any) {
    if (!projectId) return;
    try {
      if (editing) {
        await client.patch(`/products/${editing.id}?projectId=${projectId}`, data);
        toast({ title: 'Producto actualizado', description: data.nombre });
      } else {
        await client.post('/products', { ...data, projectId });
        toast({ title: 'Producto creado', description: data.nombre });
      }
      setReloadKey((k) => k + 1);
    } catch (err: any) {
      toast({ title: 'Error', description: err?.message || 'No se pudo guardar', variant: 'destructive' });
      throw err;
    }
  }

  // «Borrar» un producto lo deja inactivo: no se elimina (DELETE = active false).
  async function handleDesactivar() {
    if (!aDesactivar || !projectId) return;
    try {
      await client.delete(`/products/${aDesactivar.id}?projectId=${projectId}`);
      toast({ title: 'Producto desactivado', description: aDesactivar.nombre });
      setADesactivar(null);
      setReloadKey((k) => k + 1);
    } catch (err: any) {
      toast({ title: 'Error', description: err?.message || 'No se pudo desactivar', variant: 'destructive' });
    }
  }

  // Los países de las otras webs del catálogo (ie./fr.) que tiene este campus.
  const paisesCatalogo = useMemo(
    () => Array.from(new Set(products.map((p) => etiquetaCatalogo(p.pais_catalogo)).filter(Boolean))).sort(),
    [products],
  );

  const filtered = useMemo(() => {
    let lista = products.filter((p) => pasaFiltroCatalogo(p.pais_catalogo, webFiltro));
    // La rama cuenta por la categoría y por la subcategoría: la sincronización de
    // WooCommerce guarda la primera en una y la segunda en otra.
    if (idsRama) {
      lista = lista.filter((p) => (p.categoria_id != null && idsRama.has(p.categoria_id))
        || (p.subcategoria_id != null && idsRama.has(p.subcategoria_id)));
    }
    if (estado === 'active') lista = lista.filter((p) => p.active !== false);
    else if (estado === 'inactive') lista = lista.filter((p) => p.active === false);
    if (!search.trim()) return lista;
    const q = search.trim().toLowerCase();
    return lista.filter((p) =>
      (p.nombre || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.descripcion || '').toLowerCase().includes(q)
    );
  }, [products, search, webFiltro, idsRama, estado]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Catálogo</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {/* Cuántos se ven de cuántos hay, como MultiCRM (gemela de CRM#1389). */}
            {activeProject?.nombre ? `${activeProject.nombre} · ` : ''}{filtered.length} de {products.length}{selectedCat ? ` en «${selectedCat.nombre}»` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {puedeSincronizar && (
            <button
              type="button"
              onClick={sincronizar}
              disabled={lanzando || sync?.status === 'running'}
              title="Sincronizar productos desde WooCommerce"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
            >
              <ArrowsClockwise size={14} className={sync?.status === 'running' ? 'animate-spin' : ''} />
              {sync?.status === 'running' ? 'Sincronizando…' : 'Sincronizar WC'}
            </button>
          )}
          {/* Gemela de CRM#1113: la formación entera (datos, módulos y tutoras) en una ficha.
              La entrada sale con su permiso (`rutaPermitida`, SIN_ENTRADA del Sidebar). */}
          {rutaPermitida(RUTA_FORMACIONES, can) && (
            <Link
              to={RUTA_FORMACIONES}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted transition-colors"
            >
              <BookOpen size={14} weight="bold" />
              Formaciones
            </Link>
          )}
          {/* Gemela de CRM#1389: crear es de admin y soporte (products.create); sin
              él, el servidor contesta 403 al guardar, así que ni se ofrece. */}
          {puedeCrear && (
          <button
            type="button"
            onClick={abrirNuevo}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm"
          >
            <Plus size={14} weight="bold" />
            Nuevo producto
          </button>
          )}
        </div>
      </header>

      {sync?.status === 'running' && (
        <div role="status" className="p-3 rounded-lg border bg-info/10 border-info/30 text-sm flex items-center gap-3">
          <ArrowsClockwise size={18} className="animate-spin text-info" />
          <span>
            Sincronizando WooCommerce · <strong>{sync.elapsed_seconds ?? 0}s</strong> transcurridos
            {sync.total_fetched ? ` · ${sync.total_fetched} productos descargados` : ''}
          </span>
        </div>
      )}
      {sync?.status === 'success' && sync.finished_at && Date.now() - new Date(sync.finished_at).getTime() < 60000 && (
        <div role="status" className="p-3 rounded-lg border bg-success/10 border-success/30 text-sm">
          Sincronización hecha · <strong>{sync.total_fetched ?? 0}</strong> productos
          ({sync.total_created ?? 0} nuevos, {sync.total_updated ?? 0} actualizados) en {sync.elapsed_seconds ?? 0}s
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, SKU o descripción…"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-border bg-card text-sm placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
          />
        </div>
        {paisesCatalogo.length > 0 && (
          <select
            aria-label="Web del catálogo"
            value={webFiltro}
            onChange={(e) => setWebFiltro(e.target.value)}
            className="h-10 px-3 rounded-lg border border-border bg-card text-sm self-start"
          >
            <option value="">Todas las webs</option>
            <option value={CATALOGO_GENERAL}>Web principal (sin país)</option>
            {paisesCatalogo.map((c) => <option key={c} value={c}>{c} · {nombreDelPais(c)}</option>)}
          </select>
        )}
        <button
          type="button"
          onClick={() => setFiltrosAbiertos((o) => !o)}
          aria-label={filtrosAbiertos ? 'Ocultar filtros' : 'Filtros'}
          className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-border bg-card text-sm hover:bg-muted transition-colors self-start"
        >
          <Funnel size={14} weight={filtrosAbiertos ? 'fill' : 'regular'} />
          <span className="hidden sm:inline">{filtrosAbiertos ? 'Ocultar filtros' : 'Filtros'}</span>
        </button>
        <div className="flex items-center gap-1 p-0.5 rounded-md border border-border bg-card self-start">
          <button
            type="button"
            onClick={() => setView('grid')}
            title="Vista de cuadrícula"
            aria-label="Vista de cuadrícula"
            aria-pressed={view === 'grid'}
            className={`p-1.5 rounded transition-colors ${view === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <SquaresFour size={14} weight={view === 'grid' ? 'fill' : 'regular'} />
          </button>
          <button
            type="button"
            onClick={() => setView('list')}
            title="Vista de lista"
            aria-label="Vista de lista"
            aria-pressed={view === 'list'}
            className={`p-1.5 rounded transition-colors ${view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <ListIcon size={14} />
          </button>
        </div>
      </div>

      <div className={`grid gap-4 ${filtrosAbiertos ? 'grid-cols-1 lg:grid-cols-[240px_1fr]' : 'grid-cols-1'}`}>
      {filtrosAbiertos && (
        <aside className="rounded-2xl border border-border bg-card h-fit lg:sticky lg:top-4" aria-label="Filtros del catálogo">
          <div className="flex items-center gap-2 p-3 border-b border-border">
            <Tree size={14} className="text-primary" />
            <span className="font-medium text-sm flex-1">Categorías</span>
            {hayFiltros && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                title="Limpiar todos los filtros"
              >
                <X size={11} /> Limpiar
              </button>
            )}
          </div>
          <div className="p-2 border-b border-border">
            <div className="flex items-center gap-2">
              <MagnifyingGlass size={12} className="text-muted-foreground" />
              <input
                type="text"
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
                placeholder="Buscar categoría…"
                aria-label="Buscar categoría"
                className="flex-1 text-xs px-1 py-0.5 bg-transparent border-b border-border focus:outline-none focus:border-primary"
              />
            </div>
          </div>
          <div className="p-1 max-h-[420px] overflow-y-auto">
            <div
              onClick={() => setSelectedCat(null)}
              className={`flex items-center gap-1 py-1.5 px-3 rounded text-[13px] cursor-pointer ${!selectedCat ? 'bg-primary/15 text-primary font-medium' : 'hover:bg-muted/50'}`}
            >
              <span className="flex-1">Todas</span>
              <span className="text-[10px] text-muted-foreground font-mono">{products.length}</span>
            </div>
            <ArbolDeCategorias nodos={tree} selectedId={selectedCat?.id ?? null} onSelect={setSelectedCat} search={catSearch} />
            {tree.length === 0 && (
              <div className="text-xs text-muted-foreground p-4 text-center">Sin categorías en este campus.</div>
            )}
          </div>
          <div className="p-3 border-t border-border space-y-2">
            <div className="text-[11px] text-muted-foreground uppercase tracking-wide">Estado</div>
            <div className="flex gap-1">
              {ESTADOS.map((e) => (
                <button
                  key={e.v}
                  type="button"
                  onClick={() => setEstado(e.v)}
                  aria-label={e.aria}
                  aria-pressed={estado === e.v}
                  className={`flex-1 text-xs py-1 rounded ${estado === e.v ? 'bg-primary/15 text-primary font-medium' : 'hover:bg-muted text-muted-foreground'}`}
                >
                  {e.texto}
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}
      <div className="min-w-0">
      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center">
          <div className="w-14 h-14 rounded-xl bg-muted flex items-center justify-center mx-auto mb-4">
            <Package size={26} weight="duotone" className="text-muted-foreground" />
          </div>
          <h3 className="font-semibold mb-1.5">
            {products.length === 0 ? 'Sin productos todavía' : 'Sin resultados con esos filtros'}
          </h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto mb-4">
            {products.length === 0
              ? 'Crea tu primer producto/curso para asignar a prospectos y generar conversiones.'
              : 'Prueba con otro término, otra categoría u otro estado.'}
          </p>
          {products.length > 0 && hayFiltros && (
            <button type="button" onClick={limpiarFiltros} className="text-primary text-sm hover:underline">
              Limpiar filtros
            </button>
          )}
          {products.length === 0 && puedeCrear && (
            <button
              type="button"
              onClick={abrirNuevo}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              <Plus size={14} weight="bold" />
              Crear primer producto
            </button>
          )}
        </div>
      ) : view === 'grid' ? (
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${filtrosAbiertos ? 'xl:grid-cols-3' : 'lg:grid-cols-3 xl:grid-cols-4'}`}>
          {filtered.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl border border-border bg-card p-4 hover:border-primary/40 transition-colors flex flex-col gap-2"
            >
              {/* Gemela de CRM#1389: la tarjeta ya no es entera un enlace, para que
                  los botones de abajo no lleven a la ficha. */}
              <Link to={`/products/${p.id}`} className="flex flex-col gap-2 flex-1">
              <div className="aspect-video rounded-md bg-muted overflow-hidden flex items-center justify-center">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.nombre} className="w-full h-full object-cover" />
                ) : (
                  <Package size={32} weight="duotone" className="text-muted-foreground/50" />
                )}
              </div>
              <div className="flex items-start justify-between gap-2 mt-1">
                <div className="font-semibold text-sm leading-tight truncate flex-1">{p.nombre}</div>
                <EtiquetaPais pais={p.pais_catalogo} />
                {p.active === false && (
                  <span className="text-[10px] uppercase font-semibold text-muted-foreground bg-muted px-1.5 py-0.5 rounded">inactivo</span>
                )}
              </div>
              {p.sku && (
                <div className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                  <Tag size={11} weight="duotone" />
                  {p.sku}
                </div>
              )}
              {(p.subcategoria_nombre || p.categoria_nombre) && (
                <div className="text-[11px] text-muted-foreground inline-flex items-center gap-1 truncate">
                  <FolderSimple size={11} weight="duotone" />
                  {p.subcategoria_nombre || p.categoria_nombre}
                </div>
              )}
              {/* Como en MultiCRM: la versión del dossier activo, o que no hay. */}
              <div
                className={`text-[11px] inline-flex items-center gap-1 ${p.has_dossier ? 'text-primary font-medium' : 'text-muted-foreground'}`}
              >
                <FileText size={11} weight="duotone" />
                {p.has_dossier ? `Dossier v${p.dossier_version}` : 'Sin dossier'}
              </div>
              <div className="flex items-center justify-between text-xs mt-auto pt-2 border-t border-border">
                {/* Sin el icono del euro: el precio ya lleva su moneda, y no siempre es euro. */}
                <span className="font-semibold text-foreground tabular-nums text-sm">{formatMoney(p.precio, p.moneda || 'EUR')}</span>
                {p.modalidad && (
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{p.modalidad}</span>
                )}
              </div>
              </Link>
              {(puedeEditar || (puedeDesactivar && p.active !== false)) && (
                <div className="flex gap-2 pt-2 border-t border-border">
                  {puedeEditar && (
                  <button
                    type="button"
                    onClick={() => abrirEditar(p)}
                    aria-label={`Editar ${p.nombre}`}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-md border border-border bg-card text-xs font-medium hover:bg-muted transition-colors"
                  >
                    <PencilSimple size={13} /> Editar
                  </button>
                  )}
                  {puedeDesactivar && p.active !== false && (
                  <button
                    type="button"
                    onClick={() => setADesactivar(p)}
                    aria-label={`Desactivar ${p.nombre}`}
                    title="Desactivar"
                    className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-border text-destructive hover:bg-destructive-soft transition-colors"
                  >
                    <Trash size={13} />
                  </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border">
          {filtered.map((p) => (
            <div key={p.id} className="flex items-center gap-2 pr-3 hover:bg-muted/40 transition-colors">
            <Link
              to={`/products/${p.id}`}
              className="flex flex-1 min-w-0 items-center gap-3 px-4 py-3"
            >
              <div className="w-10 h-10 rounded-md bg-muted overflow-hidden flex items-center justify-center flex-shrink-0">
                {p.image_url
                  ? <img src={p.image_url} alt={p.nombre} className="w-full h-full object-cover" />
                  : <Package size={18} weight="duotone" className="text-muted-foreground/60" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm truncate flex items-center gap-1.5">
                  <span className="truncate">{p.nombre}</span>
                  <EtiquetaPais pais={p.pais_catalogo} />
                </div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {p.sku ? `${p.sku} · ` : ''}{(p.subcategoria_nombre || p.categoria_nombre) ? `${p.subcategoria_nombre || p.categoria_nombre} · ` : ''}{p.modalidad || 'sin modalidad'}
                  {' · '}{p.has_dossier ? `Dossier v${p.dossier_version}` : 'Sin dossier'}
                </div>
              </div>
              <div className="text-sm font-semibold tabular-nums">{formatMoney(p.precio, p.moneda || 'EUR')}</div>
            </Link>
              {puedeEditar && (
                <button
                  type="button"
                  onClick={() => abrirEditar(p)}
                  aria-label={`Editar ${p.nombre}`}
                  title="Editar"
                  className="p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <PencilSimple size={15} />
                </button>
              )}
              {puedeDesactivar && p.active !== false && (
                <button
                  type="button"
                  onClick={() => setADesactivar(p)}
                  aria-label={`Desactivar ${p.nombre}`}
                  title="Desactivar"
                  className="p-2 rounded-md text-destructive hover:bg-destructive-soft transition-colors"
                >
                  <Trash size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      </div>
      </div>

      <Suspense fallback={null}>
        <ProductFormDialog open={formOpen} onClose={() => setFormOpen(false)} product={editing} onSubmit={handleSubmit} />
      </Suspense>
      {/* Su propio Suspense: mientras carga, no esconde el formulario de arriba. */}
      {aDesactivar && (
      <Suspense fallback={null}>
        <ConfirmDialog
          open={!!aDesactivar}
          title="Desactivar producto"
          message={<>Vas a desactivar <strong>«{aDesactivar?.nombre}»</strong>. El producto dejará de estar visible pero no se eliminará.</>}
          confirmLabel="Desactivar"
          tone="destructive"
          onConfirm={handleDesactivar}
          onCancel={() => setADesactivar(null)}
        />
      </Suspense>
      )}
    </div>
  );
}
