import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  RefreshCw,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCents, formatNpr } from '../lib/api';
import { AdminWalletsTab } from './AdminResellerTabs';
import type { WalletTxType } from '../types';

const TX_META: Record<
  WalletTxType,
  { label: string; isCredit: boolean; tone: string; Icon: typeof ArrowDownLeft }
> = {
  admin_credit: {
    label: 'Admin top-up',
    isCredit: true,
    tone: 'text-emerald-700 dark:text-emerald-400',
    Icon: ArrowDownLeft,
  },
  client_deposit: {
    label: 'Deposit',
    isCredit: true,
    tone: 'text-emerald-700 dark:text-emerald-400',
    Icon: ArrowDownLeft,
  },
  refund: {
    label: 'Refund',
    isCredit: true,
    tone: 'text-teal-700 dark:text-teal-400',
    Icon: RotateCcw,
  },
  product_purchase: {
    label: 'Purchase',
    isCredit: false,
    tone: 'text-slate-900 dark:text-slate-200',
    Icon: ArrowUpRight,
  },
  admin_debit: {
    label: 'Admin debit',
    isCredit: false,
    tone: 'text-amber-700 dark:text-amber-400',
    Icon: ArrowUpRight,
  },
  adjustment: {
    label: 'Adjustment',
    isCredit: false,
    tone: 'text-slate-700 dark:text-slate-300',
    Icon: RefreshCw,
  },
};

export function ClientWalletView() {
  const { isAdmin, allUsers, user, myWallet, myWalletTransactions, config, nprRate, pushToast } = useApp();
  const [adminView, setAdminView] = useState<'manage' | 'mine'>('manage');
  const [filter, setFilter] = useState<'all' | WalletTxType>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const filteredTx = useMemo(() => {
    if (filter === 'all') return myWalletTransactions;
    return myWalletTransactions.filter((t) => t.type === filter);
  }, [myWalletTransactions, filter]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(label);
    pushToast({ tone: 'success', title: `Copied ${label}` });
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const balCents = myWallet?.balanceCents ?? 0;
  const creditedCents = myWallet?.totalCreditedCents ?? 0;
  const spentCents = myWallet?.totalSpentCents ?? 0;
  const refundedCents = myWallet?.totalRefundedCents ?? 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {isAdmin && adminView === 'manage' ? 'Client Wallets' : 'My Wallet'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {isAdmin && adminView === 'manage'
              ? 'Top up, debit, or refund any client wallet and inspect the global ledger directly.'
              : 'Your prepaid USD balance for instant automated purchases.'}
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit shrink-0">
            <button
              type="button"
              onClick={() => setAdminView('manage')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                adminView === 'manage'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Manage all ({allUsers.length})
            </button>
            <button
              type="button"
              onClick={() => setAdminView('mine')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                adminView === 'mine'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              My wallet
            </button>
          </div>
        )}
      </div>

      {isAdmin && adminView === 'manage' ? (
        <AdminWalletsTab />
      ) : (
      <>
      {/* Hero Balance + Summary Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Available Balance
              </p>
              <p className="mt-2 font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
                {formatCents(balCents)}
              </p>
              <p className="mt-1.5 font-mono text-sm font-medium tabular-nums text-teal-700 dark:text-teal-400">
                ≈ {formatNpr((balCents / 100) * nprRate)} NPR
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                  (1 USD = {formatNpr(nprRate, 2)})
                </span>
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Automatically deducted when you purchase products from the store.
              </p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 flex items-center justify-center shrink-0">
              <Wallet className="h-6 w-6 text-teal-700 dark:text-teal-400" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-5 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Total topped up</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCents(creditedCents)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Total spent</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCents(spentCents)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Total refunded</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {formatCents(refundedCents)}
              </p>
            </div>
          </div>
        </div>

        {/* How to Top Up Card */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Add funds to your wallet
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Share your Client ID or email with the store administrator to receive an instant wallet top-up.
              Your balance updates here in real time.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Client ID</p>
                <p className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                  {user?.uid || '—'}
                </p>
              </div>
              {user?.uid && (
                <button
                  type="button"
                  onClick={() => copyText(user.uid, 'Client ID')}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                  aria-label="Copy Client ID"
                >
                  {copiedKey === 'Client ID' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>

            {user?.email && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Account email</p>
                  <p className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                    {user.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(user.email || '', 'email')}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                  aria-label="Copy email"
                >
                  {copiedKey === 'email' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          {config.supportContact && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Top-up contact</p>
              <p className="mt-0.5 text-xs font-medium text-teal-700 dark:text-teal-400 break-words">
                {config.supportContact}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Immutable Wallet Transaction Ledger */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Wallet transaction history
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every credit, purchase deduction, and refund recorded with before &amp; after balances.
            </p>
          </div>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | WalletTxType)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
            aria-label="Filter transactions"
          >
            <option value="all">All types</option>
            <option value="admin_credit">Admin top-ups</option>
            <option value="product_purchase">Purchases</option>
            <option value="refund">Refunds</option>
            <option value="admin_debit">Admin debits</option>
            <option value="adjustment">Adjustments</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6">Type</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-right">Before</th>
                <th className="py-3 px-4 text-right">After</th>
                <th className="py-3 px-6 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-6 text-center text-slate-500 dark:text-slate-400">
                    No wallet transactions recorded yet.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => {
                  const meta = TX_META[tx.type] || TX_META.adjustment;
                  const Icon = meta.Icon;
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="py-3.5 px-6 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                          <Icon className={`h-3.5 w-3.5 ${meta.tone}`} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                        {tx.note || '—'}
                        {tx.orderId && (
                          <span className="ml-2 font-mono text-[10px] text-slate-400">
                            #{tx.orderId.slice(0, 8)}
                          </span>
                        )}
                      </td>
                      <td className={`py-3.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${meta.tone}`}>
                        {meta.isCredit ? '+' : '−'}
                        {formatCents(tx.amountCents)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatCents(tx.balanceBeforeCents)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                        {formatCents(tx.balanceAfterCents)}
                      </td>
                      <td className="py-3.5 px-6 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {tx.createdAt?.toDate ? tx.createdAt.toDate().toLocaleString() : 'Just now'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
