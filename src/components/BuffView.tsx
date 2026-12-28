import { useEffect, useState } from 'react';
import { AlertTriangle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiClient, ApiError, formatUsdt, formatVnd } from '../lib/api';
import { ApiKeyNotice } from './ApiKeyNotice';
import { StatusText } from './OverviewView';
import type { BuffCheckResponse, BuffStatusLine, BuffStatusResponse, Currency } from '../types';

interface BuilderRow {
  id: string;
  code: string;
  qty: string;
}

export function BuffView() {
  const {
    currency,
    profile,
    config,
    refreshBalance,
    recordOrder,
    updateOrderStatus,
    logActivity,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<'builder' | 'raw'>('builder');
  const [rows, setRows] = useState<BuilderRow[]>([{ id: '1', code: '', qty: '20' }]);
  const [rawText, setRawText] = useState('');
  const [payCurrency, setPayCurrency] = useState<Currency>(currency);

  const [checking, setChecking] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [quote, setQuote] = useState<BuffCheckResponse | null>(null);
  const [buffError, setBuffError] = useState<string | null>(null);
  const [warning202, setWarning202] = useState<string | null>(null);

  const [batchLookupId, setBatchLookupId] = useState('');
  const [activeBatch, setActiveBatch] = useState<(BuffStatusResponse & { docId?: string | null }) | null>(null);
  const [polling, setPolling] = useState(false);

  const [history, setHistory] = useState<BuffStatusLine[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const buildOrdersText = () => {
    if (mode === 'raw') return rawText.trim();
    return rows
      .filter((r) => r.code.trim())
      .map((r) => `${r.code.trim()} ${r.qty.trim()}`)
      .join('\n');
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await apiClient.buffOrders(100);
      setHistory(Array.isArray(res.orders) ? res.orders : []);
    } catch {
      // ignore if API key not configured
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const checkBatch = async (batchId: string, docId?: string | null) => {
    if (!batchId.trim()) return;
    try {
      const res = await apiClient.buffStatus(batchId.trim());
      setActiveBatch({ ...res, docId });
      if (res.is_done) {
        setPolling(false);
        const hasFail = res.orders.some((o) => o.status === 'failed');
        const hasNeedsCheck = res.orders.some(
          (o) => o.status === 'needs_check' || o.status === 'needs_check_alerted'
        );
        const finalStatus = hasNeedsCheck ? 'needs_check' : hasFail ? 'failed' : 'done';
        if (docId) {
          await updateOrderStatus(docId, finalStatus);
        }
        await loadHistory();
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to fetch batch status.';
      pushToast({ tone: 'error', title: 'Batch status failed', detail: msg });
      setPolling(false);
    }
  };

  useEffect(() => {
    if (!polling || !activeBatch || activeBatch.is_done) return;
    const t = window.setInterval(() => {
      void checkBatch(activeBatch.batch_id, activeBatch.docId);
    }, 5000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polling, activeBatch]);

  const handlePriceCheck = async () => {
    const text = buildOrdersText();
    if (!text) {
      setBuffError('Enter at least one INVITE_CODE and quantity (1–30).');
      return;
    }
    setChecking(true);
    setBuffError(null);
    setWarning202(null);
    try {
      const res = await apiClient.buffCheck(text);
      setQuote(res);
      pushToast({
        tone: res.fundable ? 'success' : 'warning',
        title: res.fundable ? 'Quote ready (no charge)' : 'Temporarily unfundable',
        detail: res.fundable
          ? `${formatVnd(res.sell_price_vnd)} / ${formatUsdt(res.sell_price_usdt)}`
          : 'The service cannot process this batch right now. Retry shortly.',
      });
    } catch (err) {
      setQuote(null);
      setBuffError(err instanceof ApiError ? err.message : 'Failed to price batch.');
    } finally {
      setChecking(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (profile?.suspended) {
      setBuffError('Purchasing is temporarily disabled for your account.');
      return;
    }
    if (config.maintenanceMode) {
      setBuffError('Platform is in maintenance mode.');
      return;
    }
    const text = buildOrdersText();
    if (!text) {
      setBuffError('Enter at least one INVITE_CODE and quantity (1–30).');
      return;
    }
    setOrdering(true);
    setBuffError(null);
    setWarning202(null);
    try {
      const res = await apiClient.buffOrder(text, payCurrency);
      const is202 = res.__httpStatus === 202;
      const batchId = res.batch_id;
      const totalPrice = payCurrency === 'vnd' ? res.sell_price_vnd : res.sell_price_usdt;

      const docId = await recordOrder({
        kind: 'buff',
        referenceId: batchId,
        title: `Muse AI Buff (${(res.orders || []).length} line${(res.orders || []).length === 1 ? '' : 's'})`,
        quantity: (res.orders || []).reduce((sum, o) => sum + Number(o.quantity_b || 0), 0),
        bonus: 0,
        totalItems: (res.orders || []).length,
        totalPrice: Number(totalPrice || 0),
        currency: payCurrency,
        status: is202 ? 'needs_check' : 'pending',
        items: (res.orders || []).map((o) => `${o.invite_code} (${o.quantity_b}B) — ${o.order_code}`),
        note: is202 ? 'HTTP 202: outcome needs check — do not retry this batch.' : '',
      });

      if (is202) {
        setWarning202(
          `Your wallet was charged for batch ${batchId}, but confirmation timed out. Do NOT retry this exact order — track its status below.`
        );
        pushToast({
          tone: 'warning',
          title: 'Batch needs check (HTTP 202)',
          detail: `Do not retry batch ${batchId}. Monitoring status now.`,
        });
      } else {
        pushToast({
          tone: 'success',
          title: 'Buff order submitted',
          detail: `Batch ${batchId} is now processing.`,
        });
      }

      setBatchLookupId(batchId);
      setActiveBatch({
        success: true,
        batch_id: batchId,
        orders: (res.orders || []).map((o) => ({
          invite_code: o.invite_code,
          quantity_b: o.quantity_b,
          sell_price_vnd: o.sell_price_vnd,
          sell_price_usdt: res.sell_price_usdt,
          currency: payCurrency,
          status: is202 ? 'needs_check' : 'pending',
          order_code: o.order_code,
        })),
        is_done: false,
        docId,
      });
      setPolling(true);
      await logActivity('buff.order', `Submitted Buff batch ${batchId} (${payCurrency.toUpperCase()})`, 'buff');
      await refreshBalance();
      await loadHistory();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to submit Buff order.';
      setBuffError(msg);
      pushToast({ tone: 'error', title: 'Buff order failed', detail: msg });
    } finally {
      setOrdering(false);
    }
  };

  const addRow = () => {
    setRows((prev) => [...prev, { id: String(Date.now()), code: '', qty: '20' }]);
  };

  const updateRow = (id: string, field: 'code' | 'qty', value: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Buff Token Muse AI
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Price invite code batches without charge, submit via wallet balance, and poll live completion (1–30B tokens per code).
        </p>
      </div>

      <ApiKeyNotice />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Composer */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Batch composer
            </h2>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode('builder')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  mode === 'builder'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Row builder
              </button>
              <button
                type="button"
                onClick={() => setMode('raw')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  mode === 'raw'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Raw text
              </button>
            </div>
          </div>

          {mode === 'builder' ? (
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div key={row.id} className="flex items-center gap-2.5">
                  <input
                    type="text"
                    value={row.code}
                    onChange={(e) => updateRow(row.id, 'code', e.target.value)}
                    placeholder="Invite code (e.g. ABBADJ)"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={row.qty}
                    onChange={(e) => updateRow(row.id, 'qty', e.target.value)}
                    placeholder="Qty (B)"
                    className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => removeRow(row.id)}
                    className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    aria-label="Remove row"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer pt-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add invite code
              </button>
            </div>
          ) : (
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                One <span className="font-mono">INVITE_CODE QUANTITY</span> per line (1–30 per code)
              </label>
              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'ABBADJ 20\nABCDGD 15'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </div>
          )}

          {buffError && (
            <p className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-400">
              {buffError}
            </p>
          )}

          {warning202 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{warning202}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
              <button
                type="button"
                onClick={() => setPayCurrency('vnd')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  payCurrency === 'vnd'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Pay VND
              </button>
              <button
                type="button"
                onClick={() => setPayCurrency('usdt')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  payCurrency === 'usdt'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Pay USDT
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={checking}
                onClick={() => void handlePriceCheck()}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {checking ? 'Checking...' : 'Check price'}
              </button>
              <button
                type="button"
                disabled={ordering || (quote !== null && !quote.fundable)}
                onClick={() => void handleSubmitOrder()}
                className="rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2 text-xs font-medium text-white cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {ordering ? 'Submitting...' : 'Place order'}
              </button>
            </div>
          </div>
        </div>

        {/* Quote & Batch Tracker */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Price quote
            </h2>
            {!quote ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Check price&rdquo; to validate invite codes and inspect VND/USDT costs with zero charge.
              </p>
            ) : (
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Sell price (VND)</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatVnd(quote.sell_price_vnd)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Sell price (USDT)</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatUsdt(quote.sell_price_usdt)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Service availability</span>
                  <span
                    className={`text-xs font-semibold ${
                      quote.fundable
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {quote.fundable ? 'Fundable' : 'Temporarily unavailable'}
                  </span>
                </div>
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  {quote.orders_breakdown.map((b) => (
                    <div key={b.line_no} className="flex items-center justify-between text-xs font-mono">
                      <span className="text-slate-700 dark:text-slate-300">
                        {b.invite_code} × {b.quantity_b}B
                      </span>
                      <span className={b.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                        {b.valid ? 'valid' : 'invalid'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Track batch status
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={batchLookupId}
                onChange={(e) => setBatchLookupId(e.target.value)}
                placeholder="BUFF1770000012345"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
              <button
                type="button"
                onClick={() => void checkBatch(batchLookupId)}
                className="rounded-lg bg-slate-900 dark:bg-teal-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer whitespace-nowrap"
              >
                Track
              </button>
            </div>
            {activeBatch && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {activeBatch.batch_id}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {activeBatch.is_done ? 'Completed' : polling ? 'Polling every 5s' : 'In progress'}
                  </span>
                </div>
                {activeBatch.orders.map((o) => (
                  <div
                    key={o.order_code}
                    className="flex items-center justify-between text-xs py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800/70"
                  >
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {o.invite_code} ({o.quantity_b}B)
                    </span>
                    <StatusText status={o.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Upstream Buff History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Upstream Buff order history
          </h2>
          <button
            type="button"
            onClick={() => void loadHistory()}
            disabled={historyLoading}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {history.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No Buff Token orders returned from <span className="font-mono">GET /api/buff/orders</span>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-6">Batch</th>
                  <th className="py-2.5 px-4">Invite code</th>
                  <th className="py-2.5 px-4 text-right">Qty (B)</th>
                  <th className="py-2.5 px-4 text-right">Price</th>
                  <th className="py-2.5 px-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                {history.map((item) => (
                  <tr key={item.order_code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-mono text-xs text-slate-900 dark:text-white whitespace-nowrap">
                      {item.batch_id || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {item.invite_code}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {item.quantity_b}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {item.currency === 'usdt'
                        ? formatUsdt(item.sell_price_usdt)
                        : formatVnd(item.sell_price_vnd)}
                    </td>
                    <td className="py-3 px-6 text-xs font-medium whitespace-nowrap">
                      <StatusText status={item.status} />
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
