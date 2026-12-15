import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Download, Search } from 'lucide-react';
import { exportDataset } from '../utils/excel';
import { useToast } from '../context/ToastContext';

export default function SalesPage({ sales, analytics }) {
  const { addToast } = useToast();
  const [channel, setChannel] = useState('ALL');
  const [search, setSearch] = useState('');

  const filtered = sales.filter((s) => {
    if (channel !== 'ALL' && s.channel !== channel) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const sku = s.product?.sku?.toLowerCase() || '';
      const name = s.product?.name?.toLowerCase() || '';
      if (!s.orderCode.toLowerCase().includes(q) && !sku.includes(q) && !name.includes(q)) {
        return false;
      }
    }
    return true;
  });

  function handleExport(format) {
    const rows = filtered.map((s) => ({
      orderCode: s.orderCode,
      sku: s.product?.sku,
      productName: s.product?.name,
      category: s.product?.category,
      quantity: s.quantity,
      totalAmount: s.totalAmount,
      channel: s.channel,
      soldAt: new Date(s.soldAt).toISOString(),
    }));
    exportDataset(rows, `nike_sales_${new Date().toISOString().slice(0, 10)}`, format);
    addToast(`Exported ${rows.length} sales records as .${format}`, 'success');
  }

  return (
    <div className="space-y-6">
      {/* KPIs */}
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3">
            <div className="text-xs font-medium text-neutral-500">Total D2C & Wholesale Revenue</div>
            <div className="text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums">
              ${analytics.kpis.totalRevenue.toLocaleString()}
            </div>
            <div className="text-xs text-neutral-500">
              {analytics.kpis.totalUnitsSold} units across {analytics.kpis.totalOrders} orders
            </div>
          </div>

          <div className="lg:col-span-2 rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="text-xs font-medium text-neutral-500 mb-3">Revenue by Category</div>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.revenueByCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#6B7280' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E7EB',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="revenue" fill="#111111" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Filter & Export Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order, SKU, product..."
              className="rounded-lg border border-neutral-200 pl-8 pr-3 py-1.5 text-xs text-neutral-900 focus:border-neutral-900 focus:outline-none w-56"
            />
          </div>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs text-neutral-700"
          >
            <option value="ALL">All Channels</option>
            <option value="D2C_WEB">D2C_WEB</option>
            <option value="NIKE_APP">NIKE_APP</option>
            <option value="WHOLESALE">WHOLESALE</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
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
        </div>
      </div>

      {/* Sales Table */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-neutral-200 bg-[#FAFAFA] text-xs font-medium text-neutral-500">
              <tr>
                <th className="px-4 py-3">Order Code</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-neutral-50/70">
                  <td className="px-4 py-3 font-mono text-xs font-medium text-neutral-900">
                    {s.orderCode}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-600">{s.product?.sku}</td>
                  <td className="px-4 py-3 text-neutral-900">{s.product?.name}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-neutral-200 bg-[#FAFAFA] px-2.5 py-0.5 text-[11px] font-medium text-neutral-700">
                      {s.channel}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-neutral-800">{s.quantity}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-medium text-neutral-900">
                    ${Number(s.totalAmount).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-neutral-500 tabular-nums">
                    {new Date(s.soldAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
