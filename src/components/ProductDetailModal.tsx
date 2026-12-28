import { useEffect, type ReactNode } from 'react';
import { ExternalLink, ShoppingBag, X } from 'lucide-react';
import { formatNpr, formatUsd, formatUsdt, formatVnd } from '../lib/api';
import type { DisplayCurrency, ShopProduct } from '../types';

function renderSafeDescription(text: string): ReactNode[] {
  const urlRegex = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      try {
        const parsed = new URL(part);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return (
            <a
              key={idx}
              href={parsed.toString()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 underline underline-offset-2 hover:text-teal-600 dark:hover:text-teal-300 break-all"
            >
              <span>{part}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          );
        }
      } catch {
        // fall through to plain text
      }
    }
    return <span key={idx}>{part}</span>;
  });
}

export function ProductDetailModal({
  product,
  displayCurrency,
  nprRate,
  isAdmin = false,
  maintenanceMode = false,
  buyLabel = 'Buy now',
  onClose,
  onBuy,
}: {
  product: ShopProduct | null;
  displayCurrency: DisplayCurrency;
  nprRate: number;
  isAdmin?: boolean;
  maintenanceMode?: boolean;
  buyLabel?: string;
  onClose: () => void;
  onBuy: (product: ShopProduct) => void;
}) {
  useEffect(() => {
    if (!product) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [product, onClose]);

  if (!product) return null;

  const stock = Number(product.stock ?? 0);
  const inStock = product.stock === undefined ? true : stock > 0;
  const bonus = Number(product.bonus ?? 0);
  const description = product.description?.trim() || 'No additional description provided for this item.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              <span>{product.category || 'Subscription'}</span>
              {isAdmin && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">#{product.id}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span
                className={`font-medium tabular-nums ${
                  inStock
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {product.stock === undefined ? 'Available' : inStock ? `${stock} in stock` : 'Sold out'}
              </span>
            </div>
            <h2
              id="product-detail-title"
              className="font-display text-xl font-bold text-slate-900 dark:text-white leading-snug"
            >
              {product.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
            aria-label="Close product details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Full Description Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {product.image && (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 max-h-56">
              <img
                src={product.image}
                alt={product.name}
                referrerPolicy="no-referrer"
                className="w-full h-full max-h-56 object-cover"
              />
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              Full description &amp; instructions
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-4 text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line break-words">
              {renderSafeDescription(description)}
            </div>
          </div>

          {product.requires_email_activation && (
            <p className="rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/50 dark:bg-teal-950/20 px-3.5 py-2.5 text-xs text-teal-900 dark:text-teal-200">
              Email activation product: you will be asked to enter your activation email during checkout.
            </p>
          )}

          {bonus > 0 && (
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
              Active bonus promotion: +{bonus} extra unit{bonus === 1 ? '' : 's'} included automatically on delivery.
            </p>
          )}

          {/* Price Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {displayCurrency === 'npr' ? 'Price (NPR)' : isAdmin ? 'Price (USDT)' : 'Price (USD)'}
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                {product.price_usdt != null
                  ? displayCurrency === 'npr'
                    ? formatNpr(Number(product.price_usdt) * nprRate)
                    : isAdmin
                      ? formatUsdt(Number(product.price_usdt), 2)
                      : formatUsd(Number(product.price_usdt), 2)
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {displayCurrency === 'npr' ? (isAdmin ? 'Equivalent (USDT)' : 'Equivalent (USD)') : 'Equivalent (NPR)'}
              </p>
              <p className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-700 dark:text-slate-300">
                {product.price_usdt != null
                  ? displayCurrency === 'npr'
                    ? isAdmin
                      ? formatUsdt(Number(product.price_usdt), 2)
                      : formatUsd(Number(product.price_usdt), 2)
                    : formatNpr(Number(product.price_usdt) * nprRate)
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Delivery</p>
              <p className="mt-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                Instant vault delivery
              </p>
            </div>
          </div>

          {isAdmin && product.cost_usdt != null && product.profit_usdt != null && (
            <div className="rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/60 dark:bg-teal-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
              <span className="text-slate-700 dark:text-slate-300">
                [{product.supplier_label || 'Shop Bot'}] Wholesale cost: {formatUsdt(Number(product.cost_usdt), 2)}
                {product.cost_vnd != null ? ` (${formatVnd(Number(product.cost_vnd))})` : ''}
              </span>
              <span className="font-semibold text-teal-800 dark:text-teal-300">
                Your profit: +{formatUsdt(Number(product.profit_usdt), 2)} / unit
              </span>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={!inStock || maintenanceMode}
            onClick={() => onBuy(product)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-5 py-2 text-sm font-medium text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ShoppingBag className="h-4 w-4" />
            {maintenanceMode ? 'Paused' : inStock ? buyLabel : 'Out of stock'}
          </button>
        </div>
      </div>
    </div>
  );
}
