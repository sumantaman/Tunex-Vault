import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  KeyRound,
  Layers,
  LifeBuoy,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiClient, ApiError, formatCents, formatMoney, formatUsdt, formatVnd } from '../lib/api';
import { StatusText } from './OverviewView';
import type { DepositRecord, OrderRecord, PricingMode, ProdSellerOrder, SupportTicket, WalletTxType } from '../types';

export function AdminWalletsTab() {
  const {
    allUsers,
    allWallets,
    allWalletTransactions,
    adminAdjustWallet,
    pushToast,
  } = useApp();

  const [selectedUid, setSelectedUid] = useState('');
  const [txType, setTxType] = useState<Extract<WalletTxType, 'admin_credit' | 'admin_debit' | 'refund' | 'adjustment'>>('admin_credit');
  const [amountUsd, setAmountUsd] = useState('10.00');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  const walletMap = useMemo(() => {
    const map = new Map<string, (typeof allWallets)[number]>();
    for (const w of allWallets) map.set(w.uid, w);
    return map;
  }, [allWallets]);

  const userMap = useMemo(() => {
    const map = new Map<string, (typeof allUsers)[number]>();
    for (const u of allUsers) map.set(u.uid, u);
    return map;
  }, [allUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (!q) return true;
      return u.displayName.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q);
    });
  }, [allUsers, search]);

  const totalLiabilities = useMemo(
    () => allWallets.reduce((sum, w) => sum + Number(w.balanceCents || 0), 0),
    [allWallets]
  );

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = selectedUid || allUsers[0]?.uid || '';
    if (!target) {
      pushToast({ tone: 'warning', title: 'Select a client account first' });
      return;
    }
    const parsed = Number(amountUsd);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      pushToast({ tone: 'warning', title: 'Enter a positive USD amount' });
      return;
    }
    setSubmitting(true);
    try {
      const outcome = await adminAdjustWallet({
        targetUid: target,
        type: txType,
        amountCents: Math.round(parsed * 100),
        note: note.trim(),
      });
      pushToast({
        tone: 'success',
        title: 'Wallet updated',
        detail: `${formatCents(outcome.beforeCents)} → ${formatCents(outcome.afterCents)}`,
      });
      setNote('');
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Wallet adjustment failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Adjust Wallet Form */}
        <form
          onSubmit={(e) => void handleAdjust(e)}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <Wallet className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="font-display text-base font-semibold">Adjust client wallet</h2>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Total held: {formatCents(totalLiabilities)}
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Client account
            </label>
            <select
              value={selectedUid || allUsers[0]?.uid || ''}
              onChange={(e) => setSelectedUid(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              {allUsers.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName} ({formatCents(walletMap.get(u.uid)?.balanceCents ?? 0)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Action type
              </label>
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as typeof txType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="admin_credit">Credit (top-up)</option>
                <option value="admin_debit">Debit (deduct)</option>
                <option value="refund">Refund</option>
                <option value="adjustment">Adjustment (−)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Amount (USD)
              </label>
              <input
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                required
                value={amountUsd}
                onChange={(e) => setAmountUsd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Note / payment reference
            </label>
            <input
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Bank transfer #8821 or USDT received"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || allUsers.length === 0}
            className="w-full rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2.5 text-sm font-medium text-white cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Applying…' : 'Apply wallet adjustment'}
          </button>
        </form>

        {/* Client Balance Directory */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Client balances ({allUsers.length})
            </h2>
            <div className="relative w-56">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter clients..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5">Client</th>
                  <th className="py-2.5 px-3 text-right">Balance</th>
                  <th className="py-2.5 px-3 text-right">Credited</th>
                  <th className="py-2.5 px-3 text-right">Spent</th>
                  <th className="py-2.5 px-5 text-right">Pick</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {filteredUsers.map((u) => {
                  const w = walletMap.get(u.uid);
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900 dark:text-white">{u.displayName}</p>
                        <p className="font-mono text-[10px] text-slate-400">{u.uid.slice(0, 12)}…</p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400 whitespace-nowrap">
                        {formatCents(w?.balanceCents ?? 0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatCents(w?.totalCreditedCents ?? 0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatCents(w?.totalSpentCents ?? 0)}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedUid(u.uid)}
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Immutable Global Wallet Ledger */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Global wallet ledger ({allWalletTransactions.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-6">Client</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Note</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-6 text-right">Before → After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {allWalletTransactions.slice(0, 60).map((tx) => {
                const isCredit = tx.type === 'admin_credit' || tx.type === 'client_deposit' || tx.type === 'refund';
                const u = userMap.get(tx.ownerId);
                return (
                  <tr key={tx.id}>
                    <td className="py-3 px-6 whitespace-nowrap">
                      <span className="font-medium text-slate-900 dark:text-white">
                        {u?.displayName || tx.ownerId.slice(0, 10)}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap capitalize">
                      <span className="inline-flex items-center gap-1">
                        {isCredit ? (
                          <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5 text-slate-500" />
                        )}
                        {tx.type.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {tx.note || '—'}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        isCredit ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {isCredit ? '+' : '−'}
                      {formatCents(tx.amountCents)}
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatCents(tx.balanceBeforeCents)} → {formatCents(tx.balanceAfterCents)}
                    </td>
                  </tr>
                );
              })}
              {allWalletTransactions.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No wallet transactions recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminProductsTab() {
  const {
    user,
    products,
    productOverrides,
    refreshProducts,
    logActivity,
    pushToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState<'all' | 'shopbot' | 'prodseller'>('all');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    enabled: true,
    pricingMode: 'default' as PricingMode,
    fixedPriceUsd: '',
    markupPercent: '0',
    customName: '',
    customCategory: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const sup = p.supplier || 'shopbot';
      if (supplierFilter !== 'all' && sup !== supplierFilter) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.original_name || '').toLowerCase().includes(q) ||
        String(p.id).includes(q) ||
        String(p.external_id || '').toLowerCase().includes(q) ||
        String(p.supplier_label || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, supplierFilter]);

  const startEdit = (productId: number) => {
    const ov = productOverrides.get(productId);
    const p = products.find((x) => x.id === productId);
    setEditingId(productId);
    setDraft({
      enabled: ov ? ov.enabled : p?.enabled !== false,
      pricingMode: ov?.pricingMode || 'default',
      fixedPriceUsd: ov && ov.fixedPriceUsdtCents > 0 ? (ov.fixedPriceUsdtCents / 100).toFixed(2) : '',
      markupPercent: String(ov?.markupPercent ?? 0),
      customName: ov?.customName || '',
      customCategory: ov?.customCategory || '',
    });
  };

  const handleSave = async (productId: number) => {
    if (!user) return;
    setSaving(true);
    try {
      const fixedCents = Math.min(100_000_000, Math.max(0, Math.round((Number(draft.fixedPriceUsd) || 0) * 100)));
      const pct = Math.min(1000, Math.max(0, Number(draft.markupPercent) || 0));
      await setDoc(doc(db, 'productOverrides', String(productId)), {
        productId,
        enabled: Boolean(draft.enabled),
        pricingMode: draft.pricingMode,
        fixedPriceUsdtCents: draft.pricingMode === 'fixed' ? fixedCents : 0,
        markupPercent: draft.pricingMode === 'percent' ? pct : 0,
        customName: draft.customName.trim().slice(0, 160),
        customCategory: draft.customCategory.trim().slice(0, 80),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await apiClient.adminInvalidateOverrides().catch(() => undefined);
      await refreshProducts();
      await logActivity('admin.product_override', `Updated override for product #${productId} (${draft.pricingMode}, enabled=${draft.enabled})`, 'admin');
      pushToast({ tone: 'success', title: `Saved override for #${productId}` });
      setEditingId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `productOverrides/${productId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (productId: number) => {
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'productOverrides', String(productId)));
      await apiClient.adminInvalidateOverrides().catch(() => undefined);
      await refreshProducts();
      pushToast({ tone: 'info', title: `Reset product #${productId} to default pricing` });
      setEditingId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `productOverrides/${productId}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative max-w-sm flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products by name or ID..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value as typeof supplierFilter)}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="all">All suppliers ({products.length})</option>
            <option value="shopbot">
              Shop Bot ({products.filter((p) => (p.supplier || 'shopbot') === 'shopbot').length})
            </option>
            <option value="prodseller">
              ProdSeller ({products.filter((p) => p.supplier === 'prodseller').length})
            </option>
          </select>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          <PackageCheck className="h-3.5 w-3.5 inline mr-1 text-teal-600" />
          {productOverrides.size} active override{productOverrides.size === 1 ? '' : 's'}
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 px-5">Product</th>
              <th className="py-3 px-3 text-right">Wholesale</th>
              <th className="py-3 px-3 text-right">Retail</th>
              <th className="py-3 px-3 text-right">Profit</th>
              <th className="py-3 px-3">Mode</th>
              <th className="py-3 px-3">Visible</th>
              <th className="py-3 px-5 text-right">Edit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {filtered.map((p) => {
              const ov = productOverrides.get(p.id);
              const isEditing = editingId === p.id;
              return (
                <tr key={p.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-5 max-w-xs">
                    <p className="font-medium text-slate-900 dark:text-white">{p.name}</p>
                    <p className="font-mono text-[10px] text-slate-400">
                      #{p.id} ·{' '}
                      <span
                        className={
                          p.supplier === 'prodseller'
                            ? 'text-teal-700 dark:text-teal-400 font-sans font-medium'
                            : 'text-slate-500 dark:text-slate-400 font-sans'
                        }
                      >
                        {p.supplier_label || (p.supplier === 'prodseller' ? 'ProdSeller' : 'Shop Bot')}
                      </span>
                      {p.external_id ? ` (${p.external_id.slice(-6)})` : ''}
                    </p>
                    {isEditing && (
                      <div className="mt-3 p-3 rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            placeholder="Custom name (optional)"
                            value={draft.customName}
                            onChange={(e) => setDraft({ ...draft, customName: e.target.value })}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Custom category"
                            value={draft.customCategory}
                            onChange={(e) => setDraft({ ...draft, customCategory: e.target.value })}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={draft.pricingMode}
                            onChange={(e) => setDraft({ ...draft, pricingMode: e.target.value as PricingMode })}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="default">Global default</option>
                            <option value="fixed">Fixed USD price</option>
                            <option value="percent">% markup over cost</option>
                          </select>
                          {draft.pricingMode === 'fixed' && (
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              placeholder="Fixed USD"
                              value={draft.fixedPriceUsd}
                              onChange={(e) => setDraft({ ...draft, fixedPriceUsd: e.target.value })}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono text-xs"
                            />
                          )}
                          {draft.pricingMode === 'percent' && (
                            <input
                              type="number"
                              min="0"
                              max="1000"
                              step="1"
                              placeholder="Markup %"
                              value={draft.markupPercent}
                              onChange={(e) => setDraft({ ...draft, markupPercent: e.target.value })}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono text-xs"
                            />
                          )}
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.enabled}
                            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                            className="rounded border-slate-300 text-teal-600"
                          />
                          Visible in client storefront
                        </label>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSave(p.id)}
                            className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 text-xs font-medium text-white cursor-pointer disabled:opacity-60"
                          >
                            <Save className="h-3 w-3" /> Save
                          </button>
                          {ov && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleReset(p.id)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" /> Reset
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="text-xs text-slate-500 hover:underline cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {p.cost_usdt != null ? formatUsdt(Number(p.cost_usdt), 2) : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                    {p.price_usdt != null ? formatUsdt(Number(p.price_usdt), 2) : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400 whitespace-nowrap">
                    {p.profit_usdt != null ? `+${formatUsdt(Number(p.profit_usdt), 2)}` : '—'}
                  </td>
                  <td className="py-3 px-3 capitalize whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {ov?.pricingMode || 'default'}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className={p.enabled === false ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                      {p.enabled === false ? 'Hidden' : 'Live'}
                    </span>
                  </td>
                  <td className="py-3 px-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(p.id))}
                      className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {isEditing ? 'Close' : 'Override'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminTicketsTab() {
  const { allUsers, allTickets, adminReplyTicket, pushToast } = useApp();
  const [filter, setFilter] = useState<'all' | SupportTicket['status']>('all');
  const [draftReplies, setDraftReplies] = useState<Record<string, { status: SupportTicket['status']; reply: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const userMap = useMemo(() => {
    const map = new Map<string, (typeof allUsers)[number]>();
    for (const u of allUsers) map.set(u.uid, u);
    return map;
  }, [allUsers]);

  const filtered = useMemo(() => {
    if (filter === 'all') return allTickets;
    return allTickets.filter((t) => t.status === filter);
  }, [allTickets, filter]);

  const handleReply = async (t: SupportTicket) => {
    if (!t.id) return;
    const d = draftReplies[t.id] || { status: t.status === 'open' ? 'in_progress' : t.status, reply: t.adminReply || '' };
    setSavingId(t.id);
    try {
      await adminReplyTicket(t.id, d.status, d.reply);
      pushToast({ tone: 'success', title: 'Reply sent to client' });
    } catch (err) {
      pushToast({ tone: 'error', title: 'Could not update ticket', detail: err instanceof Error ? err.message : undefined });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-slate-900 dark:text-white">
          <LifeBuoy className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h2 className="font-display text-base font-semibold">Support queue ({filtered.length})</h2>
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
          No support tickets in this view.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((t) => {
            const id = t.id || '';
            const client = userMap.get(t.ownerId);
            const d = draftReplies[id] || {
              status: t.status,
              reply: t.adminReply || '',
            };
            return (
              <div
                key={id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {client?.displayName || t.ownerId.slice(0, 10)} · <span className="capitalize">{t.category}</span>
                      {t.orderRef ? ` · Order #${t.orderRef.slice(0, 8)}` : ''}
                    </p>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                      {t.subject}
                    </h3>
                  </div>
                  <span className="text-xs font-medium">
                    <StatusText status={t.status} />
                  </span>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line break-words rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  {t.message}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-start pt-2">
                  <select
                    value={d.status}
                    onChange={(e) =>
                      setDraftReplies((prev) => ({
                        ...prev,
                        [id]: { ...d, status: e.target.value as SupportTicket['status'] },
                      }))
                    }
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="open">open</option>
                    <option value="in_progress">in_progress</option>
                    <option value="resolved">resolved</option>
                    <option value="closed">closed</option>
                  </select>
                  <textarea
                    rows={2}
                    maxLength={1500}
                    placeholder="Write reply to client..."
                    value={d.reply}
                    onChange={(e) =>
                      setDraftReplies((prev) => ({
                        ...prev,
                        [id]: { ...d, reply: e.target.value },
                      }))
                    }
                    className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white resize-none"
                  />
                  <button
                    type="button"
                    disabled={savingId === id}
                    onClick={() => void handleReply(t)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 px-3 py-2 text-xs font-medium text-white cursor-pointer disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {savingId === id ? 'Saving…' : 'Send reply'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AdminSuppliersTab() {
  const {
    products,
    adminSuppliers,
    adminSuppliersLoading,
    adminTotalSupplierBalanceUsdt,
    refreshSuppliers,
    refreshProducts,
    refreshBalance,
    refreshHealth,
    logActivity,
    pushToast,
  } = useApp();

  const [testingId, setTestingId] = useState<'shopbot' | 'prodseller' | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, { ok: boolean; text: string }>>({});

  // ProdSeller direct order history
  const [psOrders, setPsOrders] = useState<ProdSellerOrder[]>([]);
  const [psOrdersLoading, setPsOrdersLoading] = useState(false);
  const [psOrdersError, setPsOrdersError] = useState('');
  const [psStatusFilter, setPsStatusFilter] = useState<'all' | 'pending' | 'paid' | 'delivered' | 'failed'>('all');
  const [checkingOrderId, setCheckingOrderId] = useState<string | null>(null);
  const [selectedPsOrder, setSelectedPsOrder] = useState<ProdSellerOrder | null>(null);

  // ProdSeller quick direct order form
  const prodSellerProducts = useMemo(
    () => products.filter((p) => p.supplier === 'prodseller' && p.external_id),
    [products]
  );
  const [buyProductId, setBuyProductId] = useState('');
  const [buyQty, setBuyQty] = useState(1);
  const [buyEmail, setBuyEmail] = useState('');
  const [buySubmitting, setBuySubmitting] = useState(false);
  const [buyResult, setBuyResult] = useState<ProdSellerOrder | null>(null);

  const selectedQuickProduct = useMemo(
    () => prodSellerProducts.find((p) => p.external_id === buyProductId) || null,
    [prodSellerProducts, buyProductId]
  );

  const psSupplier = useMemo(
    () => adminSuppliers.find((s) => s.id === 'prodseller') || null,
    [adminSuppliers]
  );

  const loadPsOrders = useCallback(async () => {
    if (!psSupplier?.configured) {
      setPsOrders([]);
      setPsOrdersError('');
      return;
    }
    setPsOrdersLoading(true);
    setPsOrdersError('');
    try {
      const res = await apiClient.adminGetProdSellerOrders({
        limit: 30,
        status: psStatusFilter === 'all' ? undefined : psStatusFilter,
      });
      setPsOrders(Array.isArray(res.orders) ? res.orders : []);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not fetch ProdSeller orders.';
      setPsOrdersError(msg);
    } finally {
      setPsOrdersLoading(false);
    }
  }, [psSupplier?.configured, psStatusFilter]);

  useEffect(() => {
    void loadPsOrders();
  }, [loadPsOrders]);

  const handleRefreshAll = async () => {
    await Promise.all([refreshSuppliers(), refreshProducts(), refreshBalance(), refreshHealth()]);
    if (psSupplier?.configured) {
      await loadPsOrders();
    }
    pushToast({ tone: 'info', title: 'Supplier balances & catalogs refreshed' });
  };

  const handleTestSupplier = async (id: 'shopbot' | 'prodseller') => {
    setTestingId(id);
    try {
      if (id === 'shopbot') {
        const res = await apiClient.adminTestConnection();
        const ok = Boolean(res.auth?.ok);
        const text = ok
          ? `${res.latencyMs} ms · ${res.auth.productCount ?? 0} products loaded`
          : res.auth?.error || 'Check SHOP_BOT_API_KEY in Settings → Secrets.';
        setTestMessages((prev) => ({ ...prev, shopbot: { ok, text } }));
        pushToast({
          tone: ok ? 'success' : 'warning',
          title: ok ? 'Shop Bot connected' : 'Shop Bot needs attention',
          detail: text,
        });
      } else {
        const res = await apiClient.adminTestProdSeller();
        const ok = Boolean(res.ok);
        const text = ok
          ? `${res.latencyMs} ms · ${res.productCount ?? 0} products · ${formatUsdt(res.balanceUsdt ?? 0, 2)}${res.membership ? ` (${res.membership})` : ''}`
          : res.error || 'Add PRODSELLER_API_KEY in Settings → Secrets.';
        setTestMessages((prev) => ({ ...prev, prodseller: { ok, text } }));
        pushToast({
          tone: ok ? 'success' : 'warning',
          title: ok ? 'ProdSeller connected' : 'ProdSeller needs attention',
          detail: text,
        });
      }
      await Promise.all([refreshSuppliers(), refreshProducts()]);
      await logActivity('admin.supplier_test', `Tested ${id} upstream connection`, 'admin');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Connection test failed.';
      setTestMessages((prev) => ({ ...prev, [id]: { ok: false, text: msg } }));
      pushToast({ tone: 'error', title: 'Connection test failed', detail: msg });
    } finally {
      setTestingId(null);
    }
  };

  const handleCheckPsOrder = async (orderId: string) => {
    setCheckingOrderId(orderId);
    try {
      const detail = await apiClient.adminGetProdSellerOrder(orderId);
      setSelectedPsOrder(detail);
      setPsOrders((prev) =>
        prev.map((o) => (o.orderId === orderId ? { ...o, ...detail } : o))
      );
      pushToast({ tone: 'success', title: `Order ${orderId.slice(-8)} synced`, detail: `Status: ${detail.status}` });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not check order',
        detail: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setCheckingOrderId(null);
    }
  };

  const handleQuickBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = buyProductId.trim();
    if (!trimmedId) {
      pushToast({ tone: 'warning', title: 'Enter or select a ProdSeller product ID' });
      return;
    }
    const qty = Math.max(1, Math.min(100, Math.floor(Number(buyQty) || 1)));
    const emails = buyEmail
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (selectedQuickProduct?.requires_email_activation && emails.length === 0) {
      pushToast({ tone: 'warning', title: 'Activation email required for this product' });
      return;
    }

    setBuySubmitting(true);
    setBuyResult(null);
    try {
      const res = await apiClient.adminProdSellerBuy({
        productId: trimmedId,
        quantity: qty,
        email: emails.length === 1 ? emails[0] : undefined,
        emails: emails.length > 1 ? emails : undefined,
      });
      setBuyResult(res);
      setBuyEmail('');
      await Promise.all([refreshSuppliers(), loadPsOrders()]);
      await logActivity(
        'admin.prodseller_buy',
        `Direct ProdSeller order ${res.orderId || trimmedId} x${qty} (${res.status})`,
        'admin'
      );
      pushToast({
        tone: 'success',
        title: `Direct order ${res.status}`,
        detail: res.orderId ? `Order ID: ${res.orderId}` : undefined,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'ProdSeller order failed',
        detail: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setBuySubmitting(false);
    }
  };

  const formatDeliveredList = (order: ProdSellerOrder): string[] => {
    const items: string[] = [];
    if (Array.isArray(order.deliveredKeys)) {
      for (const k of order.deliveredKeys) if (k) items.push(String(k));
    }
    if (order.deliveredKey && !items.includes(String(order.deliveredKey))) {
      items.push(String(order.deliveredKey));
    }
    return items;
  };

  return (
    <div className="space-y-6">
      {/* Combined balance banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Layers className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            Combined reseller balance (admin only)
          </div>
          <p className="font-mono text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatUsdt(adminTotalSupplierBalanceUsdt, 2)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Products from all connected suppliers merge automatically in the client storefront. Clients never see supplier names, wholesale costs, or these balances.
          </p>
        </div>
        <button
          type="button"
          disabled={adminSuppliersLoading}
          onClick={() => void handleRefreshAll()}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${adminSuppliersLoading ? 'animate-spin' : ''}`} />
          Refresh all suppliers
        </button>
      </div>

      {/* Supplier Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {adminSuppliers.map((sup) => {
          const testMsg = testMessages[sup.id];
          return (
            <div
              key={sup.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {sup.name}
                    </h2>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 break-all">
                      {sup.baseUrl}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                      sup.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : sup.configured
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {sup.ok ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Connected
                      </>
                    ) : sup.configured ? (
                      <>
                        <ShieldAlert className="h-4 w-4" /> Error
                      </>
                    ) : (
                      <>
                        <KeyRound className="h-4 w-4" /> Needs secret
                      </>
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Reseller balance</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                      {sup.configured ? formatUsdt(sup.balanceUsdt, 2) : '—'}
                    </p>
                    {sup.balanceVnd !== undefined && sup.configured && (
                      <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {formatVnd(sup.balanceVnd)}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Synced products</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                      {sup.productCount}
                    </p>
                    {(sup.username || sup.membership) && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {[sup.username, sup.membership].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                {(sup.error || testMsg) && (
                  <p
                    className={`text-xs leading-relaxed rounded-lg px-3 py-2 border ${
                      testMsg?.ok
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {testMsg ? testMsg.text : sup.error}
                  </p>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Secret: <span className="font-mono text-slate-700 dark:text-slate-300">{sup.envKey}</span>
                </p>
                <button
                  type="button"
                  disabled={testingId === sup.id}
                  onClick={() => void handleTestSupplier(sup.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-500 px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingId === sup.id ? 'animate-spin' : ''}`} />
                  Test connection
                </button>
              </div>
            </div>
          );
        })}

        {adminSuppliers.length === 0 && (
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
            {adminSuppliersLoading ? 'Loading supplier status…' : 'Click “Refresh all suppliers” to load supplier balances.'}
          </div>
        )}
      </div>

      {/* ProdSeller Direct Quick Order & Order History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Quick Order */}
        <form
          onSubmit={(e) => void handleQuickBuy(e)}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <ShoppingCart className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h3 className="font-display text-base font-semibold">ProdSeller direct order</h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Purchase directly from your ProdSeller reseller balance without charging a client wallet.
          </p>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Product
            </label>
            {prodSellerProducts.length > 0 ? (
              <select
                value={buyProductId}
                onChange={(e) => setBuyProductId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="">Select a ProdSeller product…</option>
                {prodSellerProducts.map((p) => (
                  <option key={p.external_id} value={p.external_id}>
                    {p.name} ({p.cost_usdt != null ? formatUsdt(Number(p.cost_usdt), 2) : '—'} wholesale)
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={buyProductId}
                onChange={(e) => setBuyProductId(e.target.value)}
                placeholder="ProdSeller product ID (Mongo ObjectId)"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-white"
              />
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Quantity
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={buyQty}
                onChange={(e) => setBuyQty(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Activation email{selectedQuickProduct?.requires_email_activation ? ' (required)' : ' (optional)'}
              </label>
              <input
                type="text"
                value={buyEmail}
                onChange={(e) => setBuyEmail(e.target.value)}
                placeholder="user@example.com"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={buySubmitting || !psSupplier?.configured}
            className="w-full rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2.5 text-xs font-medium text-white cursor-pointer disabled:opacity-60"
          >
            {!psSupplier?.configured
              ? 'Add PRODSELLER_API_KEY in Settings → Secrets'
              : buySubmitting
                ? 'Placing order…'
                : 'Buy from ProdSeller balance'}
          </button>

          {buyResult && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {buyResult.orderId}
                </span>
                <StatusText status={buyResult.status} />
              </div>
              {formatDeliveredList(buyResult).length > 0 && (
                <pre className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2 font-mono text-[11px] whitespace-pre-wrap break-all text-slate-900 dark:text-slate-100">
                  {formatDeliveredList(buyResult).join('\n')}
                </pre>
              )}
              {Array.isArray(buyResult.activationInstructions) && buyResult.activationInstructions.length > 0 && (
                <ul className="list-disc list-inside text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5">
                  {buyResult.activationInstructions.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>

        {/* Order History */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              ProdSeller order history ({psOrders.length})
            </h3>
            <div className="flex items-center gap-2">
              <select
                value={psStatusFilter}
                onChange={(e) => setPsStatusFilter(e.target.value as typeof psStatusFilter)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="paid">Paid (activating)</option>
                <option value="delivered">Delivered</option>
                <option value="failed">Failed</option>
              </select>
              <button
                type="button"
                disabled={psOrdersLoading || !psSupplier?.configured}
                onClick={() => void loadPsOrders()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${psOrdersLoading ? 'animate-spin' : ''}`} />
                Sync
              </button>
            </div>
          </div>

          {!psSupplier?.configured ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Add <span className="font-mono text-slate-700 dark:text-slate-300">PRODSELLER_API_KEY</span> in{' '}
              <span className="font-medium text-slate-700 dark:text-slate-300">Settings → Secrets</span> to view live ProdSeller orders and keys.
            </div>
          ) : psOrdersError ? (
            <div className="p-6 text-xs text-amber-700 dark:text-amber-400">{psOrdersError}</div>
          ) : (
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-5">Order ID</th>
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-5 text-right">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                  {psOrders.map((o) => (
                    <tr key={o.orderId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {o.orderId.slice(-10)}
                      </td>
                      <td className="py-3 px-3 text-slate-900 dark:text-white max-w-[200px] truncate">
                        {o.product?.name || o.product?.id || '—'}
                        {o.quantity ? ` ×${o.quantity}` : ''}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {o.amount != null ? formatUsdt(Number(o.amount), 2) : '—'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusText status={o.status} />
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={checkingOrderId === o.orderId}
                          onClick={() => void handleCheckPsOrder(o.orderId)}
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {checkingOrderId === o.orderId ? 'Checking…' : 'Check'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {psOrders.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        {psOrdersLoading ? 'Loading ProdSeller orders…' : 'No ProdSeller orders found.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {selectedPsOrder && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-slate-900 dark:text-white">
                  Order <span className="font-mono">{selectedPsOrder.orderId}</span> · <StatusText status={selectedPsOrder.status} />
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedPsOrder(null)}
                  className="text-[11px] text-slate-500 hover:underline cursor-pointer"
                >
                  Close
                </button>
              </div>
              {formatDeliveredList(selectedPsOrder).length > 0 ? (
                <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 font-mono text-[11px] whitespace-pre-wrap break-all text-slate-900 dark:text-slate-100">
                  {formatDeliveredList(selectedPsOrder).join('\n')}
                </pre>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">No delivered keys on this order yet.</p>
              )}
              {Array.isArray(selectedPsOrder.activationInstructions) && selectedPsOrder.activationInstructions.length > 0 && (
                <ul className="list-disc list-inside text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                  {selectedPsOrder.activationInstructions.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AdminOrdersTab() {
  const {
    allUsers,
    allOrders,
    allDeposits,
    adminOrderMetrics,
    adminRefundOrder,
    syncResellerLedger,
    logActivity,
    pushToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderRecord['status']>('all');
  const [syncingLedger, setSyncingLedger] = useState(false);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const userMap = useMemo(() => {
    const map = new Map<string, (typeof allUsers)[number]>();
    for (const u of allUsers) map.set(u.uid, u);
    return map;
  }, [allUsers]);

  const metricByOrderId = useMemo(() => {
    const map = new Map<string, (typeof adminOrderMetrics)[number]>();
    for (const m of adminOrderMetrics) map.set(m.orderId, m);
    return map;
  }, [adminOrderMetrics]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      const clientName = userMap.get(o.ownerId)?.displayName || '';
      return (
        o.referenceId.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.ownerId.toLowerCase().includes(q) ||
        clientName.toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q)
      );
    });
  }, [allOrders, search, statusFilter, userMap]);

  const handleSyncLedger = async () => {
    setSyncingLedger(true);
    try {
      const count = await syncResellerLedger();
      pushToast({
        tone: count > 0 ? 'success' : 'info',
        title: count > 0 ? `Synced ${count} new order metric${count === 1 ? '' : 's'}` : 'Ledger already up to date',
      });
    } finally {
      setSyncingLedger(false);
    }
  };

  const handleRefund = async (order: OrderRecord) => {
    if (!order.id) return;
    setRefundingId(order.id);
    try {
      await adminRefundOrder(order, 'Refund issued by admin');
      pushToast({ tone: 'success', title: 'Order refunded to client wallet' });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Refund failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRefundingId(null);
    }
  };

  const updateOrder = async (orderId: string, status: OrderRecord['status']) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status,
        updatedAt: serverTimestamp(),
      });
      await logActivity('admin.order_status', `Updated order ${orderId} → ${status}`, 'admin');
      pushToast({ tone: 'success', title: `Order marked ${status}` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const updateDeposit = async (depositId: string, status: DepositRecord['status']) => {
    try {
      await updateDoc(doc(db, 'deposits', depositId), {
        status,
        updatedAt: serverTimestamp(),
      });
      await logActivity('admin.deposit_status', `Updated deposit ${depositId} → ${status}`, 'admin');
      pushToast({ tone: 'success', title: `Deposit marked ${status}` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `deposits/${depositId}`);
    }
  };

  const totalProfitCents = adminOrderMetrics.reduce((sum, m) => sum + Number(m.profitCents || 0), 0);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              All client orders ({filteredOrders.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Net profit recorded: <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">{formatCents(totalProfitCents)}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search client, ref, item..."
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="processing">Processing</option>
              <option value="done">Done</option>
              <option value="failed">Failed</option>
              <option value="needs_check">Needs check</option>
              <option value="refunded">Refunded</option>
            </select>
            <button
              type="button"
              disabled={syncingLedger}
              onClick={() => void handleSyncLedger()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingLedger ? 'animate-spin' : ''}`} />
              Sync ledger
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Client / Ref</th>
                <th className="py-2.5 px-3">Product</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3 text-right">Profit</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {filteredOrders.map((o) => {
                const metric = o.id ? metricByOrderId.get(o.id) : undefined;
                const client = userMap.get(o.ownerId);
                const canRefund = !o.refunded && (o.paymentSource === 'wallet' || (o.sellingPriceCents ?? 0) > 0);
                const isOpen = expandedId === o.id;
                return (
                  <tr key={o.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-5 whitespace-nowrap">
                      <p className="font-medium text-slate-900 dark:text-white">
                        {client?.displayName || o.ownerId.slice(0, 10)}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {o.referenceId}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300 max-w-xs">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : o.id || null)}
                        className="text-left hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
                      >
                        <span className="font-medium text-slate-900 dark:text-white">{o.title}</span>
                        {o.quantity > 1 && <span className="ml-1 text-slate-500">×{o.quantity}</span>}
                        {metric?.refundStatus === 'owed' && !o.refunded && (
                          <span className="ml-2 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            (Refund owed)
                          </span>
                        )}
                      </button>
                      {isOpen && (
                        <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 space-y-1.5 text-[11px]">
                          {o.note && <p className="text-slate-600 dark:text-slate-400">{o.note}</p>}
                          {o.supplierOrderId && (
                            <p className="font-mono text-slate-500">Supplier order: {o.supplierOrderId}</p>
                          )}
                          {Array.isArray(o.items) && o.items.length > 0 ? (
                            <pre className="font-mono text-[11px] whitespace-pre-wrap break-all text-slate-900 dark:text-slate-100">
                              {o.items.join('\n')}
                            </pre>
                          ) : (
                            <p className="text-slate-500">No delivered credentials attached.</p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {o.sellingPriceCents != null
                        ? formatCents(o.sellingPriceCents)
                        : formatMoney(o.totalPrice, o.currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400 whitespace-nowrap">
                      {metric ? formatCents(metric.profitCents) : '—'}
                    </td>
                    <td className="py-3 px-3 font-medium whitespace-nowrap">
                      <StatusText status={o.status} />
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap space-x-2">
                      {canRefund && o.id && (
                        <button
                          type="button"
                          disabled={refundingId === o.id}
                          onClick={() => void handleRefund(o)}
                          className="rounded-md border border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/40 px-2 py-1 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 cursor-pointer disabled:opacity-60"
                        >
                          {refundingId === o.id ? 'Refunding…' : 'Refund'}
                        </button>
                      )}
                      <select
                        value={o.status}
                        onChange={(e) => o.id && void updateOrder(o.id, e.target.value as OrderRecord['status'])}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <option value="pending">pending</option>
                        <option value="processing">processing</option>
                        <option value="done">done</option>
                        <option value="failed">failed</option>
                        <option value="needs_check">needs_check</option>
                        <option value="needs_check_alerted">needs_check_alerted</option>
                        <option value="refunded">refunded</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    No matching orders found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {allDeposits.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              All supplier deposits ({allDeposits.length})
            </h2>
          </div>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-6">Payment code</th>
                <th className="py-2.5 px-4 text-right">Exact USDT</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-6 text-right">Override</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {allDeposits.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 px-6 font-mono text-slate-900 dark:text-white whitespace-nowrap">
                    {d.paymentCode}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                    {d.exactAmountUsdt} USDT
                  </td>
                  <td className="py-3 px-4 font-medium whitespace-nowrap">
                    <StatusText status={d.status} />
                  </td>
                  <td className="py-3 px-6 text-right whitespace-nowrap">
                    <select
                      value={d.status}
                      onChange={(e) => d.id && void updateDeposit(d.id, e.target.value as DepositRecord['status'])}
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <option value="pending">pending</option>
                      <option value="confirmed">confirmed</option>
                      <option value="expired">expired</option>
                      <option value="failed">failed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
