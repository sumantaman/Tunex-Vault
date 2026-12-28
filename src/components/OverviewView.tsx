import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Landmark,
  LifeBuoy,
  Package,
  RefreshCw,
  Save,
  ShoppingBag,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { apiClient, formatCents, formatMoney, formatNpr, formatUsdt } from '../lib/api';
import { ApiKeyNotice } from './ApiKeyNotice';
import type { NavSection } from '../types';

export function OverviewView({ onNavigate }: { onNavigate: (section: NavSection) => void }) {
  const {
    user,
    isAdmin,
    config,
    balance,
    balanceLoading,
    refreshBalance,
    products,
    refreshProducts,
    refreshRate,
    nprRate,
    refreshNprRate,
    myWallet,
    myOrders,
    myTickets,
    allUsers,
    allWallets,
    allOrders,
    allTickets,
    adminOrderMetrics,
    adminSuppliers,
    adminTotalSupplierBalanceUsdt,
    refreshSuppliers,
    displayCurrency,
    pushToast,
  } = useApp();

  const [usdtInput, setUsdtInput] = useState('10');
  const [refreshing, setRefreshing] = useState(false);
  const [markupUsd, setMarkupUsd] = useState(String(config.markupUsd ?? 0));
  const [markupPercent, setMarkupPercent] = useState(String(config.markupPercent ?? 0));
  const [savingMarkup, setSavingMarkup] = useState(false);

  useEffect(() => {
    setMarkupUsd(String(config.markupUsd ?? 0));
    setMarkupPercent(String(config.markupPercent ?? 0));
  }, [config.markupUsd, config.markupPercent]);

  const parsedUsdt = Math.max(0, Number(usdtInput) || 0);
  const convertedNpr = parsedUsdt * nprRate;

  const completedOrders = isAdmin
    ? allOrders.filter((o) => o.status === 'done').length
    : myOrders.filter((o) => o.status === 'done').length;
  const activeOrdersList = isAdmin ? allOrders : myOrders;
  const pendingOrdersCount = allOrders.filter(
    (o) => o.status === 'pending' || o.status === 'processing' || o.status === 'needs_check'
  ).length;
  const openTicketsList = allTickets.filter((t) => t.status === 'open' || t.status === 'in_progress');
  const openTickets = isAdmin
    ? openTicketsList.length
    : myTickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
  const clientLiabilitiesCents = allWallets.reduce((sum, w) => sum + Number(w.balanceCents || 0), 0);
  const totalProfitCents = adminOrderMetrics.reduce((sum, m) => sum + Number(m.profitCents || 0), 0);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    await Promise.all([
      refreshRate(),
      refreshNprRate(),
      refreshProducts(),
      ...(isAdmin ? [refreshBalance(), refreshSuppliers()] : []),
    ]);
    setRefreshing(false);
  };

  const handleQuickMarkup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    setSavingMarkup(true);
    try {
      const flat = Math.min(10_000, Math.max(0, Number(markupUsd) || 0));
      const pct = Math.min(500, Math.max(0, Number(markupPercent) || 0));
      await apiClient.adminSetPricing(flat, pct);
      await setDoc(
        doc(db, 'platformSettings', 'config'),
        {
          storeName: config.storeName,
          announcement: config.announcement,
          announcementActive: config.announcementActive,
          maintenanceMode: config.maintenanceMode,
          defaultCurrency: config.defaultCurrency,
          cachedUsdtVndRate: config.cachedUsdtVndRate || 25973,
          markupUsd: flat,
          markupPercent: pct,
          supportContact: config.supportContact,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        },
        { merge: true }
      );
      await refreshProducts();
      pushToast({
        tone: 'success',
        title: 'Store markup updated',
        detail: `Now applying +$${flat.toFixed(2)} flat & +${pct}% across live products.`,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not update markup',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingMarkup(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isAdmin
              ? 'Live supplier wallet balances, client wallet liabilities, and order activity.'
              : 'Your prepaid USD wallet balance, live product catalog, and order vault.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRefreshAll()}
          disabled={refreshing}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh live data
        </button>
      </div>

      {isAdmin && <ApiKeyNotice />}

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {isAdmin ? (
          <div className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Combined reseller balance</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
              {balanceLoading ? '—' : adminSuppliers.length > 0 ? formatUsdt(adminTotalSupplierBalanceUsdt, 2) : balance ? formatUsdt(balance.balance_usdt, 2) : '—'}
            </p>
            {adminSuppliers.length > 0 && (
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {adminSuppliers.map((s) => `${s.name}: ${s.configured ? `$${s.balanceUsdt.toFixed(2)}` : '—'}`).join(' · ')}
              </p>
            )}
            <button
              type="button"
              onClick={() => onNavigate('supplier')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Deposit BEP20 <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">My wallet balance</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {formatCents(myWallet?.balanceCents ?? 0)}
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              ≈ {formatNpr(((myWallet?.balanceCents ?? 0) / 100) * nprRate)}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              View ledger <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        )}

        {isAdmin ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Client wallets held</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {formatCents(clientLiabilitiesCents)}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Manage {allUsers.length} wallet{allUsers.length === 1 ? '' : 's'} <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total spent</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {formatCents(myWallet?.totalSpentCents ?? 0)}
            </p>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatCents(myWallet?.totalRefundedCents ?? 0)} refunded
            </p>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isAdmin ? 'All client orders' : 'Completed orders'}
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {isAdmin ? allOrders.length : completedOrders}
          </p>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer tabular-nums"
            >
              {pendingOrdersCount > 0 ? `${pendingOrdersCount} pending · ` : ''}{completedOrders} done <ArrowRight className="h-3 w-3" />
            </button>
          ) : (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {myOrders.length} total in vault
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isAdmin ? 'Net reseller profit' : 'Active catalog'}
          </p>
          <p className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${isAdmin ? 'text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-white'}`}>
            {isAdmin ? formatCents(totalProfitCents) : products.length > 0 ? products.length : '—'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('support')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer tabular-nums"
          >
            {openTickets} open ticket{openTickets === 1 ? '' : 's'} <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Quick Actions + Live Converter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Quick actions
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isAdmin ? 'Jump to client operations or supplier tools.' : 'Everything you need to buy and manage deliveries.'}
          </p>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('catalog')}
              className="flex items-start gap-3.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
            >
              <ShoppingBag className="h-5 w-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Browse catalog</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Instant automated delivery paid from your USD wallet.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="flex items-start gap-3.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
            >
              <Wallet className="h-5 w-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">My wallet</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  View top-ups, purchase deductions, and refunds.
                </p>
              </div>
            </button>

            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('supplier')}
                  className="flex items-start gap-3.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <Landmark className="h-5 w-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Supplier wallet</p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Top up your master BEP20 float for automated fulfillment.
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('buff')}
                  className="flex items-start gap-3.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <Sparkles className="h-5 w-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Buff Muse AI</p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Validate pricing and top up invite codes in batch.
                    </p>
                  </div>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="flex items-start gap-3.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <Package className="h-5 w-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Orders &amp; vault</p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Retrieve delivered keys, accounts, and receipts anytime.
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('support')}
                  className="flex items-start gap-3.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <LifeBuoy className="h-5 w-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Support desk</p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Request a wallet top-up or get help with an order.
                    </p>
                  </div>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                USD ↔ NPR converter
              </h2>
              <ArrowLeftRight className="h-4 w-4 text-slate-400" />
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              1 USD = {formatNpr(nprRate, 2)}
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Amount in USD
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={usdtInput}
                  onChange={(e) => setUsdtInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600"
                />
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Estimated NPR equivalent</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                  {formatNpr(convertedNpr)}
                </p>
              </div>
            </div>
          </div>

          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
            Active display currency:{' '}
            <span className="font-mono uppercase font-medium text-slate-700 dark:text-slate-300">
              {displayCurrency === 'npr' ? 'NPR' : 'USD'}
            </span>
          </p>
        </div>
      </div>

      {/* Admin Quick Pricing & Open Tickets Strip */}
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleQuickMarkup(e)}
            className="lg:col-span-5 rounded-xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Quick global pricing markup
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Updates retail prices across all {products.length} merged products immediately.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Flat markup ($ USD)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step="0.5"
                  value={markupUsd}
                  onChange={(e) => setMarkupUsd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Percent markup (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step="0.5"
                  value={markupPercent}
                  onChange={(e) => setMarkupPercent(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingMarkup}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 px-4 py-2 text-xs font-medium text-white cursor-pointer disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {savingMarkup ? 'Updating prices…' : 'Save & update storefront'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Open support tickets ({openTicketsList.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('support')}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Reply directly
              </button>
            </div>
            {openTicketsList.length === 0 ? (
              <p className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                All caught up — no open client tickets.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {openTicketsList.slice(0, 4).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onNavigate('support')}
                    className="w-full px-6 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{t.subject}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate capitalize">
                        {t.category} · {t.message}
                      </p>
                    </div>
                    <span className="text-xs font-medium shrink-0">
                      <StatusText status={t.status} />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recent Orders */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {isAdmin ? `Recent client orders (${allOrders.length})` : 'Recent orders'}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {isAdmin ? 'Manage all' : 'View all'}
          </button>
        </div>

        {activeOrdersList.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No orders recorded yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Purchases from the catalog appear here instantly with delivered credentials.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-6">Reference</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Item</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                {activeOrdersList.slice(0, 6).map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-mono text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {order.referenceId}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 capitalize whitespace-nowrap">
                      {order.kind}
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-900 dark:text-slate-100 max-w-xs truncate">
                      {order.title}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {order.sellingPriceCents != null
                        ? formatCents(order.sellingPriceCents)
                        : formatMoney(order.totalPrice, order.currency)}
                    </td>
                    <td className="py-3 px-6 text-xs font-medium whitespace-nowrap">
                      <StatusText status={order.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusText({ status }: { status: string }) {
  const s = status.toLowerCase();
  const color =
    s === 'done' || s === 'confirmed' || s === 'resolved' || s === 'delivered'
      ? 'text-emerald-700 dark:text-emerald-400'
      : s === 'pending' || s === 'processing' || s === 'open' || s === 'in_progress' || s === 'paid'
        ? 'text-amber-700 dark:text-amber-400'
        : s === 'refunded'
          ? 'text-teal-700 dark:text-teal-400'
          : s === 'needs_check' || s === 'needs_check_alerted'
            ? 'text-orange-700 dark:text-orange-400'
            : s === 'closed' || s === 'cancelled'
              ? 'text-slate-500 dark:text-slate-400'
              : 'text-red-700 dark:text-red-400';
  return <span className={`${color} capitalize`}>{status.replace(/_/g, ' ')}</span>;
}
