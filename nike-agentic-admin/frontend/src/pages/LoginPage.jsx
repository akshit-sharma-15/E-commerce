import React, { useState } from 'react';
import { ShieldCheck, ArrowRight, Loader2, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DEMO_ACCOUNTS = [
  {
    role: 'ADMIN',
    label: 'Admin',
    email: 'admin@nike-admin.com',
    password: 'nike-admin-demo-password',
    scope: 'Full CRUD, CSV Import/Export, AI Write/Delete, Agent Keys',
    badgeClass: 'bg-neutral-900 text-white',
  },
  {
    role: 'MANAGER',
    label: 'Inventory Manager',
    email: 'manager@nike-admin.com',
    password: 'nike-manager-demo-password',
    scope: 'Create/Update Stock, CSV Import/Export, AI Write (No Delete/Keys)',
    badgeClass: 'bg-orange-100 text-orange-900',
  },
  {
    role: 'ANALYST',
    label: 'Analyst',
    email: 'analyst@nike-admin.com',
    password: 'nike-analyst-demo-password',
    scope: 'Read Inventory & Sales, CSV Export, AI Dashboards (403 on Writes)',
    badgeClass: 'bg-neutral-100 text-neutral-700',
  },
];

export default function LoginPage() {
  const { login } = useAuth();
  const { addToast } = useToast();
  const [email, setEmail] = useState('admin@nike-admin.com');
  const [password, setPassword] = useState('nike-admin-demo-password');
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin(e, overrideEmail, overridePassword) {
    if (e) e.preventDefault();
    setSubmitting(true);
    try {
      const user = await login(overrideEmail ?? email, overridePassword ?? password);
      addToast(`Signed in as ${user.name} (${user.role})`, 'success');
    } catch (err) {
      addToast(err.message || 'Login failed', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
        {/* Left Brand & Form */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-8 shadow-xs space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-[#FAFAFA] px-3 py-1 text-[11px] font-medium text-neutral-600">
              <ShieldCheck className="h-3.5 w-3.5 text-neutral-900" />
              Internal D2C Operations · Dual-Layer RBAC
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
              Nike Operations Studio
            </h1>
            <p className="text-sm text-neutral-500">
              Sign in with your internal role or launch a 1-click demo persona to test RBAC, Gemini workflows, and Agent APIs.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                Work Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-neutral-200 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
                <Lock className="h-3.5 w-3.5 text-neutral-400 absolute right-3.5 top-3" />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50 transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>

        {/* Right 1-Click Demo Credentials */}
        <div className="space-y-3">
          <div className="px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              1-Click Demo Personas
            </h2>
            <p className="text-xs text-neutral-500 mt-1">
              Click any persona card to authenticate immediately and inspect role-scoped UI & API enforcement.
            </p>
          </div>

          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.role}
              type="button"
              disabled={submitting}
              onClick={() => {
                setEmail(acct.email);
                setPassword(acct.password);
                handleLogin(null, acct.email, acct.password);
              }}
              className="w-full text-left rounded-2xl border border-neutral-200 bg-white p-4 hover:border-neutral-900 transition-colors shadow-xs group"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${acct.badgeClass}`}
                  >
                    {acct.role}
                  </span>
                  <span className="text-sm font-medium text-neutral-900">{acct.label}</span>
                </div>
                <ArrowRight className="h-4 w-4 text-neutral-300 group-hover:text-neutral-900 transition-colors" />
              </div>
              <div className="mt-1.5 text-xs font-mono text-neutral-500">{acct.email}</div>
              <p className="mt-2 text-xs text-neutral-600 leading-relaxed">{acct.scope}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
