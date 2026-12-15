import React, { useState } from 'react';
import {
  Sparkles,
  ArrowRight,
  ShieldAlert,
  Check,
  X,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import { useToast } from '../context/ToastContext';

const SAMPLE_PROMPTS = [
  'Add 40 units to Air Force 1',
  'Generate a dashboard showing revenue by category and top 5 low-stock products',
  'Export low stock items to CSV',
  'Delete SKU NK-019',
  'Upload inventory',
];

export default function CommandBar({
  onMutationSuccess,
  onTriggerExport,
  onOpenUploadModal,
  onRenderDashboard,
}) {
  const { addToast } = useToast();
  const [prompt, setPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [rbacError, setRbacError] = useState(null);
  const [infoMessage, setInfoMessage] = useState(null);

  async function handleSubmit(e, overridePrompt) {
    if (e) e.preventDefault();
    const activePrompt = (overridePrompt ?? prompt).trim();
    if (!activePrompt) return;

    setSubmitting(true);
    setPendingConfirmation(null);
    setRbacError(null);
    setInfoMessage(null);

    try {
      const res = await apiFetch('/api/ai/command', {
        method: 'POST',
        body: JSON.stringify({ prompt: activePrompt }),
      });

      if (res.status === 'CONFIRMATION_REQUIRED') {
        setPendingConfirmation(res);
      } else if (res.status === 'EXECUTED') {
        if (res.action === 'EXPORT_FILE') {
          await onTriggerExport(res.payload);
          addToast(res.message, 'success');
        } else if (res.action === 'OPEN_UPLOAD_MODAL') {
          onOpenUploadModal();
          addToast(res.message, 'info');
        } else if (res.action === 'RENDER_DASHBOARD') {
          onRenderDashboard(res.dashboard);
          addToast(res.message, 'success');
        }
      } else {
        setInfoMessage(res.message || 'Command processed.');
      }
    } catch (err) {
      if (err.status === 403) {
        setRbacError(err.data?.message || err.message);
        addToast(`RBAC Blocked: ${err.data?.message || err.message}`, 'error');
      } else {
        addToast(err.message, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirm() {
    if (!pendingConfirmation) return;
    setConfirming(true);
    try {
      const res = await apiFetch('/api/ai/confirm', {
        method: 'POST',
        body: JSON.stringify({ confirmationId: pendingConfirmation.confirmationId }),
      });
      addToast(res.message || 'Action executed', 'success');
      setPendingConfirmation(null);
      setPrompt('');
      if (onMutationSuccess) onMutationSuccess();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setConfirming(false);
    }
  }

  async function handleCancel() {
    if (!pendingConfirmation) return;
    try {
      await apiFetch('/api/ai/cancel', {
        method: 'POST',
        body: JSON.stringify({ confirmationId: pendingConfirmation.confirmationId }),
      });
    } catch {
      // Ignore cancel cleanup errors
    }
    setPendingConfirmation(null);
    addToast('Action cancelled — no database changes were made.', 'info');
  }

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3.5 py-2 shadow-xs focus-within:border-neutral-900 transition-colors"
      >
        <Sparkles className="h-4 w-4 text-neutral-500 shrink-0" />
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='Ask AI Operations: e.g. "Add 40 units to Air Force 1" or "Generate a dashboard showing revenue by category"'
          className="flex-1 bg-transparent text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={submitting || !prompt.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40 transition-colors"
        >
          {submitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Running</span>
            </>
          ) : (
            <>
              <span>Run</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </form>

      {/* Quick prompt chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 mr-1">
          Try:
        </span>
        {SAMPLE_PROMPTS.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => {
              setPrompt(sample);
              handleSubmit(null, sample);
            }}
            className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-xs text-neutral-600 hover:border-neutral-400 hover:text-neutral-900 transition-colors"
          >
            {sample}
          </button>
        ))}
      </div>

      {/* Option B: Human-in-the-Loop Confirmation Card */}
      {pendingConfirmation && (
        <div
          className={`rounded-xl border p-4 bg-white shadow-xs ${
            pendingConfirmation.preview?.destructive
              ? 'border-red-200 bg-red-50/40'
              : 'border-amber-200 bg-amber-50/40'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className={`h-4 w-4 ${
                    pendingConfirmation.preview?.destructive ? 'text-red-600' : 'text-amber-600'
                  }`}
                />
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-700">
                  Confirmation Required · {pendingConfirmation.action}
                </span>
              </div>
              <p className="text-sm font-medium text-neutral-900">
                {pendingConfirmation.summary}
              </p>
              {pendingConfirmation.preview && (
                <div className="flex flex-wrap gap-3 pt-1 text-xs text-neutral-600 font-mono">
                  {pendingConfirmation.preview.sku && (
                    <span>SKU: {pendingConfirmation.preview.sku}</span>
                  )}
                  {pendingConfirmation.preview.currentStock !== undefined && (
                    <span>Current Stock: {pendingConfirmation.preview.currentStock}</span>
                  )}
                  {pendingConfirmation.preview.proposedStock !== undefined && (
                    <span className="font-semibold text-neutral-900">
                      Proposed Stock: {pendingConfirmation.preview.proposedStock}
                    </span>
                  )}
                  {pendingConfirmation.preview.price !== undefined && (
                    <span>Price: ${Number(pendingConfirmation.preview.price).toFixed(2)}</span>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCancel}
                disabled={confirming}
                className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={confirming}
                className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white ${
                  pendingConfirmation.preview?.destructive
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-neutral-900 hover:bg-neutral-800'
                }`}
              >
                {confirming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Confirm & Execute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RBAC Forbidden Banner */}
      {rbacError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 text-red-600 shrink-0" />
            <span>
              <strong className="font-semibold">403 RBAC Blocked:</strong> {rbacError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRbacError(null)}
            className="text-red-500 hover:text-red-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {infoMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-xs text-neutral-700">
          <span>{infoMessage}</span>
          <button
            type="button"
            onClick={() => setInfoMessage(null)}
            className="text-neutral-400 hover:text-neutral-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
