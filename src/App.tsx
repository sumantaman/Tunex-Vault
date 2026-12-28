import { useState } from 'react';
import {
  BookOpen,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Moon,
  Package,
  Shield,
  ShoppingBag,
  Sparkles,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastStack } from './components/Toast';
import { LandingView } from './components/LandingView';
import { OverviewView } from './components/OverviewView';
import { CatalogView } from './components/CatalogView';
import { ClientWalletView } from './components/ClientWalletView';
import { SupportView } from './components/SupportView';
import { WalletView } from './components/WalletView';
import { BuffView } from './components/BuffView';
import { OrdersView } from './components/OrdersView';
import { DocsView } from './components/DocsView';
import { AdminView } from './components/AdminView';
import { formatCents, formatNpr, formatVnd } from './lib/api';
import type { NavSection } from './types';

function Workspace() {
  const {
    user,
    authReady,
    profile,
    isAdmin,
    logOut,
    theme,
    toggleTheme,
    config,
    rate,
    nprRate,
    myWallet,
    allTickets,
    myTickets,
  } = useApp();

  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="h-7 w-7 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-teal-600 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <LandingView />;
  }

  const openTicketCount = isAdmin
    ? allTickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length
    : myTickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;

  const navItems: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'catalog', label: 'Catalog', icon: ShoppingBag },
    { id: 'wallet', label: isAdmin ? 'Wallets' : 'My Wallet', icon: Wallet },
    { id: 'orders', label: isAdmin ? 'All Orders' : 'Orders', icon: Package },
    { id: 'support', label: isAdmin ? 'Support Queue' : 'Support', icon: LifeBuoy, badge: openTicketCount > 0 ? openTicketCount : undefined },
    ...(isAdmin
      ? [
          { id: 'supplier' as NavSection, label: 'Supplier Wallet', icon: Landmark },
          { id: 'buff' as NavSection, label: 'Buff Muse AI', icon: Sparkles },
          { id: 'docs' as NavSection, label: 'API Docs', icon: BookOpen },
          { id: 'admin' as NavSection, label: 'Admin Panel', icon: Shield },
        ]
      : []),
  ];

  const isAllowed = navItems.some((n) => n.id === section);
  const activeSection: NavSection = isAllowed ? section : 'overview';
  const activeLabel = navItems.find((n) => n.id === activeSection)?.label ?? 'Overview';
  const liveRate = rate?.usdt_vnd ?? config.cachedUsdtVndRate;
  const walletBalanceCents = myWallet?.balanceCents ?? 0;

  const selectSection = (id: NavSection) => {
    setSection(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => selectSection('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white cursor-pointer whitespace-nowrap"
          >
            {config.storeName || 'Tunex Vault'}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map(({ id, label, icon: Icon, badge }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectSection(id)}
                className={`w-full flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/45 text-teal-800 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {badge !== undefined && (
                  <span className="rounded-md bg-teal-600 text-white text-[10px] font-mono font-semibold px-1.5 py-0.5 tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-3 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Account avatar'}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {(user.displayName || user.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {user.displayName || 'Account'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize truncate">
                {isAdmin ? 'Admin' : 'Member'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logOut()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full z-10">
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {config.storeName || 'Tunex Vault'}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map(({ id, label, icon: Icon, badge }) => {
                const active = activeSection === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectSection(id)}
                    className={`w-full flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-teal-50 dark:bg-teal-950/45 text-teal-800 dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </span>
                    {badge !== undefined && (
                      <span className="rounded-md bg-teal-600 text-white text-[10px] font-mono font-semibold px-1.5 py-0.5 tabular-nums">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => void logOut()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span>{config.storeName || 'Tunex Vault'}</span>
              <span className="mx-2" aria-hidden="true">/</span>
              <span className="font-medium text-slate-900 dark:text-white">{activeLabel}</span>
            </p>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {isAdmin ? (
              <span className="hidden md:inline font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                1 USDT = {formatVnd(liveRate)}
              </span>
            ) : (
              <span className="hidden md:inline font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                1 USD = {formatNpr(nprRate, 2)}
              </span>
            )}
            <button
              type="button"
              onClick={() => selectSection('wallet')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/40 px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950/70 transition-colors cursor-pointer whitespace-nowrap"
              title="Open My Wallet"
            >
              <Wallet className="h-3.5 w-3.5" />
              {formatCents(walletBalanceCents)}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Real-time Banners */}
        {config.announcementActive && config.announcement && (
          <div className="border-b border-teal-200 dark:border-teal-800/60 bg-teal-50 dark:bg-teal-950/30 px-6 py-2 text-xs text-teal-900 dark:text-teal-200">
            {config.announcement}
          </div>
        )}
        {config.maintenanceMode && (
          <div className="border-b border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-6 py-2 text-xs text-amber-900 dark:text-amber-200">
            Storefront maintenance mode is active. Purchasing and new orders are temporarily paused.
          </div>
        )}
        {profile?.suspended && (
          <div className="border-b border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-6 py-2 text-xs text-red-800 dark:text-red-300">
            Purchasing is currently suspended on your account. Please contact support.
          </div>
        )}

        <main className="flex-1 mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">
          {activeSection === 'overview' && <OverviewView onNavigate={selectSection} />}
          {activeSection === 'catalog' && <CatalogView />}
          {activeSection === 'wallet' && <ClientWalletView />}
          {activeSection === 'orders' && <OrdersView />}
          {activeSection === 'support' && <SupportView />}
          {activeSection === 'supplier' && isAdmin && <WalletView />}
          {activeSection === 'buff' && isAdmin && <BuffView />}
          {activeSection === 'docs' && isAdmin && <DocsView />}
          {activeSection === 'admin' && isAdmin && <AdminView />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Workspace />
        <ToastStack />
      </AppProvider>
    </ErrorBoundary>
  );
}
