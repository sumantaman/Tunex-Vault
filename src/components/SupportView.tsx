import { useState } from 'react';
import { CheckCircle2, LifeBuoy, MessageSquare, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AdminTicketsTab } from './AdminResellerTabs';
import type { SupportTicket } from '../types';

const STATUS_STYLE: Record<SupportTicket['status'], string> = {
  open: 'text-amber-700 dark:text-amber-400',
  in_progress: 'text-teal-700 dark:text-teal-400',
  resolved: 'text-emerald-700 dark:text-emerald-400',
  closed: 'text-slate-500 dark:text-slate-400',
};

export function SupportView() {
  const { isAdmin, allTickets, myTickets, myOrders, config, createSupportTicket, closeSupportTicket, pushToast } = useApp();
  const [adminView, setAdminView] = useState<'queue' | 'mine'>('queue');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportTicket['category']>('wallet');
  const [orderRef, setOrderRef] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const openCount = allTickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      pushToast({ tone: 'warning', title: 'Please fill in subject and message' });
      return;
    }
    setSubmitting(true);
    try {
      await createSupportTicket({ subject, category, orderRef, message });
      setSubject('');
      setOrderRef('');
      setMessage('');
      pushToast({ tone: 'success', title: 'Support ticket submitted' });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not submit ticket',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Support
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {isAdmin && adminView === 'queue'
              ? 'Manage and reply directly to all client support tickets in real time.'
              : 'Request wallet top-ups, report order issues, or get help from the administrator.'}
            {config.supportContact ? ` Direct contact: ${config.supportContact}` : ''}
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit shrink-0">
            <button
              type="button"
              onClick={() => setAdminView('queue')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                adminView === 'queue'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Client queue{openCount > 0 ? ` (${openCount} open)` : ` (${allTickets.length})`}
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
              My tickets ({myTickets.length})
            </button>
          </div>
        )}
      </div>

      {isAdmin && adminView === 'queue' ? (
        <AdminTicketsTab />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* New Ticket Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <LifeBuoy className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h2 className="text-sm font-semibold">Submit a new ticket</h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Subject
            </label>
            <input
              type="text"
              maxLength={140}
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Wallet top-up request or order issue"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportTicket['category'])}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="wallet">Wallet / Top-up</option>
                <option value="order">Order / Delivery</option>
                <option value="product">Product question</option>
                <option value="technical">Technical</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Related order (optional)
              </label>
              <select
                value={orderRef}
                onChange={(e) => setOrderRef(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="">None</option>
                {myOrders.slice(0, 20).map((o) => (
                  <option key={o.id} value={o.id || o.referenceId}>
                    {o.title.slice(0, 26)} ({o.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Message
            </label>
            <textarea
              rows={5}
              maxLength={1500}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe how we can help..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Sending…' : 'Send ticket'}
          </button>
        </form>

        {/* Ticket History */}
        <div className="lg:col-span-3 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Your tickets ({myTickets.length})
          </h2>

          {myTickets.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
              <MessageSquare className="h-8 w-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No support tickets yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Submit a ticket on the left and track admin replies here live.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {myTickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="capitalize">{t.category}</span>
                        {t.orderRef && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">Order #{t.orderRef.slice(0, 8)}</span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                        {t.subject}
                      </h3>
                    </div>
                    <span className={`text-xs font-medium capitalize ${STATUS_STYLE[t.status]}`}>
                      {t.status.replace('_', ' ')}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line break-words">
                    {t.message}
                  </p>

                  {t.adminReply && (
                    <div className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-teal-50/50 dark:bg-teal-950/25 p-3.5">
                      <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 mb-1">
                        Admin reply
                      </p>
                      <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line break-words">
                        {t.adminReply}
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
                    <span>
                      {t.createdAt?.toDate ? t.createdAt.toDate().toLocaleString() : 'Just now'}
                    </span>
                    {t.status !== 'closed' && t.id && (
                      <button
                        type="button"
                        onClick={() => void closeSupportTicket(t.id!)}
                        className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark closed
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
