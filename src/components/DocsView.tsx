import { useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import { apiClient } from '../lib/api';

const DOC_SECTIONS = [
  {
    id: 'products',
    method: 'GET',
    path: '/api/products',
    auth: 'X-API-Key',
    summary: 'List all available products with VND/USDT pricing and live stock.',
    curl: `curl -H "X-API-Key: YOUR_API_KEY" \\\n  https://tunvnmmo.duckdns.org/api/products`,
  },
  {
    id: 'balance',
    method: 'GET',
    path: '/api/balance',
    auth: 'X-API-Key',
    summary: 'Check wallet VND and USDT balances.',
    curl: `curl -H "X-API-Key: YOUR_API_KEY" \\\n  https://tunvnmmo.duckdns.org/api/balance`,
  },
  {
    id: 'rate',
    method: 'GET',
    path: '/api/rate',
    auth: 'Public',
    summary: 'Fetch the live USDT to VND exchange rate.',
    curl: `curl https://tunvnmmo.duckdns.org/api/rate`,
  },
  {
    id: 'deposit',
    method: 'POST',
    path: '/api/deposit',
    auth: 'X-API-Key',
    summary: 'Create a BEP20 USDT deposit request (minimum 1 USDT; VND not supported via API).',
    curl: `curl -X POST \\\n  -H "X-API-Key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"amount": 10, "currency": "usdt"}' \\\n  https://tunvnmmo.duckdns.org/api/deposit`,
  },
  {
    id: 'deposit-status',
    method: 'GET',
    path: '/api/deposit/status?code=PAYMENT_CODE',
    auth: 'X-API-Key',
    summary: 'Poll whether a pending BEP20 deposit has been confirmed and credited.',
    curl: `curl -H "X-API-Key: YOUR_API_KEY" \\\n  "https://tunvnmmo.duckdns.org/api/deposit/status?code=API123456789"`,
  },
  {
    id: 'buy',
    method: 'POST',
    path: '/api/buy',
    auth: 'X-API-Key',
    summary: 'Purchase 1–100 units using existing VND or USDT wallet balance. Returns delivered items immediately.',
    curl: `curl -X POST \\\n  -H "X-API-Key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"product_id": 85, "quantity": 1, "currency": "vnd"}' \\\n  https://tunvnmmo.duckdns.org/api/buy`,
  },
  {
    id: 'orders',
    method: 'GET',
    path: '/api/orders',
    auth: 'X-API-Key',
    summary: 'Retrieve storefront purchase order history.',
    curl: `curl -H "X-API-Key: YOUR_API_KEY" \\\n  https://tunvnmmo.duckdns.org/api/orders`,
  },
  {
    id: 'buff-check',
    method: 'POST',
    path: '/api/buff/check',
    auth: 'X-API-Key',
    summary: 'Validate and price a Buff Token Muse AI batch (1–30B tokens per invite code). Zero charge.',
    curl: `curl -X POST \\\n  -H "X-API-Key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"orders_text": "ABBADJ 20"}' \\\n  https://tunvnmmo.duckdns.org/api/buff/check`,
  },
  {
    id: 'buff-order',
    method: 'POST',
    path: '/api/buff/order',
    auth: 'X-API-Key',
    summary: 'Place a Buff Token Muse AI order charging VND or USDT balance (max 30 calls/60s). Handle HTTP 202 as needs_check.',
    curl: `curl -X POST \\\n  -H "X-API-Key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"orders_text": "ABBADJ 20", "currency": "vnd"}' \\\n  https://tunvnmmo.duckdns.org/api/buff/order`,
  },
  {
    id: 'buff-status',
    method: 'GET',
    path: '/api/buff/status?batch_id=BATCH_ID',
    auth: 'X-API-Key',
    summary: 'Poll batch line statuses (pending, done, failed, needs_check).',
    curl: `curl -H "X-API-Key: YOUR_API_KEY" \\\n  "https://tunvnmmo.duckdns.org/api/buff/status?batch_id=BUFF1770000012345"`,
  },
  {
    id: 'buff-orders',
    method: 'GET',
    path: '/api/buff/orders?limit=50',
    auth: 'X-API-Key',
    summary: 'Retrieve full Buff Token order history across all batches (default 100, max 500).',
    curl: `curl -H "X-API-Key: YOUR_API_KEY" \\\n  "https://tunvnmmo.duckdns.org/api/buff/orders?limit=50"`,
  },
];

export function DocsView() {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<{ label: string; data: unknown } | null>(null);
  const [testing, setTesting] = useState(false);

  const runLiveTest = async (kind: 'rate' | 'info') => {
    setTesting(true);
    try {
      const data = kind === 'rate' ? await apiClient.rate() : await apiClient.info();
      setLiveResult({ label: kind === 'rate' ? 'GET /api/rate' : 'GET /api', data });
    } catch (err) {
      setLiveResult({
        label: kind === 'rate' ? 'GET /api/rate' : 'GET /api',
        data: { error: err instanceof Error ? err.message : 'Request failed' },
      });
    } finally {
      setTesting(false);
    }
  };

  const copy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            API Documentation
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Shop Bot API v2.0 reference · <span className="font-mono text-xs">https://tunvnmmo.duckdns.org</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void runLiveTest('rate')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3 w-3" />
            Test /api/rate
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => void runLiveTest('info')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3 w-3" />
            Test /api
          </button>
        </div>
      </div>

      {liveResult && (
        <div className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-mono font-semibold text-teal-700 dark:text-teal-400 mb-2">
            Live response · {liveResult.label}
          </p>
          <pre className="max-h-56 overflow-auto rounded-lg bg-slate-50 dark:bg-slate-950 p-3.5 font-mono text-xs text-slate-800 dark:text-slate-200">
            {JSON.stringify(liveResult.data, null, 2)}
          </pre>
        </div>
      )}

      {/* Security & Limits */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Security &amp; rate limits
        </h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
          <div>
            <p className="font-mono font-semibold text-slate-900 dark:text-white">5 / 60s</p>
            <p className="mt-0.5 text-slate-500 dark:text-slate-400">Wrong API key attempts before block</p>
          </div>
          <div>
            <p className="font-mono font-semibold text-slate-900 dark:text-white">64 KB</p>
            <p className="mt-0.5 text-slate-500 dark:text-slate-400">Maximum request body size</p>
          </div>
          <div>
            <p className="font-mono font-semibold text-slate-900 dark:text-white">1 USDT</p>
            <p className="mt-0.5 text-slate-500 dark:text-slate-400">Minimum BEP20 wallet deposit</p>
          </div>
          <div>
            <p className="font-mono font-semibold text-slate-900 dark:text-white">100 units</p>
            <p className="mt-0.5 text-slate-500 dark:text-slate-400">Max items per /api/buy request</p>
          </div>
          <div>
            <p className="font-mono font-semibold text-slate-900 dark:text-white">30 / 60s</p>
            <p className="mt-0.5 text-slate-500 dark:text-slate-400">Max /api/buff/order calls per key</p>
          </div>
        </div>
      </div>

      {/* Endpoint Cards */}
      <div className="space-y-4">
        {DOC_SECTIONS.map((ep) => (
          <div
            key={ep.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                  {ep.method}
                </span>
                <span className="font-mono text-sm font-medium text-slate-900 dark:text-white break-all">
                  {ep.path}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  · {ep.auth}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void copy(ep.id, ep.curl)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {copiedId === ep.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedId === ep.id ? 'Copied' : 'Copy cURL'}
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {ep.summary}
            </p>
            <pre className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs text-slate-800 dark:text-slate-200">
              {ep.curl}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
