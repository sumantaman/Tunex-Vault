import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  CheckCircle2,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiClient, ApiError, formatCents, formatUsdt, formatVnd } from '../lib/api';
import { AdminOrdersTab, AdminProductsTab, AdminSuppliersTab, AdminTicketsTab, AdminWalletsTab } from './AdminResellerTabs';
import type { Currency } from '../types';

type AdminTab = 'overview' | 'suppliers' | 'wallets' | 'products' | 'orders' | 'tickets' | 'users' | 'settings' | 'logs';

export function AdminView() {
  const {
    user,
    isAdmin,
    config,
    keyConfigured,
    balance,
    rate,
    allUsers,
    allWallets,
    allOrders,
    allDeposits,
    allTickets,
    adminOrderMetrics,
    adminSuppliers,
    adminTotalSupplierBalanceUsdt,
    activityLogs,
    logActivity,
    pushToast,
    refreshHealth,
    refreshBalance,
    refreshProducts,
    refreshSuppliers,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const [form, setForm] = useState({
    storeName: config.storeName,
    announcement: config.announcement,
    announcementActive: config.announcementActive,
    maintenanceMode: config.maintenanceMode,
    defaultCurrency: config.defaultCurrency,
    supportContact: config.supportContact,
    cachedUsdtVndRate: String(config.cachedUsdtVndRate || 25973),
    markupUsd: String(config.markupUsd ?? 0),
    markupPercent: String(config.markupPercent ?? 0),
  });

  useEffect(() => {
    setForm({
      storeName: config.storeName,
      announcement: config.announcement,
      announcementActive: config.announcementActive,
      maintenanceMode: config.maintenanceMode,
      defaultCurrency: config.defaultCurrency,
      supportContact: config.supportContact,
      cachedUsdtVndRate: String(config.cachedUsdtVndRate || 25973),
      markupUsd: String(config.markupUsd ?? 0),
      markupPercent: String(config.markupPercent ?? 0),
    });
  }, [config]);

  useEffect(() => {
    if (!isAdmin) return;
    void apiClient
      .adminGetPricing()
      .then((res) => {
        setForm((prev) => ({
          ...prev,
          markupUsd: String(res.markupUsd),
          markupPercent: String(res.markupPercent),
        }));
      })
      .catch(() => {
        // ignore if unavailable
      });
  }, [isAdmin]);

  const [testingConn, setTestingConn] = useState(false);
  const [connReport, setConnReport] = useState<{
    latencyMs: number;
    keyConfigured: boolean;
    publicOk: boolean;
    productCount?: number;
    authError?: string;
    checkedAt: string;
  } | null>(null);

  const chartData = useMemo(() => {
    const byStatus: Record<string, { label: string; orders: number; deposits: number }> = {
      done: { label: 'Done', orders: 0, deposits: 0 },
      pending: { label: 'Pending', orders: 0, deposits: 0 },
      needs_check: { label: 'Needs check', orders: 0, deposits: 0 },
      failed: { label: 'Failed', orders: 0, deposits: 0 },
    };
    for (const o of allOrders) {
      const k = o.status === 'needs_check_alerted' ? 'needs_check' : o.status;
      if (byStatus[k]) byStatus[k].orders += 1;
    }
    for (const d of allDeposits) {
      const k = d.status === 'confirmed' ? 'done' : d.status === 'expired' ? 'failed' : d.status;
      if (byStatus[k]) byStatus[k].deposits += 1;
    }
    return Object.values(byStatus);
  }, [allOrders, allDeposits]);

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-10 text-center">
        <ShieldAlert className="h-6 w-6 text-red-600 dark:text-red-400 mx-auto mb-3" />
        <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Administrator access required
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Your account does not currently have admin privileges.
        </p>
      </div>
    );
  }

  const confirmedUsdt = allDeposits
    .filter((d) => d.status === 'confirmed')
    .reduce((sum, d) => sum + Number(d.amountUsdt || 0), 0);

  const clientWalletTotalCents = allWallets.reduce((sum, w) => sum + Number(w.balanceCents || 0), 0);
  const totalProfitCents = adminOrderMetrics.reduce((sum, m) => sum + Number(m.profitCents || 0), 0);
  const openTicketsCount = allTickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;

  const filteredUsers = allUsers.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const handleTestConnection = async () => {
    setTestingConn(true);
    try {
      const res = await apiClient.adminTestConnection();
      setConnReport({
        latencyMs: res.latencyMs,
        keyConfigured: res.keyConfigured,
        publicOk: res.publicOk,
        productCount: res.auth?.productCount,
        authError: res.auth?.error,
        checkedAt: res.checkedAt,
      });
      await Promise.all([refreshHealth(), refreshBalance(), refreshProducts(), refreshSuppliers()]);
      await logActivity(
        'admin.test_connection',
        `API test completed (${res.latencyMs}ms, key=${res.keyConfigured ? 'set' : 'missing'})`,
        'system'
      );
      pushToast({
        tone: res.auth?.ok ? 'success' : 'warning',
        title: res.auth?.ok ? 'Upstream API verified' : 'Public API reachable; key pending',
        detail: res.auth?.ok
          ? `${res.latencyMs}ms latency · ${res.auth.productCount ?? 0} products`
          : res.auth?.error || 'Add SHOP_BOT_API_KEY in Settings → Secrets.',
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Connection test failed.';
      pushToast({ tone: 'error', title: 'Test failed', detail: msg });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingSettings(true);
    try {
      const parsedRate = Math.max(1, Number(form.cachedUsdtVndRate) || rate?.usdt_vnd || 25973);
      const parsedMarkupUsd = Math.min(10_000, Math.max(0, Number(form.markupUsd) || 0));
      const parsedMarkupPercent = Math.min(500, Math.max(0, Number(form.markupPercent) || 0));
      await apiClient.adminSetPricing(parsedMarkupUsd, parsedMarkupPercent);
      await setDoc(doc(db, 'platformSettings', 'config'), {
        storeName: form.storeName.trim().slice(0, 80) || 'Tunex Vault',
        announcement: form.announcement.trim().slice(0, 300),
        announcementActive: Boolean(form.announcementActive),
        maintenanceMode: Boolean(form.maintenanceMode),
        defaultCurrency: (form.defaultCurrency === 'vnd' ? 'vnd' : 'usdt') as Currency,
        cachedUsdtVndRate: parsedRate,
        markupUsd: parsedMarkupUsd,
        markupPercent: parsedMarkupPercent,
        supportContact: form.supportContact.trim().slice(0, 160),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await refreshProducts();
      await logActivity(
        'admin.settings_update',
        `Updated pricing (+$${parsedMarkupUsd} + ${parsedMarkupPercent}%) & settings (maintenance=${form.maintenanceMode})`,
        'admin'
      );
      pushToast({
        tone: 'success',
        title: 'Pricing & settings saved',
        detail: `Storefront retail prices updated with +$${parsedMarkupUsd.toFixed(2)} flat & +${parsedMarkupPercent}% markup.`,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast({ tone: 'error', title: 'Could not update server pricing', detail: err.message });
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'platformSettings/config');
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleSuspend = async (targetUid: string, current: boolean) => {
    try {
      await updateDoc(doc(db, 'users', targetUid), {
        suspended: !current,
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        'admin.user_suspend',
        `${!current ? 'Suspended' : 'Restored'} user ${targetUid}`,
        'admin'
      );
      pushToast({
        tone: 'success',
        title: !current ? 'User suspended' : 'User restored',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
    }
  };

  const toggleAdminRole = async (targetUid: string, currentRole: 'user' | 'admin') => {
    if (!user) return;
    if (targetUid === user.uid && currentRole === 'admin') {
      pushToast({ tone: 'warning', title: 'Cannot demote yourself' });
      return;
    }
    const nextRole = currentRole === 'admin' ? 'user' : 'admin';
    try {
      if (nextRole === 'admin') {
        await setDoc(doc(db, 'admins', targetUid), {
          uid: targetUid,
          grantedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } else {
        await deleteDoc(doc(db, 'admins', targetUid));
      }
      await updateDoc(doc(db, 'users', targetUid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      await logActivity('admin.role_change', `Set user ${targetUid} role to ${nextRole}`, 'admin');
      pushToast({ tone: 'success', title: `Role updated to ${nextRole}` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Admin Panel
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Real-time user management, order reconciliation, live storefront controls, and upstream API diagnostics.
          </p>
        </div>

        <button
          type="button"
          disabled={testingConn}
          onClick={() => void handleTestConnection()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${testingConn ? 'animate-spin' : ''}`} />
          Test upstream API
        </button>
      </div>

      {/* Segmented tabs */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto w-fit max-w-full">
        {(
          [
            ['overview', 'Overview'],
            ['suppliers', 'Suppliers'],
            ['wallets', 'Wallets'],
            ['products', 'Products & Pricing'],
            ['orders', `Orders (${allOrders.length})`],
            ['tickets', `Tickets${openTicketsCount > 0 ? ` (${openTicketsCount})` : ''}`],
            ['users', `Users (${allUsers.length})`],
            ['settings', 'Settings'],
            ['logs', 'Activity log'],
          ] as Array<[AdminTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Overview */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Client wallets held</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCents(clientWalletTotalCents)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Net reseller profit</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {formatCents(totalProfitCents)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Open tickets / deposits</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {openTicketsCount}
              </p>
              <p className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {formatUsdt(confirmedUsdt, 2)} deposited
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Upstream API key</p>
              <p
                className={`mt-2 inline-flex items-center gap-1.5 text-sm font-semibold ${
                  keyConfigured
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {keyConfigured ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Configured
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4" /> Needs secret
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
                Orders &amp; deposits by status
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} barGap={6}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="orders" name="Orders" fill="#0d9488" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="deposits" name="Deposits" fill="#475569" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Upstream diagnostics
                </h2>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Live rate</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {rate ? formatVnd(rate.usdt_vnd) : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Combined reseller</span>
                  <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {formatUsdt(adminTotalSupplierBalanceUsdt, 2)}
                  </span>
                </div>
                {adminSuppliers.map((sup) => (
                  <div key={sup.id} className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {sup.name} ({sup.productCount})
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {sup.configured ? formatUsdt(sup.balanceUsdt, 2) : 'Needs key'}
                    </span>
                  </div>
                ))}
                {adminSuppliers.length === 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Master VND</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {balance ? formatVnd(balance.balance_vnd) : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Master USDT</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {balance ? formatUsdt(balance.balance_usdt) : '—'}
                      </span>
                    </div>
                  </>
                )}
                {connReport && (
                  <>
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Last ping</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {connReport.latencyMs} ms
                      </span>
                    </div>
                    {connReport.productCount !== undefined && (
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Shop Bot products</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {connReport.productCount}
                        </span>
                      </div>
                    )}
                    {connReport.authError && (
                      <p className="text-amber-700 dark:text-amber-400 leading-relaxed pt-1">
                        {connReport.authError}
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Manage <span className="font-mono">SHOP_BOT_API_KEY</span> and{' '}
                <span className="font-mono">PRODSELLER_API_KEY</span> in{' '}
                <span className="font-medium text-slate-700 dark:text-slate-300">Settings → Secrets</span>.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Supplier APIs */}
      {tab === 'suppliers' && <AdminSuppliersTab />}

      {/* Client Wallets */}
      {tab === 'wallets' && <AdminWalletsTab />}

      {/* Product Overrides & Pricing */}
      {tab === 'products' && <AdminProductsTab />}

      {/* Support Tickets */}
      {tab === 'tickets' && <AdminTicketsTab />}

      {/* Users */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name, UID, or role..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4 text-right">Orders</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                {filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6">
                      <p className="font-medium text-slate-900 dark:text-white">{u.displayName}</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{u.uid}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium capitalize text-slate-700 dark:text-slate-300">
                      {u.role}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-white">
                      {u.totalOrders ?? 0}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          u.suspended
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }
                      >
                        {u.suspended ? 'Suspended' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void toggleAdminRole(u.uid, u.role)}
                        className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        {u.role === 'admin' ? 'Remove admin' : 'Make admin'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleSuspend(u.uid, u.suspended)}
                        className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        {u.suspended ? 'Restore' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Orders & Deposits Monitor */}
      {tab === 'orders' && <AdminOrdersTab />}

      {/* Real-time Platform Settings */}
      {tab === 'settings' && (
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Live storefront configuration
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Changes broadcast in real time to every connected user session.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Store name
              </label>
              <input
                type="text"
                maxLength={80}
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Default currency
              </label>
              <select
                value={form.defaultCurrency}
                onChange={(e) => setForm({ ...form, defaultCurrency: e.target.value as Currency })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="usdt">USDT</option>
                <option value="vnd">VND</option>
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/50 dark:bg-teal-950/20 p-4 space-y-3">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Storefront markup &amp; profit margin
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Customers only see the marked-up retail price. Wholesale costs stay hidden on the server.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Flat markup per item (USD / USDT)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step="0.5"
                  value={form.markupUsd}
                  onChange={(e) => setForm({ ...form, markupUsd: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Percentage markup (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step="0.5"
                  value={form.markupPercent}
                  onChange={(e) => setForm({ ...form, markupPercent: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <p className="text-xs font-mono text-teal-800 dark:text-teal-300 tabular-nums">
              Example: a $10.00 wholesale item sells for $
              {(10 * (1 + (Number(form.markupPercent) || 0) / 100) + (Number(form.markupUsd) || 0)).toFixed(2)} USDT
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Fallback USDT/VND rate
              </label>
              <input
                type="number"
                min={1}
                value={form.cachedUsdtVndRate}
                onChange={(e) => setForm({ ...form, cachedUsdtVndRate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Support contact
              </label>
              <input
                type="text"
                maxLength={160}
                value={form.supportContact}
                onChange={(e) => setForm({ ...form, supportContact: e.target.value })}
                placeholder="@support or support@domain.com"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Global announcement banner
            </label>
            <textarea
              rows={2}
              maxLength={300}
              value={form.announcement}
              onChange={(e) => setForm({ ...form, announcement: e.target.value })}
              placeholder="Bonus stock added on all premium accounts."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-4 pt-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.announcementActive}
                onChange={(e) => setForm({ ...form, announcementActive: e.target.checked })}
                className="rounded border-slate-300 text-teal-600"
              />
              Show announcement banner
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.maintenanceMode}
                onChange={(e) => setForm({ ...form, maintenanceMode: e.target.checked })}
                className="rounded border-slate-300 text-amber-600"
              />
              Enable maintenance mode
            </label>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-5 py-2.5 text-sm font-medium text-white cursor-pointer disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {savingSettings ? 'Saving...' : 'Save & broadcast settings'}
          </button>
        </form>
      )}

      {/* Activity Log */}
      {tab === 'logs' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6">Action</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Summary</th>
                <th className="py-3 px-6">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {activityLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-3 px-6 font-mono text-xs text-slate-900 dark:text-white whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="py-3 px-4 text-xs capitalize text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {log.category}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                    {log.summary}
                  </td>
                  <td className="py-3 px-6 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {log.actorId.slice(0, 10)}…
                  </td>
                </tr>
              ))}
              {activityLogs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-xs text-slate-500">
                    <ShieldCheck className="h-5 w-5 mx-auto mb-2 text-slate-400" />
                    No audit events logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
