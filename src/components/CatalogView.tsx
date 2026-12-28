import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  RefreshCw,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiClient, ApiError, formatCents, formatNpr, formatUsd, formatUsdt, formatVnd } from '../lib/api';
import { AdminProductsTab } from './AdminResellerTabs';
import { ApiKeyNotice } from './ApiKeyNotice';
import { ProductDetailModal } from './ProductDetailModal';
import type { Currency, DisplayCurrency, ShopProduct } from '../types';

interface UnifiedDelivery {
  orderGroup: string;
  product: string;
  quantity: number;
  bonus: number;
  totalItems: number;
  totalPriceDisplay: string;
  balanceLabel: string;
  balanceDisplay: string;
  items: string[];
  activationInstructions?: string[];
  status: 'done' | 'failed' | 'needs_check' | 'processing';
  note?: string;
}

export function CatalogView() {
  const {
    products,
    productsLoading,
    productsError,
    refreshProducts,
    refreshBalance,
    currency,
    displayCurrency,
    setDisplayCurrency,
    nprRate,
    profile,
    config,
    isAdmin,
    productOverrides,
    myWallet,
    purchaseWithWallet,
    recordOrder,
    logActivity,
    pushToast,
  } = useApp();

  const [catalogMode, setCatalogMode] = useState<'store' | 'pricing'>('store');
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'instock'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'name' | 'price_asc' | 'price_desc' | 'stock_desc'>('name');

  const [selected, setSelected] = useState<ShopProduct | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [paymentMode, setPaymentMode] = useState<'wallet' | 'supplier'>('wallet');
  const [buyCurrency, setBuyCurrency] = useState<Currency>(currency);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [activationEmails, setActivationEmails] = useState<string[]>(['']);
  const [delivery, setDelivery] = useState<UnifiedDelivery | null>(null);
  const [copied, setCopied] = useState(false);
  const [detailProduct, setDetailProduct] = useState<ShopProduct | null>(null);

  // Direct Buy by Product ID (POST /api/buy)
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickProductId, setQuickProductId] = useState('');
  const [quickQty, setQuickQty] = useState(1);
  const [quickCurrency, setQuickCurrency] = useState<Currency>(currency);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (typeof p.category === 'string' && p.category.trim()) {
        set.add(p.category.trim());
      }
    }
    return ['all', ...Array.from(set).sort()];
  }, [products]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (stockFilter === 'instock' && Number(p.stock ?? 0) <= 0) return false;
      if (categoryFilter !== 'all' && String(p.category || '').trim() !== categoryFilter) return false;
      if (!term) return true;
      return (
        String(p.name || '').toLowerCase().includes(term) ||
        String(p.description || '').toLowerCase().includes(term) ||
        String(p.id).includes(term)
      );
    });
    return [...list].sort((a, b) => {
      const priceOf = (item: ShopProduct) => Number(item.price_usdt ?? 0);
      if (sortBy === 'price_asc') return priceOf(a) - priceOf(b);
      if (sortBy === 'price_desc') return priceOf(b) - priceOf(a);
      if (sortBy === 'stock_desc') return Number(b.stock ?? 0) - Number(a.stock ?? 0);
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [products, search, stockFilter, categoryFilter, sortBy]);

  const makeIdempotencyKey = (productId: number) =>
    `ord_${productId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const openPurchase = (product: ShopProduct) => {
    setSelected(product);
    setQuantity(1);
    setPaymentMode('wallet');
    setBuyCurrency(product.price_usdt ? currency : 'vnd');
    setActivationEmails(['']);
    setIdempotencyKey(makeIdempotencyKey(product.id));
    setBuyError(null);
    setDelivery(null);
    setCopied(false);
  };

  const handleQuickBuy = (e: React.FormEvent) => {
    e.preventDefault();
    const pid = Number(quickProductId.trim());
    if (!Number.isInteger(pid) || pid <= 0) {
      pushToast({ tone: 'error', title: 'Invalid product ID', detail: 'Enter a positive numeric product_id.' });
      return;
    }
    const matched = products.find((p) => Number(p.id) === pid);
    setSelected(
      matched || {
        id: pid,
        name: `Product #${pid}`,
        price_vnd: 0,
        price_usdt: 0,
      }
    );
    setQuantity(Math.min(100, Math.max(1, Number(quickQty) || 1)));
    setPaymentMode('supplier');
    setBuyCurrency(quickCurrency);
    setIdempotencyKey(makeIdempotencyKey(pid));
    setBuyError(null);
    setDelivery(null);
    setCopied(false);
    setQuickOpen(false);
  };

  const selectedUnitCents = useMemo(() => {
    if (!selected) return 0;
    if (selected.selling_price_cents != null && Number(selected.selling_price_cents) > 0) {
      return Math.round(Number(selected.selling_price_cents));
    }
    if (selected.price_usdt != null && Number(selected.price_usdt) > 0) {
      return Math.max(1, Math.round(Number(selected.price_usdt) * 100));
    }
    return 0;
  }, [selected]);

  const walletBalanceCents = myWallet?.balanceCents ?? 0;
  const walletTotalCents = selectedUnitCents * quantity;
  const insufficientWallet = paymentMode === 'wallet' && walletTotalCents > walletBalanceCents;

  const handleBuy = async () => {
    if (!selected) return;
    if (profile?.suspended) {
      setBuyError('Purchasing is temporarily disabled for your account.');
      return;
    }
    if (config.maintenanceMode) {
      setBuyError('Storefront is currently in maintenance mode. Please try again shortly.');
      return;
    }
    const maxQty = paymentMode === 'wallet' ? 50 : 100;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQty) {
      setBuyError(`Quantity must be between 1 and ${maxQty} units per request.`);
      return;
    }

    const requiresEmail = selected.requires_email_activation === true;
    const cleanedEmails = Array.from({ length: quantity }, (_, i) => (activationEmails[i] || '').trim());
    if (requiresEmail) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
      if (cleanedEmails.some((em) => !emailRegex.test(em))) {
        setBuyError(`Please enter ${quantity === 1 ? 'a valid activation email address' : `${quantity} valid activation email addresses (one per unit)`}.`);
        return;
      }
    }

    setBuying(true);
    setBuyError(null);

    if (paymentMode === 'wallet' || !isAdmin) {
      try {
        const key = idempotencyKey || makeIdempotencyKey(selected.id);
        const { orderId, result } = await purchaseWithWallet({
          product: selected,
          quantity,
          idempotencyKey: key,
          email: requiresEmail && quantity === 1 ? cleanedEmails[0] : undefined,
          emails: requiresEmail && quantity > 1 ? cleanedEmails : undefined,
        });
        if (result.success && (result.status === 'done' || result.status === 'processing')) {
          const paidCents = Math.round((result.order?.total_price ?? walletTotalCents / 100) * 100);
          setDelivery({
            orderGroup: result.supplierOrderId || result.order?.order_group || orderId,
            product: result.order?.product || selected.name,
            quantity: result.order?.quantity ?? quantity,
            bonus: result.order?.bonus ?? 0,
            totalItems: result.order?.total_items ?? (result.items || []).length,
            totalPriceDisplay: formatCents(paidCents),
            balanceLabel: 'Remaining wallet',
            balanceDisplay: formatCents(Math.max(0, walletBalanceCents - paidCents)),
            items: Array.isArray(result.items) ? result.items : [],
            activationInstructions: result.activationInstructions,
            status: result.status,
          });
          pushToast({
            tone: result.status === 'done' ? 'success' : 'info',
            title: result.status === 'done' ? 'Purchase complete' : 'Order queued for activation',
            detail:
              result.status === 'done'
                ? `${result.order?.total_items ?? quantity} item(s) delivered to your vault.`
                : 'Check delivery status inside Orders & Vault once activation completes.',
          });
          await refreshProducts();
        } else {
          const msg = result.error || 'Order requires review. Check Orders & Vault for status.';
          setBuyError(msg);
          pushToast({
            tone: result.status === 'needs_check' ? 'warning' : 'error',
            title: result.status === 'needs_check' ? 'Order pending check' : 'Order flagged for refund',
            detail: msg,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to complete wallet purchase.';
        setBuyError(msg);
        pushToast({ tone: 'error', title: 'Purchase could not proceed', detail: msg });
      } finally {
        setBuying(false);
      }
      return;
    }

    // Admin direct supplier API purchase
    if (selected.supplier === 'prodseller' && selected.external_id) {
      try {
        const psOrder = await apiClient.adminProdSellerBuy({
          productId: selected.external_id,
          quantity,
          email: requiresEmail && quantity === 1 ? cleanedEmails[0] : undefined,
          emails: requiresEmail && quantity > 1 ? cleanedEmails : undefined,
          idempotencyKey: idempotencyKey || makeIdempotencyKey(selected.id),
        });
        if (psOrder.error) throw new Error(psOrder.error);
        const keys = Array.isArray(psOrder.deliveredKeys) && psOrder.deliveredKeys.length > 0
          ? psOrder.deliveredKeys
          : psOrder.deliveredKey
            ? [psOrder.deliveredKey]
            : [];
        const isDone = String(psOrder.status || '').toLowerCase() === 'delivered' || keys.length > 0;
        setDelivery({
          orderGroup: psOrder.orderId || idempotencyKey,
          product: psOrder.product?.name || selected.name,
          quantity: psOrder.quantity ?? quantity,
          bonus: 0,
          totalItems: keys.length || quantity,
          totalPriceDisplay: formatUsdt(Number(psOrder.amount || 0), 2),
          balanceLabel: 'Supplier',
          balanceDisplay: 'ProdSeller Direct',
          items: keys,
          activationInstructions: psOrder.activationInstructions,
          status: isDone ? 'done' : 'processing',
        });
        pushToast({
          tone: 'success',
          title: isDone ? 'ProdSeller order delivered' : 'ProdSeller activation queued',
          detail: `Order ${String(psOrder.orderId || '').slice(0, 10)}`,
        });
        await refreshProducts();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to place ProdSeller order.';
        setBuyError(msg);
        pushToast({ tone: 'error', title: 'ProdSeller order failed', detail: msg });
      } finally {
        setBuying(false);
      }
      return;
    }

    // Admin direct supplier API purchase
    try {
      const res = await apiClient.buy(Number(selected.id), quantity, buyCurrency);
      const cur = String(res.order.currency || buyCurrency).toLowerCase() === 'usdt' ? 'usdt' : 'vnd';
      setDelivery({
        orderGroup: res.order.order_group,
        product: res.order.product || selected.name,
        quantity: res.order.quantity,
        bonus: res.order.bonus || 0,
        totalItems: res.order.total_items,
        totalPriceDisplay: cur === 'usdt' ? formatUsdt(res.order.total_price) : formatVnd(res.order.total_price),
        balanceLabel: 'Supplier balance',
        balanceDisplay: cur === 'usdt' ? formatUsdt(res.new_balance) : formatVnd(res.new_balance),
        items: Array.isArray(res.items) ? res.items : [],
        status: 'done',
      });
      pushToast({
        tone: 'success',
        title: 'Direct supplier purchase complete',
        detail: `${res.order.total_items} item${res.order.total_items === 1 ? '' : 's'} delivered (${res.order.order_group}).`,
      });
      await recordOrder({
        kind: 'product',
        referenceId: res.order.order_group,
        title: res.order.product || selected.name,
        quantity: res.order.quantity,
        bonus: res.order.bonus || 0,
        totalItems: res.order.total_items,
        totalPrice: res.order.total_price,
        currency: cur,
        status: 'done',
        items: Array.isArray(res.items) ? res.items : [],
        note: `Direct supplier buy · New balance: ${res.new_balance}`,
        paymentSource: 'supplier_direct',
      });
      await logActivity(
        'product.buy',
        `Direct supplier buy ${res.order.quantity}x ${res.order.product} (${res.order.order_group})`,
        'order'
      );
      await Promise.all([refreshBalance(), refreshProducts()]);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 409
            ? `${err.message} (Stock updated by another buyer — safe to retry.)`
            : err.message
          : 'Unable to complete purchase.';
      setBuyError(msg);
      pushToast({ tone: 'error', title: 'Purchase failed', detail: msg });
    } finally {
      setBuying(false);
    }
  };

  const copyItems = async () => {
    if (!delivery?.items?.length) return;
    await navigator.clipboard.writeText(delivery.items.join('\n'));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const downloadItems = () => {
    if (!delivery?.items?.length) return;
    const blob = new Blob([delivery.items.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${delivery.orderGroup || 'order'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getProductPrice = (p: ShopProduct, c: DisplayCurrency) => {
    if (p.price_usdt == null) return '—';
    const usd = Number(p.price_usdt);
    return c === 'npr' ? formatNpr(usd * nprRate) : isAdmin ? formatUsdt(usd, 2) : formatUsd(usd, 2);
  };

  const getProductSubPrice = (p: ShopProduct, c: DisplayCurrency) => {
    if (p.price_usdt == null) return null;
    const usd = Number(p.price_usdt);
    return c === 'npr'
      ? `≈ ${isAdmin ? formatUsdt(usd, 2) : formatUsd(usd, 2)}`
      : `≈ ${formatNpr(usd * nprRate)}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Catalog
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isAdmin
              ? 'Live inventory with prepaid wallet checkout or direct supplier buying.'
              : 'Instant digital subscriptions and API credits paid from your prepaid USD wallet.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setCatalogMode('store')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  catalogMode === 'store'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Storefront
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('pricing')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  catalogMode === 'pricing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Pricing ({productOverrides.size})
              </button>
            </div>
          )}
          {catalogMode === 'store' && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setDisplayCurrency('npr')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  displayCurrency === 'npr'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                NPR
              </button>
              <button
                type="button"
                onClick={() => setDisplayCurrency('usdt')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  displayCurrency === 'usdt'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAdmin ? 'USDT' : 'USD'}
              </button>
            </div>
          )}
          {isAdmin && catalogMode === 'store' && (
            <button
              type="button"
              onClick={() => setQuickOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              Quick buy by ID
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshProducts()}
            disabled={productsLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${productsLoading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {isAdmin && <ApiKeyNotice />}

      {isAdmin && catalogMode === 'pricing' ? (
        <AdminProductsTab />
      ) : (
      <>
      {isAdmin && quickOpen && (
        <form
          onSubmit={handleQuickBuy}
          className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-5"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[140px]">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Product ID
              </label>
              <input
                type="number"
                min={1}
                required
                value={quickProductId}
                onChange={(e) => setQuickProductId(e.target.value)}
                placeholder="e.g. 85"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </div>
            <div className="w-28">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Quantity
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={quickQty}
                onChange={(e) => setQuickQty(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </div>
            <div className="w-28">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Currency
              </label>
              <select
                value={quickCurrency}
                onChange={(e) => setQuickCurrency(e.target.value as Currency)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              >
                <option value="vnd">VND</option>
                <option value="usdt">USDT</option>
              </select>
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer whitespace-nowrap"
            >
              Review order
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Calls <span className="font-mono">POST /api/buy</span> directly using your wallet balance and saves delivered items to your vault.
          </p>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products by name, description, or ID..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'all' ? 'All categories' : cat}
              </option>
            ))}
          </select>
          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as 'all' | 'instock')}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
          >
            <option value="all">All availability</option>
            <option value="instock">In stock only</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
          >
            <option value="name">Sort: Name</option>
            <option value="price_asc">Sort: Price low → high</option>
            <option value="price_desc">Sort: Price high → low</option>
            <option value="stock_desc">Sort: Most stock</option>
          </select>
        </div>
      </div>

      {/* Product Grid */}
      {productsLoading && products.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 animate-pulse"
            >
              <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="mt-3 h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="mt-10 h-8 w-24 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : productsError && !productsError.keyMissing && products.length === 0 ? (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-8 text-center">
          <p className="text-sm font-semibold text-red-700 dark:text-red-400">
            Could not load products
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{productsError.message}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            {products.length === 0
              ? 'No live products loaded yet'
              : 'No products match your filters'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {products.length === 0
              ? 'Connect SHOP_BOT_API_KEY in Settings → Secrets and click Sync to pull your live inventory.'
              : 'Try clearing your search term or switching availability filters.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((product) => {
            const stock = Number(product.stock ?? 0);
            const inStock = product.stock === undefined ? true : stock > 0;
            const bonus = Number(product.bonus ?? 0);

            return (
              <div
                key={product.id}
                onClick={() => setDetailProduct(product)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-teal-500/60 transition-colors cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                    <span className="truncate">
                      {String(product.category || 'Subscription')}
                      {product.requires_email_activation ? ' · Email activation' : ''}
                    </span>
                    {isAdmin && (
                      <span className="font-mono shrink-0 text-[11px] text-teal-700 dark:text-teal-400">
                        {product.supplier_label || 'Shop Bot'}
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white leading-snug group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors">
                    {String(product.name || `Product #${product.id}`)}
                  </h3>
                  {product.description && (
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {String(product.description)}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailProduct(product);
                    }}
                    className="mt-2 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    View full details
                  </button>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {getProductPrice(product, displayCurrency)}
                      </p>
                      {getProductSubPrice(product, displayCurrency) && (
                        <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {getProductSubPrice(product, displayCurrency)}
                        </p>
                      )}
                    </div>
                    <p
                      className={`text-xs font-medium tabular-nums ${
                        inStock
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {product.stock === undefined ? 'Available' : inStock ? `${stock} in stock` : 'Out of stock'}
                    </p>
                  </div>
                  {bonus > 0 && (
                    <p className="mt-1 text-xs text-teal-700 dark:text-teal-400">
                      Bonus promo active: +{bonus} extra unit{bonus === 1 ? '' : 's'}
                    </p>
                  )}
                  {isAdmin && product.cost_usdt != null && product.profit_usdt != null && (
                    <p className="mt-1.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      Cost: {formatUsdt(Number(product.cost_usdt), 2)} · Profit: +{formatUsdt(Number(product.profit_usdt), 2)}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={(e) => {
                      e.stopPropagation();
                      openPurchase(product);
                    }}
                    className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    {inStock ? 'Buy now' : 'Out of stock'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* Purchase & Delivery Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl">
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAdmin ? <span className="font-mono">Product #{selected.id}</span> : (selected.category || 'Subscription')}
                </p>
                <h2 className="mt-0.5 font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {delivery ? 'Delivery ready' : selected.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {delivery ? (
              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Order reference</p>
                    <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white break-all">
                      {delivery.orderGroup}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Total paid</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {delivery.totalPriceDisplay}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Items delivered</p>
                    <p className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-white">
                      {delivery.totalItems}
                      {delivery.bonus > 0 ? ` (+${delivery.bonus} bonus)` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{delivery.balanceLabel}</p>
                    <p className="mt-0.5 font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      {delivery.balanceDisplay}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {delivery.status === 'processing' ? 'Activation status' : 'Delivered credentials / items'}
                    </p>
                    {delivery.items.length > 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void copyItems()}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          {copied ? 'Copied' : 'Copy all'}
                        </button>
                        <button
                          type="button"
                          onClick={downloadItems}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </button>
                      </div>
                    )}
                  </div>
                  {delivery.status === 'processing' ? (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                      Your order has been submitted and is awaiting activation on the email address you provided. Open <strong>Orders</strong> and click <strong>Check delivery</strong> to receive updates automatically.
                    </div>
                  ) : (
                    <pre className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all">
                      {(delivery.items || []).join('\n') || 'No item lines returned.'}
                    </pre>
                  )}
                  {delivery.activationInstructions && delivery.activationInstructions.length > 0 && (
                    <div className="mt-3 rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/60 dark:bg-teal-950/25 p-3 text-xs text-teal-900 dark:text-teal-200 whitespace-pre-line">
                      {delivery.activationInstructions.join('\n')}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="w-full rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <div className="p-6 space-y-5">
                {selected.description && (
                  <p className="max-h-40 overflow-y-auto rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line break-words">
                    {String(selected.description)}
                  </p>
                )}

                {isAdmin && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Payment source (Admin)
                    </label>
                    <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setPaymentMode('wallet')}
                        className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                          paymentMode === 'wallet'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        My USD Wallet ({formatCents(walletBalanceCents)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMode('supplier')}
                        className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                          paymentMode === 'supplier'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Direct Supplier API
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Quantity (1–{paymentMode === 'wallet' ? 50 : 100})
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={paymentMode === 'wallet' ? 50 : 100}
                      value={quantity}
                      onChange={(e) =>
                        setQuantity(
                          Math.min(paymentMode === 'wallet' ? 50 : 100, Math.max(1, Number(e.target.value) || 1))
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                    />
                  </div>
                  {paymentMode === 'wallet' || !isAdmin ? (
                    <div>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Available wallet
                      </p>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatCents(walletBalanceCents)}
                        <span className="ml-2 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          ≈ {formatNpr((walletBalanceCents / 100) * nprRate)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Supplier currency
                      </label>
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setBuyCurrency('vnd')}
                          className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                            buyCurrency === 'vnd'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          VND
                        </button>
                        <button
                          type="button"
                          disabled={selected.price_usdt == null}
                          onClick={() => setBuyCurrency('usdt')}
                          className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            buyCurrency === 'usdt'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          USDT
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {selected.requires_email_activation && (
                  <div className="space-y-2 rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 p-3.5">
                    <label className="block text-xs font-medium text-slate-800 dark:text-slate-200">
                      Activation email address{quantity > 1 ? `es (${quantity} required)` : ' (required)'}
                    </label>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      This subscription will be activated directly on the email address you enter below.
                    </p>
                    <div className="space-y-2">
                      {Array.from({ length: quantity }).map((_, idx) => (
                        <input
                          key={idx}
                          type="email"
                          required
                          placeholder={quantity > 1 ? `Unit ${idx + 1} email (e.g. user@gmail.com)` : 'customer@gmail.com'}
                          value={activationEmails[idx] || ''}
                          onChange={(e) => {
                            const next = [...activationEmails];
                            next[idx] = e.target.value;
                            setActivationEmails(next);
                          }}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Total due</span>
                  {paymentMode === 'wallet' || !isAdmin ? (
                    <div className="text-right">
                      <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {displayCurrency === 'npr'
                          ? formatNpr((walletTotalCents / 100) * nprRate)
                          : formatCents(walletTotalCents)}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {displayCurrency === 'npr'
                          ? `Charged from wallet: ${formatCents(walletTotalCents)}`
                          : `≈ ${formatNpr((walletTotalCents / 100) * nprRate)} NPR`}
                      </p>
                    </div>
                  ) : (
                    <span className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                      {buyCurrency === 'vnd'
                        ? formatVnd(Number(selected.price_vnd ?? 0) * quantity)
                        : formatUsdt(Number(selected.price_usdt ?? 0) * quantity)}
                    </span>
                  )}
                </div>

                {insufficientWallet && (
                  <p className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                    Insufficient wallet balance ({formatCents(walletBalanceCents)} available, {formatCents(walletTotalCents)} needed). Open My Wallet or Support to request a top-up.
                  </p>
                )}

                {buyError && (
                  <p className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-400">
                    {buyError}
                  </p>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={buying || insufficientWallet}
                    onClick={() => void handleBuy()}
                    className="flex-1 rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {buying ? 'Processing…' : paymentMode === 'wallet' || !isAdmin ? 'Pay & deliver' : 'Confirm purchase'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <ProductDetailModal
        product={detailProduct}
        displayCurrency={displayCurrency}
        nprRate={nprRate}
        isAdmin={isAdmin}
        maintenanceMode={config.maintenanceMode}
        onClose={() => setDetailProduct(null)}
        onBuy={(p) => {
          setDetailProduct(null);
          openPurchase(p);
        }}
      />
    </div>
  );
}
