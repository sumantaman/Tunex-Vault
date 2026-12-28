import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Download, RefreshCw, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiClient, formatCents, formatMoney, formatUsd } from '../lib/api';
import { AdminOrdersTab } from './AdminResellerTabs';
import { ApiKeyNotice } from './ApiKeyNotice';
import { StatusText } from './OverviewView';

export function OrdersView() {
  const { allOrders, myOrders, isAdmin, updateOrderStatus, pushToast } = useApp();
  const [tab, setTab] = useState<'all_clients' | 'synced' | 'upstream'>(isAdmin ? 'all_clients' : 'synced');
  const [didInitAdminTab, setDidInitAdminTab] = useState(isAdmin);
  useEffect(() => {
    if (isAdmin && !didInitAdminTab) {
      setTab('all_clients');
      setDidInitAdminTab(true);
    }
  }, [isAdmin, didInitAdminTab]);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'product' | 'buff'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const checkOrderDelivery = async (orderId: string) => {
    setCheckingId(orderId);
    try {
      const res = await apiClient.clientSyncOrder(orderId);
      if (res.status === 'done') {
        await updateOrderStatus(orderId, 'done', {
          items: res.items,
          note: res.activationInstructions?.length
            ? `Delivered. ${res.activationInstructions.join(' | ')}`
            : 'Delivered.',
        });
        pushToast({ tone: 'success', title: 'Delivery ready', detail: 'Your order credentials are now available.' });
      } else if (res.status === 'failed') {
        await updateOrderStatus(orderId, 'failed', { note: 'Activation failed. Contact support for a refund.' });
        pushToast({ tone: 'error', title: 'Order failed', detail: 'Please contact support for a refund.' });
      } else {
        pushToast({ tone: 'info', title: 'Still processing', detail: 'Your order is awaiting activation. Check back shortly.' });
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not check delivery',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCheckingId(null);
    }
  };

  const [upstreamData, setUpstreamData] = useState<Array<Record<string, unknown>>>([]);
  const [upstreamRaw, setUpstreamRaw] = useState<Record<string, unknown> | null>(null);
  const [upstreamError, setUpstreamError] = useState<string | null>(null);
  const [upstreamLoading, setUpstreamLoading] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);

  const fetchUpstreamOrders = async () => {
    setUpstreamLoading(true);
    setUpstreamError(null);
    try {
      const res = await apiClient.orders();
      setUpstreamRaw(res);
      const list = Array.isArray(res)
        ? res
        : Array.isArray(res.orders)
          ? res.orders
          : Array.isArray(res.data)
            ? res.data
            : [];
      setUpstreamData(
        list.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
      );
    } catch (err) {
      setUpstreamData([]);
      setUpstreamError(err instanceof Error ? err.message : 'Unable to fetch upstream orders.');
    } finally {
      setUpstreamLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin && tab === 'upstream' && upstreamRaw === null) {
      void fetchUpstreamOrders();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, isAdmin]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return myOrders.filter((o) => {
      if (kindFilter !== 'all' && o.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        o.referenceId.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q)
      );
    });
  }, [myOrders, search, kindFilter]);

  const exportCsv = () => {
    const headers = ['Reference', 'Kind', 'Title', 'Quantity', 'Bonus', 'TotalItems', 'TotalPrice', 'Currency', 'Status'];
    const lines = filtered.map((o) =>
      [
        o.referenceId,
        o.kind,
        `"${o.title.replace(/"/g, '""')}"`,
        o.quantity,
        o.bonus,
        o.totalItems,
        o.totalPrice,
        o.currency,
        o.status,
      ].join(',')
    );
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tunex-orders-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyItems = async (id: string, items: string[]) => {
    await navigator.clipboard.writeText(items.join('\n'));
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Orders &amp; Delivery Vault
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isAdmin
              ? 'Access delivered credentials, Buff Token batch receipts, and live upstream order history.'
              : 'Access your delivered credentials, order receipts, and refund updates.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTab('all_clients')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === 'all_clients'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All client orders ({allOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('synced')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === 'synced'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                My orders ({myOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('upstream')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === 'upstream'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Upstream API
              </button>
            </div>
          )}
          {tab === 'synced' && filtered.length > 0 && (
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
          )}
        </div>
      </div>

      {isAdmin && <ApiKeyNotice compact />}

      {tab === 'all_clients' && isAdmin ? (
        <AdminOrdersTab />
      ) : tab === 'synced' ? (
        <>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by order reference, product, or status..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
              {(['all', 'product', 'buff'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    kindFilter === k
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {filtered.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No orders found
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {isAdmin
                    ? 'Orders placed from the catalog or Buff Muse AI desk appear here immediately.'
                    : 'Orders placed from the catalog appear here immediately with delivery details.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filtered.map((order) => {
                  const isOpen = expandedId === order.id;
                  return (
                    <div key={order.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : order.id || null)}
                        className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono text-slate-900 dark:text-slate-100 font-medium">
                              {order.referenceId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{order.kind}</span>
                            <span aria-hidden="true">·</span>
                            <StatusText status={order.status} />
                          </div>
                          <p className="mt-1 text-sm font-medium text-slate-900 dark:text-white truncate">
                            {order.title}
                          </p>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                            {order.sellingPriceCents != null
                              ? formatCents(order.sellingPriceCents)
                              : isAdmin
                                ? formatMoney(order.totalPrice, order.currency)
                                : formatUsd(order.totalPrice)}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-6 pb-5 pt-1 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800/70 space-y-3">
                          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                            <span>Qty: <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{order.quantity}</strong></span>
                            <span>Bonus: <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{order.bonus}</strong></span>
                            <span>Total items: <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{order.totalItems}</strong></span>
                            {order.refunded && order.refundedCents ? (
                              <span className="font-medium text-teal-700 dark:text-teal-400">
                                Refunded {formatCents(order.refundedCents)} to wallet
                              </span>
                            ) : null}
                            {order.note && <span>{order.note}</span>}
                            {order.status === 'processing' && order.id && order.supplierOrderId && (
                              <button
                                type="button"
                                disabled={checkingId === order.id}
                                onClick={() => void checkOrderDelivery(order.id!)}
                                className="inline-flex items-center gap-1 rounded-md border border-teal-200 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/40 px-2.5 py-1 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 cursor-pointer disabled:opacity-60"
                              >
                                <RefreshCw className={`h-3 w-3 ${checkingId === order.id ? 'animate-spin' : ''}`} />
                                {checkingId === order.id ? 'Checking…' : 'Check delivery'}
                              </button>
                            )}
                          </div>
                          {order.items && order.items.length > 0 && (
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                  Delivered items ({order.items.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void copyItems(order.id || '', order.items)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                >
                                  {copiedId === order.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                  {copiedId === order.id ? 'Copied' : 'Copy all'}
                                </button>
                              </div>
                              <pre className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all">
                                {order.items.join('\n')}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Direct response from <span className="font-mono text-xs">GET /api/orders</span>
            </p>
            <div className="flex items-center gap-3">
              {upstreamData.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRawJson((v) => !v)}
                  className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {showRawJson ? 'View table' : 'View JSON'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchUpstreamOrders()}
                disabled={upstreamLoading}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${upstreamLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>
          {upstreamLoading ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Loading upstream orders...
            </div>
          ) : upstreamError ? (
            <div className="p-6 text-xs text-red-700 dark:text-red-400">
              {upstreamError}
            </div>
          ) : upstreamData.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              No upstream orders returned yet. Place an order from the catalog or click Refresh to re-sync.
            </div>
          ) : showRawJson ? (
            <div className="p-6">
              <pre className="max-h-[480px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                {JSON.stringify(upstreamData, null, 2)}
              </pre>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-6">Order ID</th>
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-4 text-right">Qty</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                    <th className="py-2.5 px-6">Status / Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                  {upstreamData.map((row, idx) => {
                    const ref = String(row.order_group ?? row.order_code ?? row.id ?? `#${idx + 1}`);
                    const prod = String(row.product ?? row.product_name ?? row.name ?? 'Order item');
                    const qty = Number(row.quantity ?? row.total_items ?? 1);
                    const total = Number(row.total_price ?? row.amount ?? row.price ?? 0);
                    const cur = String(row.currency ?? 'vnd').toLowerCase() === 'usdt' ? 'usdt' : 'vnd';
                    const meta = String(row.status ?? row.created_at ?? 'completed');
                    return (
                      <tr key={`${ref}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-6 font-mono text-xs text-slate-900 dark:text-white whitespace-nowrap">
                          {ref}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 max-w-xs truncate">
                          {prod}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {Number.isFinite(qty) ? qty : 1}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {formatMoney(Number.isFinite(total) ? total : 0, cur)}
                        </td>
                        <td className="py-3 px-6 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          <StatusText status={meta} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
