import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, RefreshCw, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiClient, ApiError, formatUsdt, formatVnd } from '../lib/api';
import { ApiKeyNotice } from './ApiKeyNotice';
import { StatusText } from './OverviewView';
import type { DepositResponse } from '../types';

const WALLET_BANNER = '/src/assets/images/wallet_bep20_card_1798362912376.jpg';
const PRESETS = [1, 5, 10, 25, 50, 100];

export function WalletView() {
  const {
    balance,
    balanceLoading,
    refreshBalance,
    rate,
    config,
    myDeposits,
    recordDeposit,
    updateDepositStatus,
    logActivity,
    pushToast,
  } = useApp();

  const [amount, setAmount] = useState('10');
  const [creating, setCreating] = useState(false);
  const [activeDeposit, setActiveDeposit] = useState<{
    docId: string | null;
    payload: DepositResponse['deposit'];
    note?: string;
    createdMs: number;
  } | null>(null);
  const [checkingCode, setCheckingCode] = useState<string | null>(null);
  const [autoPoll, setAutoPoll] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const liveRate = rate?.usdt_vnd ?? config.cachedUsdtVndRate;

  // Countdown tick for active invoice
  useEffect(() => {
    if (!activeDeposit) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [activeDeposit]);

  const checkStatus = async (paymentCode: string, firestoreDocId?: string | null) => {
    setCheckingCode(paymentCode);
    try {
      const res = await apiClient.depositStatus(paymentCode);
      setStatusMessage(res.message);
      if (res.paid || res.deposit.status === 'confirmed') {
        pushToast({
          tone: 'success',
          title: 'Deposit confirmed',
          detail: `${paymentCode} credited. Wallet balance updated.`,
        });
        if (firestoreDocId) {
          await updateDepositStatus(firestoreDocId, 'confirmed');
        } else {
          const match = myDeposits.find((d) => d.paymentCode === paymentCode);
          if (match?.id) await updateDepositStatus(match.id, 'confirmed');
        }
        if (activeDeposit?.payload.payment_code === paymentCode) {
          setActiveDeposit({
            ...activeDeposit,
            payload: { ...activeDeposit.payload, status: 'confirmed' },
          });
          setAutoPoll(false);
        }
        await logActivity('deposit.confirmed', `Deposit ${paymentCode} confirmed`, 'deposit');
        await refreshBalance();
      } else {
        pushToast({
          tone: 'info',
          title: 'Still pending',
          detail: res.message || 'Transfer not confirmed yet.',
        });
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to check deposit status.';
      pushToast({ tone: 'error', title: 'Status check failed', detail: msg });
    } finally {
      setCheckingCode(null);
    }
  };

  // Optional auto-poll every 15s for pending active invoice
  useEffect(() => {
    if (!autoPoll || !activeDeposit || activeDeposit.payload.status === 'confirmed') return;
    const timer = window.setInterval(() => {
      void checkStatus(activeDeposit.payload.payment_code, activeDeposit.docId);
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPoll, activeDeposit]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric < 1) {
      pushToast({ tone: 'error', title: 'Invalid amount', detail: 'Minimum deposit is 1 USDT.' });
      return;
    }
    setCreating(true);
    setStatusMessage(null);
    try {
      const res = await apiClient.createDeposit(numeric);
      const dep = res.deposit;
      const docId = await recordDeposit({
        paymentCode: dep.payment_code,
        amountUsdt: dep.amount_usdt,
        exactAmountUsdt: dep.wallet_transfer.exact_amount,
        amountVndEquivalent: dep.amount_vnd_equivalent,
        walletAddress: dep.wallet_transfer.address,
        network: dep.wallet_transfer.network || 'BEP20',
        expiresInMinutes: dep.expires_in_minutes || 10,
        status: 'pending',
      });
      setActiveDeposit({
        docId,
        payload: dep,
        note: res.note,
        createdMs: Date.now(),
      });
      setAutoPoll(true);
      await logActivity(
        'deposit.create',
        `Created ${dep.amount_usdt} USDT BEP20 invoice (${dep.payment_code})`,
        'deposit'
      );
      pushToast({
        tone: 'success',
        title: 'Deposit invoice created',
        detail: `Send exactly ${dep.wallet_transfer.exact_amount} USDT via ${dep.wallet_transfer.network}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to create deposit invoice.';
      pushToast({ tone: 'error', title: 'Deposit request failed', detail: msg });
    } finally {
      setCreating(false);
    }
  };

  const copy = async (value: string, key: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedField(key);
    window.setTimeout(() => setCopiedField(null), 1800);
  };

  const remainingSec = activeDeposit
    ? Math.max(
        0,
        Math.floor(
          (activeDeposit.createdMs + activeDeposit.payload.expires_in_minutes * 60_000 - nowMs) /
            1000
        )
      )
    : 0;
  const mins = Math.floor(remainingSec / 60);
  const secs = String(remainingSec % 60).padStart(2, '0');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Wallet &amp; Deposits
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Top up your balance via BEP20 USDT exact-amount matching and monitor live confirmations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshBalance()}
          disabled={balanceLoading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${balanceLoading ? 'animate-spin' : ''}`} />
          Refresh balance
        </button>
      </div>

      <ApiKeyNotice />

      {/* Balance banner with generated obsidian metallic visual */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-white">
        <img
          src={WALLET_BANNER}
          alt="Obsidian geometric hardware vault texture"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/70 to-slate-950/40" />
        <div className="relative p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <p className="text-xs text-slate-300">Available USDT</p>
            <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-semibold tabular-nums">
              {balance ? formatUsdt(balance.balance_usdt) : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-300">Available VND</p>
            <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-semibold tabular-nums">
              {balance ? formatVnd(balance.balance_vnd) : '—'}
            </p>
          </div>
          <div className="md:text-right flex flex-col justify-end">
            <p className="text-xs text-teal-300/90">Live rate</p>
            <p className="mt-1 font-mono text-sm tabular-nums text-white">
              1 USDT = {formatVnd(liveRate)}
            </p>
          </div>
        </div>
      </div>

      {/* Create Deposit + Active Invoice */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Create BEP20 USDT deposit
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              API deposits support USDT (BEP20) only. Minimum 1 USDT.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setAmount(String(val))}
                className={`rounded-lg border py-2 text-xs font-mono font-medium transition-colors cursor-pointer ${
                  Number(amount) === val
                    ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {val} USDT
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Deposit amount (USDT)
            </label>
            <input
              type="number"
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600"
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              ≈ {formatVnd((Number(amount) || 0) * liveRate)}
            </p>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full rounded-lg bg-teal-700 hover:bg-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            {creating ? 'Creating invoice...' : 'Generate deposit invoice'}
          </button>
        </form>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          {!activeDeposit ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No active invoice selected
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Enter an amount on the left to generate a unique BEP20 transfer instruction with exact-decimal auto-matching and a QR code.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Payment code</p>
                  <p className="font-mono text-base font-semibold text-slate-900 dark:text-white">
                    {activeDeposit.payload.payment_code}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-medium">
                    <StatusText status={activeDeposit.payload.status} />
                  </p>
                  {activeDeposit.payload.status !== 'confirmed' && (
                    <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      Expires in {mins}:{secs}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-6 items-start">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-3 shrink-0">
                  <QRCodeSVG
                    value={activeDeposit.payload.wallet_transfer.address}
                    size={132}
                    level="M"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-3.5 w-full">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Exact amount to send ({activeDeposit.payload.wallet_transfer.network})
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2">
                      <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                        {activeDeposit.payload.wallet_transfer.exact_amount} USDT
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void copy(String(activeDeposit.payload.wallet_transfer.exact_amount), 'amt')
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 cursor-pointer shrink-0"
                      >
                        {copiedField === 'amt' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedField === 'amt' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Recipient wallet address</p>
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2">
                      <span className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                        {activeDeposit.payload.wallet_transfer.address}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void copy(activeDeposit.payload.wallet_transfer.address, 'addr')
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 cursor-pointer shrink-0"
                      >
                        {copiedField === 'addr' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedField === 'addr' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400">
                <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Send the exact decimal amount above via <span className="font-medium text-slate-900 dark:text-white">{activeDeposit.payload.wallet_transfer.network}</span> so the system auto-matches your transaction within 1–2 minutes.
                </span>
              </div>

              {statusMessage && (
                <p className="text-xs text-slate-700 dark:text-slate-300 rounded-lg bg-slate-100 dark:bg-slate-800/70 px-3 py-2">
                  {statusMessage}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoPoll}
                    onChange={(e) => setAutoPoll(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Auto-check every 15s
                </label>
                <button
                  type="button"
                  disabled={checkingCode === activeDeposit.payload.payment_code}
                  onClick={() =>
                    void checkStatus(activeDeposit.payload.payment_code, activeDeposit.docId)
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      checkingCode === activeDeposit.payload.payment_code ? 'animate-spin' : ''
                    }`}
                  />
                  Check payment status
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Synced Deposit History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Deposit history
          </h2>
        </div>

        {myDeposits.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Deposit invoices you create are tracked here in real time.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-6">Payment code</th>
                  <th className="py-2.5 px-4">Network</th>
                  <th className="py-2.5 px-4 text-right">Exact USDT</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                {myDeposits.map((dep) => (
                  <tr key={dep.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-mono text-xs text-slate-900 dark:text-white whitespace-nowrap">
                      {dep.paymentCode}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {dep.network}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {dep.exactAmountUsdt} USDT
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <StatusText status={dep.status} />
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      {dep.status === 'pending' ? (
                        <button
                          type="button"
                          disabled={checkingCode === dep.paymentCode}
                          onClick={() => void checkStatus(dep.paymentCode, dep.id)}
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {checkingCode === dep.paymentCode ? 'Checking...' : 'Check status'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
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
