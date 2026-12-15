import React, { useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';

export default function DeleteModal({ isOpen, product, onClose, onConfirm }) {
  const [deleting, setDeleting] = useState(false);

  if (!isOpen || !product) return null;

  async function handleConfirm() {
    setDeleting(true);
    try {
      await onConfirm(product);
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[1px] p-4">
      <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-lg space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-red-50 p-2 text-red-600">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-neutral-900">Delete Product SKU</h3>
              <p className="text-xs text-neutral-500">This action permanently removes the record.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-neutral-400 hover:text-neutral-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-[#FAFAFA] p-3.5 text-xs space-y-1">
          <div className="font-mono font-semibold text-neutral-900">{product.sku}</div>
          <div className="text-sm font-medium text-neutral-800">{product.name}</div>
          <div className="text-neutral-500">
            {product.category} · ${Number(product.price).toFixed(2)} · {product.stock} units in stock
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="rounded-lg border border-neutral-200 px-3.5 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Delete Product
          </button>
        </div>
      </div>
    </div>
  );
}
