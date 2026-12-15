import React, { useCallback, useEffect, useState } from 'react';
import { Package, BarChart3, Bot, LogOut, Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { apiFetch } from './utils/api';
import { exportDataset } from './utils/excel';
import LoginPage from './pages/LoginPage';
import InventoryPage from './pages/InventoryPage';
import SalesPage from './pages/SalesPage';
import AgentSandboxPage from './pages/AgentSandboxPage';
import CommandBar from './components/CommandBar';
import DynamicDashboard from './components/DynamicDashboard';
import BulkUploadModal from './components/BulkUploadModal';

function AdminShell() {
  const { user, loading, logout } = useAuth();
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState('inventory');
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [aiDashboard, setAiDashboard] = useState(null);

  const fetchOperationsData = useCallback(async () => {
    if (!user) return;
    try {
      const [prodRes, salesRes, analyticsRes] = await Promise.all([
        apiFetch('/api/products'),
        apiFetch('/api/sales'),
        apiFetch('/api/sales/analytics'),
      ]);
      setProducts(prodRes.products || []);
      setSales(salesRes.sales || []);
      setAnalytics(analyticsRes.analytics || null);
    } catch (err) {
      addToast(err.message || 'Failed to load workspace data', 'error');
    }
  }, [user, addToast]);

  useEffect(() => {
    fetchOperationsData();
  }, [fetchOperationsData]);

  async function handleAiExport(payload) {
    const dataset = payload?.dataset === 'sales' ? 'sales' : 'inventory';
    const filter = payload?.filter === 'low_stock' ? 'low_stock' : 'all';
    const format = payload?.format === 'xlsx' ? 'xlsx' : 'csv';

    if (dataset === 'sales') {
      const rows = sales.map((s) => ({
        orderCode: s.orderCode,
        sku: s.product?.sku,
        productName: s.product?.name,
        category: s.product?.category,
        quantity: s.quantity,
        totalAmount: s.totalAmount,
        channel: s.channel,
        soldAt: s.soldAt,
      }));
      exportDataset(rows, `nike_sales_ai_export`, format);
    } else {
      const source =
        filter === 'low_stock'
          ? products.filter((p) => p.stock <= p.lowStockThreshold)
          : products;
      const rows = source.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        price: p.price,
        stock: p.stock,
        lowStockThreshold: p.lowStockThreshold,
        status: p.status,
      }));
      exportDataset(rows, `nike_inventory_${filter}`, format);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] text-neutral-500">
        <Loader2 className="h-5 w-5 animate-spin mr-2" />
        <span className="text-sm">Verifying session...</span>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const tabs = [
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'sales', label: 'Sales & Analytics', icon: BarChart3 },
    { id: 'sandbox', label: 'Agent API & Sandbox', icon: Bot },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111111]">
      {/* Clean Minimalist Header */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-lg bg-neutral-900 text-white flex items-center justify-center font-bold text-xs tracking-tight">
                NK
              </div>
              <span className="text-sm font-semibold tracking-tight text-neutral-900">
                Nike Operations Studio
              </span>
            </div>

            <nav className="hidden md:flex items-center gap-1">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-neutral-900 text-white'
                        : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-medium text-neutral-900">{user.name}</div>
              <div className="text-[10px] font-mono text-neutral-500">{user.email}</div>
            </div>
            <span className="rounded-full border border-neutral-200 bg-[#FAFAFA] px-2.5 py-0.5 text-[11px] font-mono font-semibold text-neutral-800">
              {user.role}
            </span>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-neutral-200 p-1.5 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-50"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="flex md:hidden border-t border-neutral-100 px-4 py-2 gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shrink-0 ${
                  active ? 'bg-neutral-900 text-white' : 'text-neutral-600'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-6">
        <CommandBar
          onMutationSuccess={fetchOperationsData}
          onTriggerExport={handleAiExport}
          onOpenUploadModal={() => setUploadOpen(true)}
          onRenderDashboard={(dashboard) => setAiDashboard(dashboard)}
        />

        {aiDashboard && (
          <DynamicDashboard dashboard={aiDashboard} onClose={() => setAiDashboard(null)} />
        )}

        {activeTab === 'inventory' && (
          <InventoryPage
            products={products}
            userRole={user.role}
            onRefresh={fetchOperationsData}
            onOpenUploadModal={() => setUploadOpen(true)}
          />
        )}

        {activeTab === 'sales' && <SalesPage sales={sales} analytics={analytics} />}

        {activeTab === 'sandbox' && (
          <AgentSandboxPage userRole={user.role} onInventoryMutated={fetchOperationsData} />
        )}
      </main>

      <BulkUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={fetchOperationsData}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AdminShell />
      </AuthProvider>
    </ToastProvider>
  );
}
