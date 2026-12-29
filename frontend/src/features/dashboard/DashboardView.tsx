import { ArrowRight, Plus, Share2, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Skeleton } from '../../components/ui/Skeleton';
import { apiFetch, getStoredTokens } from '../../lib/api';
import { SUPPORTED_CURRENCIES } from '../../lib/currencies';
import { formatMinor } from '../../lib/money';
import type { UserProfile } from '../auth/AuthView';

export interface GroupCardItem {
  id: string;
  name: string;
  type: string;
  currencyCode: string;
  minorUnitDigits: number;
  isArchived: boolean;
  myRole: string;
  memberCount: number;
  expenseCount: number;
  pendingCount: number;
  myBalanceMinor: string;
  unreadChatCount: number;
}

interface DashboardSummary {
  currencyTotals: Array<{
    currencyCode: string;
    totalOwedMinor: string;
    totalReceivableMinor: string;
  }>;
  pendingApprovalsCount: number;
  outgoingPendingCount: number;
  dueMonthsSummary?: Array<{
    groupId: string;
    groupName: string;
    currencyCode: string;
    minorUnitDigits: number;
    month: string;
    monthLabel: string;
    netBalanceMinor: string;
    owedMinor: string;
    receivableMinor: string;
  }>;
  recentActivities: Array<{
    id: string;
    action: string;
    summary: string;
    createdAt: string;
    actor: { fullName: string };
    group: { id: string; name: string };
  }>;
}

interface DashboardViewProps {
  user: UserProfile;
  onOpenGroup: (groupId: string) => void;
  onOpenSettlements: () => void;
}

