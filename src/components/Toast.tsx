import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastStack() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 w-[calc(100vw-2.5rem)] max-w-sm pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((item) => {
        const toneStyles = {
          success:
            'border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400',
          error:
            'border-red-200 dark:border-red-800/60 bg-white dark:bg-slate-900 text-red-700 dark:text-red-400',
          warning:
            'border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400',
          info:
            'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400',
        }[item.tone];
        const Icon =
          item.tone === 'success'
            ? CheckCircle2
            : item.tone === 'error'
              ? AlertCircle
              : item.tone === 'warning'
                ? AlertTriangle
                : Info;

        return (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border p-3.5 shadow-sm transition-all ${toneStyles}`}
          >
            <Icon className="h-4 w-4 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                {item.title}
              </p>
              {item.detail && (
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                  {item.detail}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
