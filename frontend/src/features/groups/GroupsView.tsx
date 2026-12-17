import { Archive, Plus, Receipt, Share2, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch, saveOfflineDraft } from '../../lib/api';
import { SUPPORTED_CURRENCIES } from '../../lib/currencies';
import { formatMinor, parseMajorToMinor } from '../../lib/money';

interface GroupSummary {
  id: string;
  name: string;
  type: string;
  currencyCode: string;
  minorUnitDigits: number;
  isArchived: boolean;
  myRole: string;
  memberCount: number;
  expenseCount: number;
}

interface GroupDetail {
  id: string;
  name: string;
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
  currencyCode: string;
  minorUnitDigits: number;
  zeroSumVerified: boolean;
  balances: Array<{
    userId: string;
    fullName: string;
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
  title: string;
  amountMinor: string;
  currencyCode: string;
  category: string;
  splitMethod: string;
  status: string;
  expenseDate: string;
}

export function GroupsView({ currentUserId }: { currentUserId: string }) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [ledger, setLedger] = useState<LedgerBalanceResponse | null>(null);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupType, setNewGroupType] = useState('ROOM_SHARING');
  const [newGroupCurrency, setNewGroupCurrency] = useState('INR');
  const [joinCode, setJoinCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') ?? '';
  });
  const [generatedInvite, setGeneratedInvite] = useState<string | null>(null);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState('Meals');
  const [splitMethod, setSplitMethod] = useState('EQUAL');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadGroups = useCallback(async () => {
    const list = await apiFetch<GroupSummary[]>('/groups');
    setGroups(list);
    if (!selectedGroupId && list.length > 0) {
      setSelectedGroupId(list[0].id);
    } else if (list.length === 0) {
      setSelectedGroupId(null);
      setDetail(null);
      setLedger(null);
      setExpenses([]);
    }
  }, [selectedGroupId]);

  const loadGroupDetail = useCallback(async (gid: string) => {
    const [d, l, ex] = await Promise.all([
      apiFetch<GroupDetail>(`/groups/${gid}`),
      apiFetch<LedgerBalanceResponse>(`/ledger/group/${gid}/balances`),
      apiFetch<ExpenseItem[]>(`/expenses/group/${gid}`),
    ]);
    setDetail(d);
    setLedger(l);
    setExpenses(ex);
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (selectedGroupId) {
      void loadGroupDetail(selectedGroupId);
    }
  }, [selectedGroupId, loadGroupDetail]);

  const myRole = detail?.members.find((m) => m.userId === currentUserId)?.role;
  const isAdminOrOwner = myRole === 'OWNER' || myRole === 'ADMIN';

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const currencyMeta = SUPPORTED_CURRENCIES.find((c) => c.code === newGroupCurrency);
      const created = await apiFetch<{ id: string }>('/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newGroupName,
          type: newGroupType,
          currencyCode: newGroupCurrency,
          minorUnitDigits: currencyMeta?.minorDigits ?? 2,
        }),
      });
      setNewGroupName('');
      setSelectedGroupId(created.id);
      setMessage('Group created successfully!');
      await loadGroups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group');
    }
  }

  async function handleJoinGroup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      let codeToUse = joinCode.trim();
      if (codeToUse.includes('invite=')) {
        const parsed = new URL(codeToUse);
        codeToUse = parsed.searchParams.get('invite') ?? codeToUse;
      }
      const res = await apiFetch<{ groupId: string }>('/groups/join', {
        method: 'POST',
        body: JSON.stringify({ code: codeToUse }),
      });
      setJoinCode('');
      window.history.replaceState({}, '', window.location.pathname);
      setSelectedGroupId(res.groupId);
      setMessage('Joined group successfully!');
      await loadGroups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join group');
    }
  }

  async function handleCreateInvite() {
    if (!selectedGroupId) return;
    setError(null);
    try {
      const res = await apiFetch<{ inviteCode: string }>(`/groups/${selectedGroupId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ maxUses: 20 }),
      });
      setGeneratedInvite(res.inviteCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invitation');
    }
  }

  async function handleToggleArchive() {
    if (!detail) return;
    await apiFetch(`/groups/${detail.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: !detail.isArchived }),
    });
    setMessage(detail.isArchived ? 'Group reopened.' : 'Trip/Group marked as ended.');
    await loadGroups();
    await loadGroupDetail(detail.id);
  }

  async function handleDeleteGroup() {
    if (!detail) return;
    if (!window.confirm(`Delete "${detail.name}" permanently? This removes all its test data.`)) {
      return;
    }
    await apiFetch(`/groups/${detail.id}`, { method: 'DELETE' });
    setMessage(`Group "${detail.name}" deleted.`);
    setSelectedGroupId(null);
    await loadGroups();
  }

  async function handleRemoveMember(targetUserId: string) {
    if (!detail) return;
    await apiFetch(`/groups/${detail.id}/members/${targetUserId}`, { method: 'DELETE' });
    await loadGroupDetail(detail.id);
  }

  async function handleAddExpense(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setMessage(null);
    try {
      const amountMinor = parseMajorToMinor(expAmount, detail.minorUnitDigits).toString();
      const idempotencyKey = crypto.randomUUID();
      const payload = {
        groupId: detail.id,
        title: expTitle,
        amountMinor,
        currencyCode: detail.currencyCode,
        category: expCategory,
        expenseDate: new Date().toISOString(),
        splitMethod,
        isPersonalOnly: splitMethod === 'PERSONAL',
        idempotencyKey,
        payers: [{ userId: currentUserId, paidAmountMinor: amountMinor }],
        splits:
          splitMethod === 'PERSONAL'
            ? [{ userId: currentUserId }]
            : detail.members.map((m) => ({ userId: m.userId })),
      };

      if (!navigator.onLine) {
        saveOfflineDraft({
          idempotencyKey,
          createdAt: new Date().toISOString(),
          payload,
        });
        setMessage('Offline: expense saved as a local draft and will sync when online.');
        setExpTitle('');
        setExpAmount('');
        return;
      }

      await apiFetch('/expenses', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setExpTitle('');
      setExpAmount('');
      setMessage('Expense recorded and ledger updated.');
      await loadGroupDetail(detail.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create expense');
    }
  }

  async function handleReverseExpense(expenseId: string) {
    if (!detail) return;
    await apiFetch(`/expenses/${expenseId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'User requested reversal' }),
    });
    await loadGroupDetail(detail.id);
  }

  async function handleCreateSettlement(fromUserId: string, toUserId: string, amountMinor: string) {
    if (!detail) return;
    await apiFetch('/settlements', {
      method: 'POST',
      body: JSON.stringify({
        groupId: detail.id,
        debtorId: fromUserId,
        creditorId: toUserId,
        amountMinor,
        idempotencyKey: crypto.randomUUID(),
        note: 'Suggested settlement',
      }),
    });
    setMessage('Settlement created! Open Settle tab to mark as paid or approve.');
  }

  const inviteLink = generatedInvite
    ? `${window.location.origin}/?invite=${generatedInvite}`
    : null;

  return (
    <div className="space-y-5">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-owed-50 px-4 py-2.5 text-sm font-medium text-owed-700">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="rounded-xl border border-emerald-200 bg-receivable-50 px-4 py-2.5 text-sm font-medium text-receivable-700">
          {message}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-600" />
            <h3 className="text-sm font-bold text-slate-900">Create New Group</h3>
          </div>
          <form onSubmit={(e) => void handleCreateGroup(e)} className="space-y-2.5">
            <input
              type="text"
              required
              placeholder="Group name (e.g. Goa Trip, Flat 4B)"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={newGroupType}
                onChange={(e) => setNewGroupType(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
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
                value={newGroupCurrency}
                onChange={(e) => setNewGroupCurrency(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" className="w-full">
              <Plus className="h-4 w-4" /> Create Group
            </Button>
          </form>
        </Card>

        <Card>
          <div className="mb-3 flex items-center gap-2">
            <Share2 className="h-4 w-4 text-brand-600" />
            <h3 className="text-sm font-bold text-slate-900">Your Groups & Join</h3>
          </div>
          <form onSubmit={(e) => void handleJoinGroup(e)} className="flex gap-2">
            <input
              type="text"
              required
              placeholder="Paste invite link or code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
            <Button type="submit" variant="secondary">
              Join
            </Button>
          </form>
          {groups.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGroupId(g.id)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    g.id === selectedGroupId
                      ? 'border-brand-600 bg-brand-50 text-brand-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {g.name} ({g.currencyCode}){g.isArchived ? ' · Ended' : ''}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              No groups yet. Create one or join with an invite code/link.
            </p>
          )}
        </Card>
      </div>

      {detail ? (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{detail.name}</h2>
                  {detail.isArchived ? <Badge tone="pending">Trip Ended</Badge> : null}
                </div>
                <p className="text-xs text-slate-500">
                  {detail.members.length} active members · Currency: {detail.currencyCode} ·{' '}
                  {ledger?.zeroSumVerified ? 'Ledger Zero-Sum Verified' : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {isAdminOrOwner ? (
                  <>
                    <Button variant="secondary" size="sm" onClick={() => void handleCreateInvite()}>
                      Invite People
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void handleToggleArchive()}>
                      <Archive className="h-4 w-4" />
                      {detail.isArchived ? 'Reopen' : 'End Trip'}
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => void handleDeleteGroup()}>
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </Button>
                  </>
                ) : null}
              </div>
            </div>

            {generatedInvite && inviteLink ? (
              <div className="mt-3 space-y-2 rounded-xl border border-blue-200 bg-brand-50 p-3 text-xs text-brand-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="truncate">
                    Invite Link: <code className="font-bold">{inviteLink}</code>
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void navigator.clipboard?.writeText(inviteLink)}
                  >
                    Copy Link
                  </Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Or Invite Code: <code className="font-bold">{generatedInvite}</code>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void navigator.clipboard?.writeText(generatedInvite)}
                  >
                    Copy Code
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap gap-2">
              {detail.members.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-slate-800">{m.user.fullName}</span>
                  <Badge tone={m.role === 'OWNER' ? 'brand' : 'neutral'}>{m.role}</Badge>
                  {isAdminOrOwner && m.role !== 'OWNER' && m.userId !== currentUserId ? (
                    <button
                      type="button"
                      onClick={() => void handleRemoveMember(m.userId)}
                      className="ml-1 text-owed-600 hover:underline"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </Card>

          {!detail.isArchived ? (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Receipt className="h-4 w-4 text-brand-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Add Expense ({detail.currencyCode})
                </h3>
              </div>
              <form
                onSubmit={(e) => void handleAddExpense(e)}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
              >
                <input
                  type="text"
                  required
                  placeholder="Title (e.g. Dinner, Taxi)"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm lg:col-span-2"
                />
                <input
                  type="text"
                  required
                  placeholder={`Amount (${detail.currencyCode})`}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Category"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <select
                  value={splitMethod}
                  onChange={(e) => setSplitMethod(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                >
                  <option value="EQUAL">Equal Split</option>
                  <option value="PERSONAL">Personal Only</option>
                </select>
                <Button type="submit" className="sm:col-span-2 lg:col-span-5">
                  Save Expense
                </Button>
              </form>
            </Card>
          ) : null}

          {ledger ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <h3 className="mb-3 text-sm font-bold text-slate-900">Member Balances</h3>
                <div className="space-y-2.5">
                  {ledger.balances.map((b) => {
                    const net = BigInt(b.netBalanceMinor);
                    return (
                      <div key={b.userId} className="rounded-xl border border-slate-100 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">{b.fullName}</span>
                          <Badge tone={net > 0n ? 'receivable' : net < 0n ? 'owed' : 'neutral'}>
                            {formatMinor(b.netBalanceMinor, ledger.currencyCode, ledger.minorUnitDigits)}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{b.explanation}</p>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card>
                <h3 className="mb-3 text-sm font-bold text-slate-900">
                  Optimized Settlement Suggestions
                </h3>
                {ledger.suggestedSettlements.length === 0 ? (
                  <p className="text-sm text-slate-500">All balances are settled up!</p>
                ) : (
                  <div className="space-y-2.5">
                    {ledger.suggestedSettlements.map((s, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 text-sm"
                      >
                        <div>
                          <span className="font-semibold">{s.fromName}</span> pays{' '}
                          <span className="font-semibold">{s.toName}</span>
                          <p className="text-xs font-bold tabular-nums text-brand-600">
                            {formatMinor(s.amountMinor, ledger.currencyCode, ledger.minorUnitDigits)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void handleCreateSettlement(s.fromUserId, s.toUserId, s.amountMinor)
                          }
                        >
                          Create Request
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          ) : null}

          <Card>
            <h3 className="mb-3 text-sm font-bold text-slate-900">Expense History</h3>
            {expenses.length === 0 ? (
              <p className="text-sm text-slate-500">No expenses recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {ex.title}{' '}
                        {ex.status === 'REVERSED' ? <Badge tone="owed">Reversed</Badge> : null}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ex.expenseDate.slice(0, 10)} · {ex.category} · {ex.splitMethod}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold tabular-nums text-slate-900">
                        {formatMinor(ex.amountMinor, ex.currencyCode)}
                      </span>
                      {ex.status === 'POSTED' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleReverseExpense(ex.id)}
                        >
                          Reverse
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
