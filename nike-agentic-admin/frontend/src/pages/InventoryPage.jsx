import React, { useState } from 'react';
import {
  Plus,
  Upload,
  Download,
  Search,
  Pencil,
  Trash2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { can, PERMISSIONS } from '../utils/rbac';
import { exportDataset } from '../utils/excel';
import { apiFetch } from '../utils/api';
import { useToast } from '../context/ToastContext';
import ProductModal from '../components/ProductModal';
import DeleteModal from '../components/DeleteModal';

export default function InventoryPage({ products, userRole, onRefresh, onOpenUploadModal }) {
  const { addToast } = useToast();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [deletingProduct, setDeletingProduct] = useState(null);

  const canCreate = can(userRole, PERMISSIONS.CREATE_PRODUCT);
  const canUpdate = can(userRole, PERMISSIONS.UPDATE_PRODUCT);
  const canDelete = can(userRole, PERMISSIONS.DELETE_PRODUCT);
  const canBulkUpload = can(userRole, PERMISSIONS.BULK_UPLOAD);
  const canExport = can(userRole, PERMISSIONS.EXPORT_DATA);

  const filtered = products.filter((p) => {
    if (category !== 'ALL' && p.category !== category) return false;
    if (status !== 'ALL' && p.status !== status) return false;
    if (lowStockOnly && p.stock > p.lowStockThreshold) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      if (!p.sku.toLowerCase().includes(q) && !p.name.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const lowStockCount = products.filter((p) => p.stock <= p.lowStockThreshold).length;
  const totalUnits = products.reduce((acc, p) => acc + p.stock, 0);

  async function handleSaveProduct(payload) {
    try {
      if (editingProduct) {
        await apiFetch(`/api/products/${editingProduct.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        addToast(`Updated ${editingProduct.sku}`, 'success');
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast(`Created ${payload.sku}`, 'success');
      }
      onRefresh();
    } catch (err) {
      addToast(err.message, 'error');
      throw err;
    }
  }

  async function handleDeleteProduct(product) {
    try {
      await apiFetch(`/api/products/${product.id}`, { method: 'DELETE' });
      addToast(`Deleted ${product.sku}`, 'success');
      onRefresh();
    } catch (err) {
      addToast(err.message, 'error');
      throw err;
    }
  }

  function handleExport(format) {
    const rows = filtered.map((p) => ({
      sku: p.sku,
      name: p.name,
      category: p.category,
      price: p.price,
      stock: p.stock,
      lowStockThreshold: p.lowStockThreshold,
      status: p.status,
    }));
    exportDataset(rows, `nike_inventory_${new Date().toISOString().slice(0, 10)}`, format);
    addToast(`Exported ${rows.length} inventory rows as .${format}`, 'success');
  }

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <div className="text-xs text-neutral-500">Total Catalog SKUs</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">
            {products.length}
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <div className="text-xs text-neutral-500">Units on Hand</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">
            {totalUnits.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <div className="text-xs text-neutral-500">Low-Stock Alerts</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-orange-600">
            {lowStockCount}
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <div className="text-xs text-neutral-500">Active Role Scope</div>
          <div className="mt-1 text-sm font-mono font-semibold text-neutral-900">{userRole}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            {canDelete ? 'Full Write + Delete' : canUpdate ? 'Create & Update' : 'Read + Export Only'}
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU or name..."
              className="rounded-lg border border-neutral-200 pl-8 pr-3 py-1.5 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none w-52"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs text-neutral-700"
          >
            <option value="ALL">All Categories</option>
            <option value="Footwear">Footwear</option>
            <option value="Apparel">Apparel</option>
            <option value="Accessories">Accessories</option>
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs text-neutral-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="DRAFT">DRAFT</option>
            <option value="OUT_OF_STOCK">OUT_OF_STOCK</option>
          </select>

          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              lowStockOnly
                ? 'border-orange-300 bg-orange-50 text-orange-800'
                : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Low Stock Only ({lowStockCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <>
              <button
                type="button"
                onClick={() => handleExport('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => handleExport('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export XLSX
              </button>
            </>
          )}

          <button
            type="button"
            disabled={!canBulkUpload}
            onClick={onOpenUploadModal}
            title={canBulkUpload ? 'Import CSV or Excel' : 'Disabled for Analyst role'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {canBulkUpload ? <Upload className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            Upload CSV/XLSX
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Product
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-neutral-200 bg-[#FAFAFA] text-xs font-medium text-neutral-500">
              <tr>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Product Name</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3 text-right">Stock</th>
                <th className="px-4 py-3">Status</th>
                {(canUpdate || canDelete) && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filtered.map((p) => {
                const isLow = p.stock <= p.lowStockThreshold;
                return (
                  <tr key={p.id} className="hover:bg-neutral-50/70 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-neutral-900">
                      {p.sku}
                    </td>
                    <td className="px-4 py-3 text-neutral-900 font-medium">{p.name}</td>
                    <td className="px-4 py-3 text-xs text-neutral-600">{p.category}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-neutral-800">
                      ${Number(p.price).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className="font-semibold text-neutral-900">{p.stock}</span>
                      {isLow && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-800">
                          Low ≤ {p.lowStockThreshold}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          p.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700'
                            : p.status === 'OUT_OF_STOCK'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-neutral-100 text-neutral-600'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    {(canUpdate || canDelete) && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canUpdate && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p);
                                setModalOpen(true);
                              }}
                              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                              title="Edit product"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeletingProduct(p)}
                              className="rounded-lg p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                              title="Delete product"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={canUpdate || canDelete ? 7 : 6}
                    className="px-4 py-10 text-center text-xs text-neutral-400"
                  >
                    No products match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ProductModal
        isOpen={modalOpen}
        product={editingProduct}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveProduct}
      />

      <DeleteModal
        isOpen={Boolean(deletingProduct)}
        product={deletingProduct}
        onClose={() => setDeletingProduct(null)}
        onConfirm={handleDeleteProduct}
      />
    </div>
  );
}
