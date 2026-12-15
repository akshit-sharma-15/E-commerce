import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { X, Sparkles, AlertTriangle } from 'lucide-react';

const CHART_COLORS = ['#111111', '#EA580C', '#52525B', '#0D9488', '#7C3AED'];

export default function DynamicDashboard({ dashboard, onClose }) {
  if (!dashboard) return null;

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs space-y-6">
      <div className="flex items-start justify-between gap-4 border-b border-neutral-100 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 mb-2">
            <Sparkles className="h-3 w-3 text-orange-600" />
            AI Dynamic Dashboard · Grounded Live Data
          </div>
          <h2 className="text-lg font-semibold text-neutral-900">{dashboard.title}</h2>
          <p className="text-xs text-neutral-500 mt-0.5">{dashboard.subtitle}</p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-200 p-1.5 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-50"
            title="Dismiss AI Dashboard"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {(dashboard.kpis || []).map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-neutral-200/80 bg-[#FAFAFA] p-4"
          >
            <div className="text-xs font-medium text-neutral-500">{kpi.label}</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums">
              {kpi.value}
            </div>
            <div className="mt-1 text-[11px] text-neutral-500">{kpi.subtext}</div>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(dashboard.charts || []).map((chart) => (
          <div
            key={chart.id || chart.title}
            className="rounded-xl border border-neutral-200/80 bg-white p-4"
          >
            <h3 className="text-sm font-medium text-neutral-900 mb-4">{chart.title}</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chart.type === 'pie' ? (
                  <PieChart>
                    <Pie
                      data={chart.data}
                      dataKey={chart.yKey}
                      nameKey={chart.xKey}
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={88}
                      paddingAngle={3}
                    >
                      {(chart.data || []).map((_entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={CHART_COLORS[index % CHART_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E5E7EB',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                ) : chart.type === 'line' ? (
                  <LineChart data={chart.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                    <XAxis dataKey={chart.xKey} tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E5E7EB',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey={chart.yKey}
                      stroke="#111111"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#EA580C' }}
                    />
                  </LineChart>
                ) : (
                  <BarChart data={chart.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                    <XAxis dataKey={chart.xKey} tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E5E7EB',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey={chart.yKey} fill="#111111" radius={[6, 6, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>

      {/* Insights + Low Stock Watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-neutral-200/80 bg-[#FAFAFA] p-4 space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            Executive Insights
          </h3>
          <ul className="space-y-2 text-sm text-neutral-700">
            {(dashboard.insights || []).map((insight, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-orange-600 shrink-0" />
                <span>{insight}</span>
              </li>
            ))}
          </ul>
        </div>

        {dashboard.lowStockTable && dashboard.lowStockTable.length > 0 && (
          <div className="rounded-xl border border-neutral-200/80 bg-white p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">
              <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
              <span>Top Low-Stock Watchlist</span>
            </div>
            <div className="divide-y divide-neutral-100 text-xs">
              {dashboard.lowStockTable.map((item) => (
                <div key={item.sku} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-mono font-medium text-neutral-900 mr-2">
                      {item.sku}
                    </span>
                    <span className="text-neutral-700">{item.name}</span>
                  </div>
                  <span className="font-mono font-semibold text-orange-700 tabular-nums">
                    {item.stock} / {item.lowStockThreshold} min
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
