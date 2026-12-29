import {
  Archive,
  ArrowLeft,
  Download,
  Flag,
  MessageSquare,
  MoreVertical,
  Pencil,
  Plus,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch, getStoredTokens } from '../../lib/api';
import { copyText } from '../../lib/clipboard';
import { generateUuid } from '../../lib/id';
import { formatMinor } from '../../lib/money';
import { formatIst, formatIstTimeOnly } from '../../lib/sound';
import { AddExpenseModal } from './AddExpenseModal';

type SectionTab =
  | 'overview'
  | 'expenses'
  | 'members'
  | 'chat'
  | 'settlements'
  | 'activity'
  | 'settings';

interface GroupDetail {
  id: string;
  name: string;
  description: string | null;
  type: string;
  currencyCode: string;
  minorUnitDigits: number;
  isArchived: boolean;
  members: Array<{
    userId: string;
    role: string;
    user: { id: string; fullName: string; email: string | null };
  }>;
}

interface LedgerBalanceResponse {
  month?: string;
  availableMonths?: string[];
  dueMonths?: Array<{
    month: string;
    label: string;
    isSettled: boolean;
    totalDueMinor: string;
    unsettledMembers: Array<{
      userId: string;
      fullName: string;
      netBalanceMinor: string;
      owedMinor: string;
      receivableMinor: string;
    }>;
  }>;
  currencyCode: string;
  minorUnitDigits: number;
  zeroSumVerified: boolean;
  balances: Array<{
    userId: string;
    fullName: string;
    totalPaidMinor: string;
    totalConsumedMinor: string;
    totalSettledOutMinor?: string;
    totalSettledInMinor?: string;
    netBalanceMinor: string;
    owedMinor: string;
    receivableMinor: string;
    explanation: string;
  }>;
  suggestedSettlements: Array<{
    fromUserId: string;
    fromName: string;
    toUserId: string;
    toName: string;
    amountMinor: string;
  }>;
}

interface ExpenseItem {
  id: string;
  createdById: string;
  title: string;
  description: string | null;
  amountMinor: string;
  currencyCode: string;
  category: string;
  splitMethod: string;
  isPersonalOnly: boolean;
  status: string;
  expenseDate: string;
  createdAt?: string;
  payers: Array<{ userId: string; paidAmountMinor: string; user: { fullName: string } }>;
  splits: Array<{
    userId: string;
    owedAmountMinor: string;
    shareWeight: number | null;
    percentageBps: number | null;
    isParticipant: boolean;
    user?: { fullName: string };
  }>;
  receipts: Array<{ id: string; originalFilename: string }>;
}

interface ChatMessage {
  id: string;
  senderId: string;
  content: string;
  createdAt: string;
  sender: { id: string; fullName: string };
}

interface TimelineItem {
  id: string;
  kind: 'SYSTEM_ACTIVITY' | 'CHAT_MESSAGE';
  action: string;
  entityId: string;
  actorName: string;
  summary: string;
  createdAt: string;
}

interface SettlementItem {
  id: string;
  debtorId: string;
  creditorId: string;
  amountMinor: string;
  currencyCode: string;
  status: string;
  paymentMethod: string | null;
  version: number;
  debtor?: { fullName: string };
  creditor?: { fullName: string };
}