export function DashboardView({ user, onOpenGroup, onOpenSettlements }: DashboardViewProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [groups, setGroups] = useState<GroupCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('ROOM_SHARING');
  const [newCurrency, setNewCurrency] = useState(user.defaultCurrency || 'INR');
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, grpRes] = await Promise.all([
        apiFetch<DashboardSummary>('/ledger/dashboard-summary'),
        apiFetch<GroupCardItem[]>('/groups'),
      ]);
      setSummary(sumRes);
      setGroups(grpRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) return;
    const socket = io('/ws', { auth: { token: tokens.accessToken } });
    socket.on('group:updated', () => void load());
    socket.on('notification', () => void load());
    return () => {
      socket.disconnect();
    };
  }, [load]);

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const meta = SUPPORTED_CURRENCIES.find((c) => c.code === newCurrency);
      const created = await apiFetch<{ id: string }>('/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          type: newType,
          currencyCode: newCurrency,
          minorUnitDigits: meta?.minorDigits ?? 2,
        }),
      });
      setNewName('');
      setShowCreate(false);
      onOpenGroup(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group');
    }
  }

  async function handleJoinGroup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      let code = joinCode.trim();
      if (code.includes('invite=')) {
        code = new URL(code).searchParams.get('invite') ?? code;
      }
      const res = await apiFetch<{ groupId: string }>('/groups/join', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setJoinCode('');
      setShowJoin(false);
      onOpenGroup(res.groupId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid invite code');
    }
  }

  const primaryCurrency =
    summary?.currencyTotals[0]?.currencyCode ?? user.defaultCurrency ?? 'INR';
  const totals = summary?.currencyTotals ?? [
    { currencyCode: primaryCurrency, totalOwedMinor: '0', totalReceivableMinor: '0' },
  ];

  return (
    <div className="space-y-5">
      {/* Welcome & Profile */}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-base font-bold text-white">
            {user.fullName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold sm:text-lg">
              Welcome, {user.fullName}
            </h2>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              Default currency: {user.defaultCurrency || 'INR'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" /> Create Group
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setShowJoin((v) => !v)}>
            <Share2 className="h-4 w-4" /> Join Group
          </Button>
        </div>
      </Card>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-owed-50 px-4 py-2.5 text-xs font-medium text-owed-700">
          {error}
        </div>
      ) : null}

      {showCreate ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold">Create New Group</h3>
          <form onSubmit={(e) => void handleCreateGroup(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              type="text"
              required
              placeholder="Group name (e.g. Goa Trip)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 sm:col-span-2"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ROOM_SHARING">Room Sharing</option>
              <option value="TRAVEL_TRIPS">Travel & Trips</option>
              <option value="FAMILY">Family</option>
              <option value="FRIENDS">Friends</option>
              <option value="OFFICE">Office</option>
              <option value="EVENTS">Events</option>
              <option value="CUSTOM">Custom</option>
            </select>
            <select
              value={newCurrency}
              onChange={(e) => setNewCurrency(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button type="submit" className="sm:col-span-4">
              Create & Open Group
            </Button>
          </form>
        </Card>
      ) : null}

      {showJoin ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold">Join Group with Invite Link or Code</h3>
          <form onSubmit={(e) => void handleJoinGroup(e)} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              required
              placeholder="Paste invite link or code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <Button type="submit">Join Group</Button>
          </form>
        </Card>
      ) : null}

      {/* Financial Totals (Separated by currency, never mixed) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total I Owe</p>
          {loading ? (
            <Skeleton className="mt-2 h-7 w-28" />
          ) : (
            <div className="mt-1 space-y-1">
              {totals.map((t) => (
                <p key={t.currencyCode} className="text-xl font-bold tabular-nums text-owed-600">
                  {formatMinor(t.totalOwedMinor, t.currencyCode)}
                </p>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Others Owe Me
          </p>
          {loading ? (
            <Skeleton className="mt-2 h-7 w-28" />
          ) : (
            <div className="mt-1 space-y-1">
              {totals.map((t) => (
                <p
                  key={t.currencyCode}
                  className="text-xl font-bold tabular-nums text-receivable-600"
                >
                  {formatMinor(t.totalReceivableMinor, t.currencyCode)}
                </p>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Pending Settlement Requests
          </p>
          <div className="mt-1 flex items-center justify-between">
            <p className="text-xl font-bold tabular-nums text-pending-600">
              {(summary?.pendingApprovalsCount ?? 0) + (summary?.outgoingPendingCount ?? 0)}
            </p>
            <Button size="sm" variant="secondary" onClick={onOpenSettlements}>
              Review
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {summary?.pendingApprovalsCount ?? 0} awaiting your approval
          </p>
        </Card>
      </div>

      {/* Month-Wise Pending Dues Across Groups */}
      {summary?.dueMonthsSummary && summary.dueMonthsSummary.length > 0 ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Month-Wise Pending Dues
              </h3>
              <p className="text-xs text-slate-500">
                Months with unsettled balances across your groups
              </p>
            </div>
            <Badge tone="pending">{summary.dueMonthsSummary.length} due item(s)</Badge>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {summary.dueMonthsSummary.map((d) => {
              const net = BigInt(d.netBalanceMinor);
              return (
                <button
                  key={`${d.groupId}-${d.month}`}
                  type="button"
                  onClick={() => onOpenGroup(d.groupId)}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {d.groupName} · <span className="text-brand-600">{d.monthLabel}</span>
                    </p>
                    <p className="text-xs text-slate-500">Tap to view or settle this month</p>
                  </div>
                  <Badge tone={net < 0n ? 'owed' : 'receivable'}>
                    {net < 0n
                      ? `You owe ${formatMinor(d.owedMinor, d.currencyCode, d.minorUnitDigits)}`
                      : `Gets ${formatMinor(d.receivableMinor, d.currencyCode, d.minorUnitDigits)}`}
                  </Badge>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Clickable My Groups Cards */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">My Groups ({groups.length})</h3>
        </div>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
          </div>
        ) : groups.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No groups yet. Click <strong>Create Group</strong> or <strong>Join Group</strong> above.
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((g) => {
              const bal = BigInt(g.myBalanceMinor || '0');
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onOpenGroup(g.id)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-all hover:border-brand-500 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-700/20 dark:text-blue-300">
                        <Users className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold group-hover:text-brand-600">
                          {g.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {g.type.replace(/_/g, ' ')} · {g.memberCount} members · {g.currencyCode}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
                  </div>

                  <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <Badge tone={bal > 0n ? 'receivable' : bal < 0n ? 'owed' : 'neutral'}>
                      {bal > 0n
                        ? `Owed ${formatMinor(bal, g.currencyCode, g.minorUnitDigits)}`
                        : bal < 0n
                          ? `You owe ${formatMinor(-bal, g.currencyCode, g.minorUnitDigits)}`
                          : 'Settled'}
                    </Badge>
                    <div className="flex gap-1.5">
                      {g.pendingCount > 0 ? (
                        <Badge tone="pending">{g.pendingCount} pending</Badge>
                      ) : null}
                      {g.unreadChatCount > 0 ? (
                        <Badge tone="brand">{g.unreadChatCount} msg</Badge>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Financial Activity */}
      <Card>
        <h3 className="mb-3 text-sm font-bold">Recent Activity</h3>
        {!summary || summary.recentActivities.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No recent activity yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {summary.recentActivities.map((a) => (
              <div
                key={a.id}
                onClick={() => onOpenGroup(a.group.id)}
                className="flex cursor-pointer items-center justify-between gap-3 py-2.5 text-sm hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{a.summary}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {a.group.name} · {a.actor.fullName} · {a.createdAt.slice(0, 10)}
                  </p>
                </div>
                <Badge tone="neutral">{a.action.replace(/_/g, ' ')}</Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
