import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Coins,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatNpr, formatUsd } from '../lib/api';
import { ProductDetailModal } from './ProductDetailModal';
import type { ShopProduct } from '../types';

const HERO_IMAGE = '/src/assets/images/hero_vault_architecture_1798362910889.jpg';

const CAPABILITIES = [
  {
    icon: ShoppingBag,
    title: 'Instant subscription delivery',
    desc: 'Every order pulls live inventory and returns account details right inside your delivery vault.',
  },
  {
    icon: Wallet,
    title: 'Prepaid wallet balance',
    desc: 'Top up your account balance and check out in one click with live balance tracking.',
  },
  {
    icon: Sparkles,
    title: 'NPR & USD pricing',
    desc: 'Switch seamlessly between Nepalese Rupees (1 USD = Rs. 178) and US Dollars across every plan.',
  },
  {
    icon: ShieldCheck,
    title: 'Private order vault',
    desc: 'Your credentials, order history, and receipts stay synced securely to your Google account.',
  },
];

export function LandingView() {
  const {
    signIn,
    nprRate,
    config,
    theme,
    toggleTheme,
    products,
    productsLoading,
    productsError,
    refreshProducts,
    displayCurrency,
    setDisplayCurrency,
  } = useApp();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'instock'>('all');
  const [detailProduct, setDetailProduct] = useState<ShopProduct | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (typeof p.category === 'string' && p.category.trim()) {
        set.add(p.category.trim());
      }
    }
    return ['all', ...Array.from(set).sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'instock' && p.stock !== undefined && Number(p.stock) <= 0) return false;
      if (categoryFilter !== 'all' && String(p.category || '').trim() !== categoryFilter) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, stockFilter]);

  const formatRetailPrice = (p: (typeof products)[number]) => {
    if (p.price_usdt == null) return '—';
    const usd = Number(p.price_usdt);
    if (displayCurrency === 'usdt') {
      return formatUsd(usd, 2);
    }
    return formatNpr(usd * nprRate);
  };

  const formatRetailSubPrice = (p: (typeof products)[number]) => {
    if (p.price_usdt == null) return null;
    const usd = Number(p.price_usdt);
    return displayCurrency === 'npr'
      ? `≈ ${formatUsd(usd, 2)}`
      : `≈ ${formatNpr(usd * nprRate)}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-zone top bar contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            {config.storeName || 'Tunex Vault'}
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a href="#store" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Subscriptions
            </a>
            <a href="#how-it-works" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              How it works
            </a>
            <a href="#features" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </nav>

          <button
            type="button"
            onClick={() => void signIn()}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign in
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Live Announcement Banner */}
      {config.announcementActive && config.announcement && (
        <div className="border-b border-teal-200 dark:border-teal-800/60 bg-teal-50 dark:bg-teal-950/30">
          <div className="mx-auto max-w-6xl px-6 py-2.5 text-sm text-teal-900 dark:text-teal-200 text-center">
            {config.announcement}
          </div>
        </div>
      )}

      {config.maintenanceMode && (
        <div className="border-b border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30">
          <div className="mx-auto max-w-6xl px-6 py-2.5 text-sm text-amber-900 dark:text-amber-200 text-center">
            Storefront checkout is temporarily paused for maintenance. Browse plans below.
          </div>
        </div>
      )}

      <main id="top" className="mx-auto max-w-6xl px-6 pt-10 pb-20 lg:pt-14">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center py-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
              Instant Digital Subscriptions · Live Stock
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] [text-wrap:balance]">
              Premium digital subscriptions, delivered instantly.
            </h1>
            <p className="mt-5 text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Browse live availability across streaming, AI, productivity, and creative plans. Pay directly from your prepaid wallet in NPR or USD and receive credentials immediately inside your private vault.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="#store"
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-5 py-2.5 text-sm font-medium text-white transition-colors"
              >
                Browse plans
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => void signIn()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Sign in to buy
              </button>
            </div>

            <div className="mt-10 pt-6 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-6">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Live plans</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {products.length > 0 ? `${products.length} available` : 'Syncing'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Exchange rate</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatNpr(nprRate, 2)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Delivery</p>
                <p className="mt-1 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  Instant
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 min-h-[320px]">
            <img
              src={HERO_IMAGE}
              alt="Modern dark architectural facade representing reliable digital subscriptions"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
            <div className="relative h-full flex flex-col justify-end p-7 text-white">
              <div className="flex items-center gap-2 text-xs text-teal-200/90 mb-2">
                <Coins className="h-4 w-4" />
                <span>Instant prepaid wallet checkout</span>
              </div>
              <p className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums tracking-tight">
                1 USD = {formatNpr(nprRate, 2)}
              </p>
              <p className="mt-1.5 text-sm text-slate-300 max-w-md">
                Real-time pricing synced from live inventory with instant account delivery.
              </p>
            </div>
          </div>
        </section>

        {/* PUBLIC LIVE SUBSCRIPTION STOREFRONT */}
        <section id="store" className="mt-16 pt-12 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Available subscriptions &amp; digital plans
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Live inventory updated automatically. Sign in to purchase and receive instant delivery.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setDisplayCurrency('npr')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    displayCurrency === 'npr'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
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
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  USD
                </button>
              </div>
              <button
                type="button"
                onClick={() => void refreshProducts()}
                disabled={productsLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${productsLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col md:flex-row gap-3 mb-6">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search subscriptions, apps, or categories..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {categories.length > 1 && (
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'all' ? 'All categories' : c}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value as 'all' | 'instock')}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all">All availability</option>
                <option value="instock">In stock only</option>
              </select>
            </div>
          </div>

          {productsLoading && products.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 animate-pulse"
                >
                  <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="mt-3 h-5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="mt-3 h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="mt-8 h-9 w-full rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              ))}
            </div>
          ) : productsError && products.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Store inventory is temporarily unavailable
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {productsError.message}
              </p>
              <button
                type="button"
                onClick={() => void refreshProducts()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-medium text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try again
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No subscriptions match your filter
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try clearing your search or switching availability.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredProducts.map((product) => {
                const stock = Number(product.stock ?? 0);
                const inStock = product.stock === undefined ? true : stock > 0;
                const bonus = Number(product.bonus ?? 0);

                return (
                  <div
                    key={product.id}
                    onClick={() => setDetailProduct(product)}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-teal-500/60 transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                        <span className="truncate">{product.category || 'Subscription'}</span>
                        <span
                          className={`font-medium tabular-nums shrink-0 ${
                            inStock
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {product.stock === undefined ? 'Available' : inStock ? `${stock} in stock` : 'Sold out'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white leading-snug group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors">
                        {product.name}
                      </h3>
                      {product.description && (
                        <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                          {product.description}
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

                    <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <p className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatRetailPrice(product)}
                          </p>
                          {formatRetailSubPrice(product) && (
                            <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {formatRetailSubPrice(product)}
                            </p>
                          )}
                        </div>
                        <span className="text-xs text-slate-500 dark:text-slate-400">Instant delivery</span>
                      </div>
                      {bonus > 0 && (
                        <p className="mt-1 text-xs text-teal-700 dark:text-teal-400">
                          Includes +{bonus} bonus unit{bonus === 1 ? '' : 's'}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={!inStock || config.maintenanceMode}
                        onClick={(e) => {
                          e.stopPropagation();
                          void signIn();
                        }}
                        className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <ShoppingBag className="h-4 w-4" />
                        {config.maintenanceMode ? 'Paused' : inStock ? 'Buy now' : 'Out of stock'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mt-20 pt-14 border-t border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-8">
            How purchasing works
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { step: '01', title: 'Pick your plan', desc: 'Choose from live in-stock subscriptions directly in our storefront.' },
              { step: '02', title: 'Sign in with Google', desc: 'Secure your private delivery vault and real-time order history.' },
              { step: '03', title: 'Top up your wallet', desc: 'Add prepaid balance to your account in NPR or USD anytime.' },
              { step: '04', title: 'Instant delivery', desc: 'Receive your credentials immediately with one-click copy and download.' },
            ].map((item) => (
              <div key={item.step} className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">{item.step}</p>
                <h3 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-white">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mt-20 pt-14 border-t border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {CAPABILITIES.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6"
              >
                <Icon className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                  {title}
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {desc}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="mx-auto max-w-6xl px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>{config.storeName || 'Tunex Vault'} · Instant Digital Subscriptions</span>
          {config.supportContact ? (
            <span>Support: {config.supportContact}</span>
          ) : (
            <span>Protected checkout &amp; instant credential delivery</span>
          )}
        </div>
      </footer>
      <ProductDetailModal
        product={detailProduct}
        displayCurrency={displayCurrency}
        nprRate={nprRate}
        maintenanceMode={config.maintenanceMode}
        buyLabel="Sign in to buy"
        onClose={() => setDetailProduct(null)}
        onBuy={() => {
          setDetailProduct(null);
          void signIn();
        }}
      />
    </div>
  );
}
