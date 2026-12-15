import React, { useState } from 'react';
import { UploadCloud, X, CheckCircle2, AlertCircle, Loader2, FileSpreadsheet } from 'lucide-react';
import { parseInventorySpreadsheet } from '../utils/excel';
import { apiFetch } from '../utils/api';
import { useToast } from '../context/ToastContext';

export default function BulkUploadModal({ isOpen, onClose, onUploaded }) {
  const { addToast } = useToast();
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState(null);

  if (!isOpen) return null;

  async function handleFile(file) {
    if (!file) return;
    setResult(null);
    setFileName(file.name);
    try {
      const parsed = await parseInventorySpreadsheet(file);
      setRows(parsed);
    } catch (err) {
      addToast(err.message || 'Failed to parse spreadsheet', 'error');
    }
  }

  async function handleUpload() {
    const validRows = rows.filter((r) => r.valid);
    if (validRows.length === 0) {
      addToast('No valid rows to import.', 'error');
      return;
    }
    setUploading(true);
    try {
      const summary = await apiFetch('/api/products/bulk', {
        method: 'POST',
        body: JSON.stringify({ rows: validRows }),
      });
      setResult(summary);
      addToast(
        `Bulk Upsert complete: ${summary.created} created, ${summary.updated} updated.`,
        'success'
      );
      if (onUploaded) onUploaded();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  function resetAndClose() {
    setRows([]);
    setFileName('');
    setResult(null);
    onClose();
  }

  const validCount = rows.filter((r) => r.valid).length;
  const invalidCount = rows.length - validCount;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[1px] p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-neutral-200 bg-white p-6 shadow-lg space-y-5 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
          <div>
            <h3 className="text-base font-semibold text-neutral-900">
              Bulk CSV / Excel Smart Upsert
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Matches by <code className="font-mono">sku</code> — updates existing SKUs and inserts new ones in a single transaction.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg p-1 text-neutral-400 hover:text-neutral-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Dropzone */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 cursor-pointer transition-colors ${
            dragging
              ? 'border-neutral-900 bg-neutral-50'
              : 'border-neutral-200 hover:border-neutral-400 bg-[#FAFAFA]'
          }`}
        >
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <UploadCloud className="h-7 w-7 text-neutral-400 mb-2" />
          <span className="text-sm font-medium text-neutral-800">
            {fileName || 'Drop nike_inventory.csv or .xlsx here, or click to browse'}
          </span>
          <span className="text-xs text-neutral-500 mt-1">
            Expected columns: sku, name, category, price, stock, lowStockThreshold, status
          </span>
        </label>

        {/* Validation Preview */}
        {rows.length > 0 && (
          <div className="flex-1 overflow-hidden flex flex-col space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-medium text-neutral-700">
                <FileSpreadsheet className="h-4 w-4 text-neutral-500" />
                <span>Parsed {rows.length} rows</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-emerald-700 font-medium">{validCount} valid</span>
                {invalidCount > 0 && (
                  <span className="text-red-600 font-medium">{invalidCount} invalid (skipped)</span>
                )}
              </div>
            </div>

            <div className="overflow-auto rounded-xl border border-neutral-200 max-h-60">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50 text-neutral-500 border-b border-neutral-200 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-medium">SKU</th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Category</th>
                    <th className="px-3 py-2 font-medium">Price</th>
                    <th className="px-3 py-2 font-medium">Stock</th>
                    <th className="px-3 py-2 font-medium">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {rows.map((r) => (
                    <tr key={r.rowNumber} className={r.valid ? '' : 'bg-red-50/50'}>
                      <td className="px-3 py-2 font-mono">{r.sku || '—'}</td>
                      <td className="px-3 py-2">{r.name || '—'}</td>
                      <td className="px-3 py-2">{r.category || '—'}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {Number.isFinite(r.price) ? `$${r.price.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {Number.isInteger(r.stock) ? r.stock : '—'}
                      </td>
                      <td className="px-3 py-2">
                        {r.valid ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-600">
                            <AlertCircle className="h-3.5 w-3.5" /> {r.issues.join(', ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            Import finished: <strong>{result.created} created</strong>,{' '}
            <strong>{result.updated} updated</strong>, {result.errors?.length || 0} errors.
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-neutral-100 pt-3">
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg border border-neutral-200 px-3.5 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Close
          </button>
          <button
            type="button"
            disabled={uploading || validCount === 0}
            onClick={handleUpload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
          >
            {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Commit {validCount} Valid Rows
          </button>
        </div>
      </div>
    </div>
  );
}
