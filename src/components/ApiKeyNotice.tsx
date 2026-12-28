import { KeyRound, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ApiKeyNotice({ compact = false }: { compact?: boolean }) {
  const { refreshHealth, refreshBalance, refreshProducts, keyConfigured } = useApp();
  if (keyConfigured !== false) return null;

  const handleRecheck = async () => {
    await refreshHealth();
    await Promise.all([refreshBalance(), refreshProducts()]);
  };

  return (
    <div
      className={`rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 ${
        compact ? 'px-4 py-3' : 'p-5'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <KeyRound className="h-5 w-5 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Shop Bot API key not connected yet
            </p>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
              Public exchange rate data is live from <span className="font-mono">tunvnmmo.duckdns.org</span>.
              To unlock catalog products, wallet balance, BEP20 USDT deposits, instant purchasing, and Muse AI token buffing, add{' '}
              <span className="font-mono font-medium">SHOP_BOT_API_KEY</span> in{' '}
              <span className="font-medium">Settings → Secrets</span>. Your key stays strictly on the server and is never sent to the browser.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRecheck()}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-amber-100/60 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Check again
        </button>
      </div>
    </div>
  );
}