export function GroupWorkspaceView({
  groupId,
  currentUserId,
  onBack,
  onDeleted,
}: {
  groupId: string;
  currentUserId: string;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const [section, setSection] = useState<SectionTab>('overview');
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [ledger, setLedger] = useState<LedgerBalanceResponse | null>(null);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [timelineFilter, setTimelineFilter] = useState<
    'all' | 'chat' | 'expenses' | 'settlements' | 'members'
  >('all');
  const [settlements, setSettlements] = useState<SettlementItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '12';
    return `${y}-${m}`;
  });
  const [detailExpense, setDetailExpense] = useState<ExpenseItem | null>(null);
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [reportingExpenseId, setReportingExpenseId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportingSettlementId, setReportingSettlementId] = useState<string | null>(null);
  const [settlementReportReason, setSettlementReportReason] = useState('');
  const [settlementMethod, setSettlementMethod] = useState('UPI / Bank Transfer');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showReversedHistory, setShowReversedHistory] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'link' | 'code' | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [d, l, ex, st] = await Promise.all([
        apiFetch<GroupDetail>(`/groups/${groupId}`),
        apiFetch<LedgerBalanceResponse>(`/ledger/group/${groupId}/balances?month=${selectedMonth}`),
        apiFetch<ExpenseItem[]>(`/expenses/group/${groupId}`),
        apiFetch<SettlementItem[]>(`/settlements/group/${groupId}`),
      ]);
      setDetail(d);
      setEditGroupName(d.name);
      setLedger(l);
      setExpenses(ex);
      setSettlements(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load group');
    }
  }, [groupId, selectedMonth]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadTimeline = useCallback(() => {
    void apiFetch<TimelineItem[]>(`/groups/${groupId}/timeline?filter=${timelineFilter}`)
      .then(setTimeline)
      .catch(() => {});
  }, [groupId, timelineFilter]);

  useEffect(() => {
    if (section === 'chat') {
      void apiFetch<ChatMessage[]>(`/groups/${groupId}/chat`).then(setChatMessages).catch(() => {});
      void apiFetch(`/groups/${groupId}/chat/read`, { method: 'POST' }).catch(() => {});
    } else if (section === 'activity') {
      loadTimeline();
    }
  }, [section, groupId, loadTimeline]);

  useEffect(() => {
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) return;
    const socket = io('/ws', { auth: { token: tokens.accessToken } });
    socket.emit('group:subscribe', { groupId });
    socket.on('chat:message', (msg: ChatMessage) => {
      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      if (section === 'activity') loadTimeline();
    });
    socket.on('group:updated', () => {
      void loadAll();
      if (section === 'activity') loadTimeline();
    });
    return () => {
      socket.disconnect();
    };
  }, [groupId, loadAll, loadTimeline, section]);

  async function handleSendChat(e: FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const text = chatInput.trim();
    setChatInput('');
    const sent = await apiFetch<ChatMessage>(`/groups/${groupId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ content: text }),
    });
    setChatMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
  }

  async function handleGenerateInvite() {
    setError(null);
    const res = await apiFetch<{ inviteCode: string }>(`/groups/${groupId}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ maxUses: 20 }),
    });
    setInviteCode(res.inviteCode);
    setCopiedTarget(null);
  }

  async function handleCopy(target: 'link' | 'code', value: string) {
    const ok = await copyText(value);
    if (ok) {
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget(null), 2000);
    } else {
      setError('Copy blocked by browser. Please select and copy the text manually.');
    }
  }

  async function handleCreateSettlement(fromUserId: string, toUserId: string, amountMinor: string) {
    setError(null);
    try {
      await apiFetch('/settlements', {
        method: 'POST',
        body: JSON.stringify({
          groupId,
          debtorId: fromUserId,
          creditorId: toUserId,
          amountMinor,
          idempotencyKey: generateUuid(),
          note:
            selectedMonth !== 'all'
              ? `[Month:${selectedMonth}] Group settlement`
              : 'Group settlement',
        }),
      });
      setMessage('Settlement request sent.');
      await loadAll();
      setSection('settlements');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create settlement request');
    }
  }

  async function handleDirectMarkPaid(fromUserId: string, toUserId: string, amountMinor: string) {
    setError(null);
    try {
      const created = await apiFetch<SettlementItem>('/settlements', {
        method: 'POST',
        body: JSON.stringify({
          groupId,
          debtorId: fromUserId,
          creditorId: toUserId,
          amountMinor,
          idempotencyKey: generateUuid(),
          note:
            selectedMonth !== 'all'
              ? `[Month:${selectedMonth}] Direct payment`
              : 'Direct payment',
        }),
      });
      await apiFetch(`/settlements/${created.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: settlementMethod,
          version: created.version,
        }),
      });
      setMessage('Marked as paid! Waiting for receiver approval.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark as paid');
    }
  }

  async function handleApprove(s: SettlementItem) {
    await apiFetch(`/settlements/${s.id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ version: s.version }),
    });
    await loadAll();
  }

  async function handleReject(s: SettlementItem) {
    await apiFetch(`/settlements/${s.id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ version: s.version, reason: 'Payment not received' }),
    });
    await loadAll();
  }

  if (error) {
    return (
      <Card>
        <p className="text-sm text-owed-600">{error}</p>
        <Button className="mt-3" variant="secondary" onClick={onBack}>
          Back to Groups
        </Button>
      </Card>
    );
  }

  if (!detail || !ledger) {
    return <Card>Loading group workspace...</Card>;
  }

  const myRole = detail.members.find((m) => m.userId === currentUserId)?.role;
  const isAdminOrOwner = myRole === 'OWNER' || myRole === 'ADMIN';
  const myBalance = ledger.balances.find((b) => b.userId === currentUserId);
  const allPostedExpenses = expenses
    .filter((e) => e.status === 'POSTED')
    .sort((a, b) => {
      const dDiff = new Date(b.expenseDate).getTime() - new Date(a.expenseDate).getTime();
      return dDiff !== 0
        ? dDiff
        : new Date(b.createdAt ?? b.expenseDate).getTime() -
            new Date(a.createdAt ?? a.expenseDate).getTime();
    });
  const activeExpenses =
    selectedMonth === 'all'
      ? allPostedExpenses
      : allPostedExpenses.filter((e) => e.expenseDate.slice(0, 7) === selectedMonth);
  const reversedExpenses = expenses.filter((e) => e.status !== 'POSTED');
  const totalExpensesMinor = activeExpenses
    .filter((e) => !e.isPersonalOnly)
    .reduce((acc, e) => acc + BigInt(e.amountMinor), 0n);

  async function downloadTally(format: 'pdf' | 'xlsx' | 'csv') {
    const tokens = getStoredTokens();
    const res = await fetch(
      `/api/v1/reports/group/${groupId}/tally?format=${format}&month=${selectedMonth}`,
      {
        headers: tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {},
      },
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `tally-${detail?.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'group'}-${selectedMonth}.${format}`;
    a.click();
    URL.revokeObjectURL(href);
  }

  const tabs: Array<{ id: SectionTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'expenses', label: `Expenses (${activeExpenses.length})` },
    { id: 'members', label: `Members (${detail.members.length})` },
    { id: 'chat', label: 'Chat' },
    { id: 'settlements', label: 'Settlements' },
    { id: 'activity', label: 'Activity' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <div className="space-y-4">
      {/* Workspace Header */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button size="sm" variant="ghost" onClick={onBack}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-lg font-bold">{detail.name}</h2>
                {detail.isArchived ? <Badge tone="pending">Ended</Badge> : null}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {detail.members.length} active members · {detail.currencyCode} ·{' '}
                {ledger.zeroSumVerified ? 'Zero-Sum Ledger' : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Filter by Month and Year"
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All Months</option>
              {(ledger.availableMonths ?? []).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {!detail.isArchived ? (
              <Button size="sm" onClick={() => setShowAddExpense(true)}>
                <Plus className="h-4 w-4" /> Add Expense
              </Button>
            ) : null}
          </div>
        </div>

        {/* Non-scrolling adaptive section tabs */}
        <div className="mt-4 grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`truncate rounded-xl px-2 py-2 text-center text-[11px] font-semibold transition-colors sm:px-3.5 sm:text-xs ${
                section === t.id
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Card>

      {message ? (
        <div className="rounded-xl border border-emerald-200 bg-receivable-50 px-4 py-2 text-xs font-medium text-receivable-700">
          {message}
        </div>
      ) : null}

      {/* 1. OVERVIEW */}
      {section === 'overview' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Card>
              <p className="text-[11px] text-slate-500">Total Expenses</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {formatMinor(totalExpensesMinor, detail.currencyCode, detail.minorUnitDigits)}
              </p>
            </Card>
            <Card>
              <p className="text-[11px] text-slate-500">Members</p>
              <p className="mt-1 text-base font-bold">{detail.members.length}</p>
            </Card>
            <Card>
              <p className="text-[11px] text-slate-500">My Contribution</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {formatMinor(
                  myBalance?.totalPaidMinor ?? '0',
                  detail.currencyCode,
                  detail.minorUnitDigits,
                )}
              </p>
            </Card>
            <Card>
              <p className="text-[11px] text-slate-500">My Share</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {formatMinor(
                  myBalance?.totalConsumedMinor ?? '0',
                  detail.currencyCode,
                  detail.minorUnitDigits,
                )}
              </p>
            </Card>
            <Card>
              <p className="text-[11px] text-slate-500">I Owe</p>
              <p className="mt-1 text-base font-bold tabular-nums text-owed-600">
                {formatMinor(
                  myBalance?.owedMinor ?? '0',
                  detail.currencyCode,
                  detail.minorUnitDigits,
                )}
              </p>
            </Card>
            <Card>
              <p className="text-[11px] text-slate-500">Receivable</p>
              <p className="mt-1 text-base font-bold tabular-nums text-receivable-600">
                {formatMinor(
                  myBalance?.receivableMinor ?? '0',
                  detail.currencyCode,
                  detail.minorUnitDigits,
                )}
              </p>
            </Card>
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Recent Transactions</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void downloadTally('pdf')}>
                  <Download className="h-3.5 w-3.5" /> Tally PDF
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void downloadTally('xlsx')}>
                  <Download className="h-3.5 w-3.5" /> Tally Excel
                </Button>
              </div>
            </div>
            {activeExpenses.length === 0 ? (
              <p className="text-sm text-slate-500">No expenses yet. Tap Add Expense above.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeExpenses.slice(0, 5).map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => setDetailExpense(ex)}
                    className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-sm transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{ex.title}</p>
                      <p className="text-xs text-slate-500">
                        {formatIst(ex.createdAt ?? ex.expenseDate)} · Paid by{' '}
                        {ex.payers.map((p) => p.user.fullName).join(', ')} ·{' '}
                        {ex.isPersonalOnly
                          ? 'Personal'
                          : `${ex.splitMethod} (${ex.splits.filter((sp) => sp.isParticipant).length} members)`}
                      </p>
                    </div>
                    <span className="shrink-0 font-bold tabular-nums">
                      {formatMinor(ex.amountMinor, ex.currencyCode, detail.minorUnitDigits)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {ledger.dueMonths && ledger.dueMonths.length > 0 ? (
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold">Due Months — All Members</h3>
                  <p className="text-xs text-slate-500">
                    Unsettled balances grouped by month across all members
                  </p>
                </div>
                <Badge tone="pending">{ledger.dueMonths.length} due month(s)</Badge>
              </div>
              <div className="space-y-2.5">
                {ledger.dueMonths.map((dm) => (
                  <div
                    key={dm.month}
                    className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {dm.label} ({dm.month})
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge tone="pending">
                          Total Due:{' '}
                          {formatMinor(dm.totalDueMinor, detail.currencyCode, detail.minorUnitDigits)}
                        </Badge>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setSelectedMonth(dm.month);
                            setSection('settlements');
                          }}
                        >
                          Settle Month
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {dm.unsettledMembers.map((um) => {
                        const net = BigInt(um.netBalanceMinor);
                        return (
                          <Badge key={um.userId} tone={net < 0n ? 'owed' : 'receivable'}>
                            {um.fullName}:{' '}
                            {net < 0n
                              ? `owes ${formatMinor(um.owedMinor, detail.currencyCode, detail.minorUnitDigits)}`
                              : `gets ${formatMinor(um.receivableMinor, detail.currencyCode, detail.minorUnitDigits)}`}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* 2. EXPENSES */}
      {section === 'expenses' ? (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold">
              {showReversedHistory ? 'Deleted / Reversed History' : 'Group Expenses'}
            </h3>
            <div className="relative flex items-center gap-2">
              {!detail.isArchived ? (
                <Button size="sm" onClick={() => setShowAddExpense(true)}>
                  <Plus className="h-4 w-4" /> Add Expense
                </Button>
              ) : null}
              <button
                type="button"
                aria-label="More expense options"
                onClick={() => setShowMoreMenu((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {showMoreMenu ? (
                <div className="absolute right-0 top-11 z-30 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      setShowReversedHistory((v) => !v);
                      setShowMoreMenu(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>
                      {showReversedHistory ? 'Back to Active Expenses' : 'Deleted / Reversed History'}
                    </span>
                    <Badge tone="neutral">{reversedExpenses.length}</Badge>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void downloadTally('pdf');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Tally PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void downloadTally('xlsx');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Tally Excel
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          {(showReversedHistory ? reversedExpenses : activeExpenses).length === 0 ? (
            <p className="text-sm text-slate-500">
              {showReversedHistory ? 'No deleted or reversed expenses.' : 'No expenses yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(showReversedHistory ? reversedExpenses : activeExpenses).map((ex) => (
                <div
                  key={ex.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <button
                    type="button"
                    onClick={() => setDetailExpense(ex)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-brand-700 hover:underline dark:text-brand-300">
                        {ex.title}
                      </span>
                      <Badge tone={ex.isPersonalOnly ? 'neutral' : 'brand'}>
                        {ex.isPersonalOnly ? 'Personal' : ex.splitMethod}
                      </Badge>
                      {ex.status === 'REVERSED' ? <Badge tone="owed">Reversed</Badge> : null}
                    </div>
                    <p className="text-xs text-slate-500">
                      {ex.expenseDate.slice(0, 10)} ({formatIstTimeOnly(ex.createdAt ?? ex.expenseDate)}) · Paid by{' '}
                      {ex.payers.map((p) => p.user.fullName).join(', ')} · Split:{' '}
                      {ex.splits.filter((sp) => sp.isParticipant).length} member(s)
                      {ex.receipts.length > 0 ? ` · ${ex.receipts.length} receipt` : ''}
                    </p>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold tabular-nums">
                      {formatMinor(ex.amountMinor, ex.currencyCode, detail.minorUnitDigits)}
                    </span>
                    {ex.status === 'POSTED' ? (
                      <>
                        {ex.createdById === currentUserId ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditingExpense(ex);
                                setShowAddExpense(true);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (window.confirm(`Delete "${ex.title}" from group expenses?`)) {
                                  void apiFetch(`/expenses/${ex.id}/reverse`, {
                                    method: 'POST',
                                    body: JSON.stringify({ reason: 'Deleted by creator' }),
                                  }).then(() => loadAll());
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </Button>
                          </>
                        ) : isAdminOrOwner ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Reverse "${ex.title}"? This removes it from calculations and notifies the creator.`,
                                )
                              ) {
                                void apiFetch(`/expenses/${ex.id}/reverse`, {
                                  method: 'POST',
                                  body: JSON.stringify({ reason: 'Reversed by group admin' }),
                                }).then(() => loadAll());
                              }
                            }}
                          >
                            Reverse
                          </Button>
                        ) : null}
                        {ex.createdById !== currentUserId &&
                        (ex.payers.some((p) => p.userId === currentUserId) ||
                          ex.splits.some((sp) => sp.userId === currentUserId && sp.isParticipant)) ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setReportingExpenseId(ex.id);
                              setReportReason('');
                            }}
                          >
                            <Flag className="h-3.5 w-3.5" /> Report
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                  {reportingExpenseId === ex.id ? (
                    <div className="mt-2 flex w-full flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Describe what is wrong (e.g. wrong amount)"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          if (reportReason.trim().length < 3) return;
                          void apiFetch(`/expenses/${ex.id}/report`, {
                            method: 'POST',
                            body: JSON.stringify({ reason: reportReason.trim() }),
                          }).then(() => {
                            setReportingExpenseId(null);
                            setReportReason('');
                            setMessage('Issue reported to expense creator and group admins.');
                            return loadAll();
                          });
                        }}
                      >
                        Send Report
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setReportingExpenseId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {/* 3. MEMBERS */}
      {section === 'members' ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Active Members ({detail.members.length} / 50)</h3>
            <div className="flex flex-wrap items-center gap-2">
              {isAdminOrOwner ? (
                <Button size="sm" variant="secondary" onClick={() => void handleGenerateInvite()}>
                  <Share2 className="h-4 w-4" /> Invite People
                </Button>
              ) : null}
              {myRole !== 'OWNER' ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Exit this group? You can only exit if all your payables and receivables are settled to 0.',
                      )
                    ) {
                      setError(null);
                      void apiFetch(`/groups/${groupId}/leave`, { method: 'POST' })
                        .then(() => onDeleted())
                        .catch((err) =>
                          setError(err instanceof Error ? err.message : 'Cannot exit group'),
                        );
                    }
                  }}
                >
                  Exit Group
                </Button>
              ) : null}
            </div>
          </div>

          {inviteCode ? (
            <div className="mb-4 space-y-2.5 rounded-xl border border-blue-200 bg-brand-50 p-3.5 text-xs text-brand-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
              <div className="space-y-1">
                <p className="font-semibold">Shareable Invite Link</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={`${window.location.origin}/?invite=${inviteCode}`}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void handleCopy('link', `${window.location.origin}/?invite=${inviteCode}`)
                    }
                  >
                    {copiedTarget === 'link' ? 'Copied Link!' : 'Copy Link'}
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <p className="font-semibold">Invite Code</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteCode}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopy('code', inviteCode)}
                  >
                    {copiedTarget === 'code' ? 'Copied Code!' : 'Copy Code'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          <div className="space-y-2.5">
            {detail.members.map((m) => {
              const bal = ledger.balances.find((b) => b.userId === m.userId);
              const net = BigInt(bal?.netBalanceMinor ?? '0');
              return (
                <div
                  key={m.userId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                      {m.user.fullName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-semibold">
                        {m.user.fullName} <Badge tone="neutral">{m.role}</Badge>
                      </p>
                      <p className="text-xs text-slate-500">{bal?.explanation}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={net > 0n ? 'receivable' : net < 0n ? 'owed' : 'neutral'}>
                      {formatMinor(net, detail.currencyCode, detail.minorUnitDigits)}
                    </Badge>
                    {isAdminOrOwner && m.role !== 'OWNER' && m.userId !== currentUserId ? (
                      <>
                        <select
                          value={m.role}
                          aria-label={`Role for ${m.user.fullName}`}
                          onChange={(e) =>
                            void apiFetch(`/groups/${groupId}/members/${m.userId}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ role: e.target.value }),
                            }).then(() => loadAll())
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="MEMBER">MEMBER</option>
                          <option value="VIEWER">VIEWER</option>
                        </select>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void apiFetch(`/groups/${groupId}/members/${m.userId}`, {
                              method: 'DELETE',
                            }).then(() => loadAll())
                          }
                        >
                          Remove
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* 4. CHAT */}
      {section === 'chat' ? (
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-brand-600" />
            <h3 className="text-sm font-bold">Group Chat (Real-Time)</h3>
          </div>
          <div className="mb-3 max-h-80 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
            {chatMessages.length === 0 ? (
              <p className="text-center text-xs text-slate-500">No messages yet. Say hello!</p>
            ) : (
              chatMessages.map((msg) => {
                const isMe = msg.senderId === currentUserId;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                        isMe
                          ? 'bg-brand-600 text-white'
                          : 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {!isMe ? (
                        <p className="mb-0.5 text-[11px] font-bold text-brand-600 dark:text-blue-300">
                          {msg.sender.fullName}
                        </p>
                      ) : null}
                      <p className="break-words">{msg.content}</p>
                      <p className="mt-0.5 text-right text-[10px] opacity-70">
                        {formatIstTimeOnly(msg.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <form onSubmit={(e) => void handleSendChat(e)} className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Write a message..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <Button type="submit">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </Card>
      ) : null}

      {/* 5. SETTLEMENTS */}
      {section === 'settlements' ? (
        <div className="space-y-4">
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">All Members — Balance &amp; Calculation</h3>
              <Badge tone={ledger.zeroSumVerified ? 'receivable' : 'owed'}>
                {ledger.zeroSumVerified ? 'Ledger Zero-Sum Verified ✓' : 'Ledger Mismatch'}
              </Badge>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {ledger.balances.map((b) => {
                const net = BigInt(b.netBalanceMinor);
                const isMe = b.userId === currentUserId;
                return (
                  <div
                    key={b.userId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {b.fullName}{' '}
                        {isMe ? <span className="text-xs font-normal text-brand-600">(You)</span> : null}
                      </p>
                      <p className="text-xs text-slate-500">
                        Paid: {formatMinor(b.totalPaidMinor, detail.currencyCode, detail.minorUnitDigits)} · Share:{' '}
                        {formatMinor(b.totalConsumedMinor, detail.currencyCode, detail.minorUnitDigits)}
                        {BigInt(b.totalSettledOutMinor ?? '0') > 0n
                          ? ` · Settled Out: ${formatMinor(b.totalSettledOutMinor ?? '0', detail.currencyCode, detail.minorUnitDigits)}`
                          : ''}
                        {BigInt(b.totalSettledInMinor ?? '0') > 0n
                          ? ` · Received: ${formatMinor(b.totalSettledInMinor ?? '0', detail.currencyCode, detail.minorUnitDigits)}`
                          : ''}
                      </p>
                    </div>
                    <Badge tone={net > 0n ? 'receivable' : net < 0n ? 'owed' : 'neutral'}>
                      {net > 0n
                        ? `Gets ${formatMinor(b.receivableMinor, detail.currencyCode, detail.minorUnitDigits)}`
                        : net < 0n
                          ? `Owes ${formatMinor(b.owedMinor, detail.currencyCode, detail.minorUnitDigits)}`
                          : 'Settled up'}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <h3 className="mb-3 text-sm font-bold">Suggested Settlements (Who Pays Whom)</h3>
            {ledger.suggestedSettlements.length === 0 ? (
              <p className="text-sm text-slate-500">Everyone is settled up!</p>
            ) : (
              <div className="space-y-2">
                {ledger.suggestedSettlements.map((s, i) => {
                  const hasActive = settlements.some(
                    (st) =>
                      st.debtorId === s.fromUserId &&
                      st.creditorId === s.toUserId &&
                      ['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'].includes(st.status),
                  );
                  const isPayer = s.fromUserId === currentUserId;
                  const isReceiver = s.toUserId === currentUserId;
                  return (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800"
                    >
                      <div>
                        <p>
                          <strong>{isPayer ? 'You' : s.fromName}</strong>{' '}
                          <span className="text-slate-500">{isPayer ? 'owe' : 'owes'}</span>{' '}
                          <strong>{isReceiver ? 'you' : s.toName}</strong>{' '}
                          <strong className="tabular-nums text-brand-600">
                            {formatMinor(s.amountMinor, detail.currencyCode, detail.minorUnitDigits)}
                          </strong>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {s.fromName} pays → {s.toName} receives
                        </p>
                      </div>
                      {hasActive ? (
                        <Badge tone="pending">Request Active</Badge>
                      ) : s.fromUserId === currentUserId ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            void handleDirectMarkPaid(s.fromUserId, s.toUserId, s.amountMinor)
                          }
                        >
                          Mark as Paid
                        </Button>
                      ) : s.toUserId === currentUserId ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void handleCreateSettlement(s.fromUserId, s.toUserId, s.amountMinor)
                          }
                        >
                          Request Payment
                        </Button>
                      ) : (
                        <Badge tone="neutral">Between members</Badge>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Settlement Requests</h3>
              <select
                value={settlementMethod}
                onChange={(e) => setSettlementMethod(e.target.value)}
                aria-label="Payment Method"
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="UPI / Bank Transfer">UPI / Bank Transfer</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
              </select>
            </div>
            {settlements.length === 0 ? (
              <p className="text-sm text-slate-500">No settlement requests yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {settlements.map((s) => (
                  <div key={s.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          {s.debtor?.fullName} → {s.creditor?.fullName}{' '}
                          <Badge
                            tone={
                              s.status === 'APPROVED'
                                ? 'receivable'
                                : s.status === 'PENDING_APPROVAL'
                                  ? 'pending'
                                  : s.status === 'REJECTED'
                                    ? 'owed'
                                    : 'neutral'
                            }
                          >
                            {s.status}
                          </Badge>
                        </p>
                        <p className="text-xs font-bold tabular-nums">
                          {formatMinor(s.amountMinor, s.currencyCode, detail.minorUnitDigits)}
                          {s.paymentMethod ? ` · ${s.paymentMethod}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {s.debtorId === currentUserId &&
                        (s.status === 'UNPAID' || s.status === 'PAYMENT_REQUESTED') ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              void apiFetch(`/settlements/${s.id}/mark-paid`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  paymentMethod: settlementMethod,
                                  version: s.version,
                                }),
                              }).then(() => loadAll())
                            }
                          >
                            Mark as Paid
                          </Button>
                        ) : null}
                        {s.creditorId === currentUserId && s.status === 'PENDING_APPROVAL' ? (
                          <>
                            <Button size="sm" onClick={() => void handleApprove(s)}>
                              Approve
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => void handleReject(s)}>
                              Reject
                            </Button>
                          </>
                        ) : null}
                        {(s.debtorId === currentUserId || s.creditorId === currentUserId) &&
                        ['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'].includes(s.status) ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void apiFetch(`/settlements/${s.id}/cancel`, {
                                method: 'POST',
                                body: JSON.stringify({ version: s.version }),
                              }).then(() => loadAll())
                            }
                          >
                            Cancel
                          </Button>
                        ) : null}
                        {s.debtorId === currentUserId || s.creditorId === currentUserId ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setReportingSettlementId(s.id);
                              setSettlementReportReason('');
                            }}
                          >
                            <Flag className="h-3.5 w-3.5" /> Report
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {reportingSettlementId === s.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={settlementReportReason}
                          onChange={(e) => setSettlementReportReason(e.target.value)}
                          placeholder="Describe issue with this settlement"
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                        />
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            if (settlementReportReason.trim().length < 3) return;
                            void apiFetch(`/settlements/${s.id}/report`, {
                              method: 'POST',
                              body: JSON.stringify({ reason: settlementReportReason.trim() }),
                            }).then(() => {
                              setReportingSettlementId(null);
                              setSettlementReportReason('');
                              setMessage('Settlement issue reported to group admins.');
                              return loadAll();
                            });
                          }}
                        >
                          Send Report
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setReportingSettlementId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* 6. ACTIVITY TIMELINE */}
      {section === 'activity' ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Unified Activity Timeline</h3>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'chat', 'expenses', 'settlements', 'members'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTimelineFilter(f)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                    timelineFilter === f
                      ? 'bg-brand-600 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            {timeline.map((item) => (
              <div
                key={`${item.kind}-${item.id}`}
                className={`rounded-xl border p-3 text-sm ${
                  item.kind === 'CHAT_MESSAGE'
                    ? 'border-blue-200 bg-brand-50/50 dark:border-blue-900 dark:bg-blue-950/30'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{item.actorName}</span>
                  <Badge tone={item.kind === 'CHAT_MESSAGE' ? 'brand' : 'neutral'}>
                    {item.action.replace(/_/g, ' ')}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">{item.summary}</p>
                <p className="mt-1 text-[10px] text-slate-400">
                  {formatIst(item.createdAt)} IST
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* 7. SETTINGS */}
      {section === 'settings' ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold">Group Settings</h3>
          <p className="mb-4 text-xs text-slate-500">
            Group Currency: <strong>{detail.currencyCode}</strong> · Type:{' '}
            <strong>{detail.type.replace(/_/g, ' ')}</strong>
          </p>
          {isAdminOrOwner ? (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void apiFetch(`/groups/${groupId}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ name: editGroupName }),
                    }).then(() => {
                      setMessage('Group name updated.');
                      return loadAll();
                    })
                  }
                >
                  Rename Group
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void apiFetch(`/groups/${groupId}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isArchived: !detail.isArchived }),
                    }).then(() => loadAll())
                  }
                >
                  <Archive className="h-4 w-4" />
                  {detail.isArchived ? 'Reopen Trip / Group' : 'End Trip / Archive'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    if (window.confirm(`Delete "${detail.name}" permanently?`)) {
                      void apiFetch(`/groups/${groupId}`, { method: 'DELETE' }).then(onDeleted);
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" /> Delete Group
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Only Group Owners or Admins can modify group settings.
            </p>
          )}
        </Card>
      ) : null}

      {detailExpense ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-5 text-sm">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {detailExpense.title}
                </h3>
                <p className="text-xs text-slate-500">
                  {detailExpense.category} · Expense Date: {detailExpense.expenseDate.slice(0, 10)} ·
                  Entered: {formatIst(detailExpense.createdAt ?? detailExpense.expenseDate)} IST
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setDetailExpense(null)}>
                Close
              </Button>
            </div>

            <div className="mb-4 flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
              <div>
                <p className="text-xs text-slate-500">Total Amount</p>
                <p className="text-lg font-bold tabular-nums text-brand-600">
                  {formatMinor(detailExpense.amountMinor, detailExpense.currencyCode, detail.minorUnitDigits)}
                </p>
              </div>
              <Badge tone={detailExpense.isPersonalOnly ? 'neutral' : 'brand'}>
                {detailExpense.isPersonalOnly ? 'Personal' : detailExpense.splitMethod}
              </Badge>
            </div>

            {detailExpense.description ? (
              <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
                {detailExpense.description}
              </p>
            ) : null}

            <div className="mb-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Paid By ({detailExpense.payers.length})
              </p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3 dark:divide-slate-800 dark:border-slate-800">
                {detailExpense.payers.map((p) => (
                  <div key={p.userId} className="flex justify-between py-2 text-xs">
                    <span className="font-medium">{p.user.fullName}</span>
                    <span className="font-bold tabular-nums text-receivable-600">
                      {formatMinor(p.paidAmountMinor, detailExpense.currencyCode, detail.minorUnitDigits)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mb-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Split Among ({detailExpense.splits.filter((sp) => sp.isParticipant).length} Members)
              </p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3 dark:divide-slate-800 dark:border-slate-800">
                {detailExpense.splits
                  .filter((sp) => sp.isParticipant)
                  .map((sp) => (
                    <div key={sp.userId} className="flex justify-between py-2 text-xs">
                      <span className="font-medium">
                      {sp.user?.fullName ??
                        detail.members.find((m) => m.userId === sp.userId)?.user.fullName ??
                        'Member'}
                    </span>
                      <span className="font-bold tabular-nums text-owed-600">
                        {formatMinor(sp.owedAmountMinor, detailExpense.currencyCode, detail.minorUnitDigits)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            {detailExpense.status === 'POSTED' &&
            detailExpense.createdById !== currentUserId &&
            (detailExpense.payers.some((p) => p.userId === currentUserId) ||
              detailExpense.splits.some((sp) => sp.userId === currentUserId && sp.isParticipant)) ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900 dark:bg-rose-950/30">
                <p className="mb-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  Disagree with this entry? Report it to the creator &amp; group admins:
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder="Reason (e.g. I was not part of this meal / wrong share)"
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      if (reportReason.trim().length < 3) return;
                      void apiFetch(`/expenses/${detailExpense.id}/report`, {
                        method: 'POST',
                        body: JSON.stringify({ reason: reportReason.trim() }),
                      }).then(() => {
                        setReportReason('');
                        setDetailExpense(null);
                        setMessage('Disagreement reported to expense creator and group admins.');
                        return loadAll();
                      });
                    }}
                  >
                    <Flag className="h-3.5 w-3.5" /> Report
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>
        </div>
      ) : null}

      {showAddExpense ? (
        <AddExpenseModal
          groupId={groupId}
          currencyCode={detail.currencyCode}
          minorUnitDigits={detail.minorUnitDigits}
          currentUserId={currentUserId}
          members={detail.members.map((m) => ({ userId: m.userId, fullName: m.user.fullName }))}
          initialExpense={editingExpense}
          onClose={() => {
            setShowAddExpense(false);
            setEditingExpense(null);
          }}
          onSaved={() => {
            setShowAddExpense(false);
            setEditingExpense(null);
            void loadAll();
          }}
        />
      ) : null}
    </div>
  );
}
