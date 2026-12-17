import { ArrowRight, Plus, Share2, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch } from '../../lib/api';
import { SUPPORTED_CURRENCIES } from '../../lib/currencies';
import { formatMinor } from '../../lib/money';
import type { GroupCardItem } from '../dashboard/DashboardView';

export function GroupsListView({
  defaultCurrency,
  onOpenGroup,
}: {
  defaultCurrency: string;
  onOpenGroup: (groupId: string) => void;
}) {
  const [groups, setGroups] = useState<GroupCardItem[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupType, setNewGroupType] = useState('ROOM_SHARING');
  const [newGroupCurrency, setNewGroupCurrency] = useState(defaultCurrency || 'INR');
  const [joinCode, setJoinCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') ?? '';
  });
  const [error, setError] = useState<string | null>(null);

  const loadGroups = useCallback(async () => {
    const list = await apiFetch<GroupCardItem[]>('/groups');
    setGroups(list);
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const meta = SUPPORTED_CURRENCIES.find((c) => c.code === newGroupCurrency);
      const created = await apiFetch<{ id: string }>('/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newGroupName,
          type: newGroupType,
          currencyCode: newGroupCurrency,
          minorUnitDigits: meta?.minorDigits ?? 2,
        }),
      });
      setNewGroupName('');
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
      window.history.replaceState({}, '', '/groups');
      onOpenGroup(res.groupId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join group');
    }
  }

  return (
    <div className="space-y-5">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-owed-50 px-4 py-2.5 text-xs font-medium text-owed-700">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-600" />
            <h3 className="text-sm font-bold">Create New Group</h3>
          </div>
          <form onSubmit={(e) => void handleCreateGroup(e)} className="space-y-2.5">
            <input
              type="text"
              required
              placeholder="Group name (e.g. Goa Trip, Flat 4B)"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={newGroupType}
                onChange={(e) => setNewGroupType(e.target.value)}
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
                value={newGroupCurrency}
                onChange={(e) => setNewGroupCurrency(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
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
            <h3 className="text-sm font-bold">Join Group by Link or Code</h3>
          </div>
          <form onSubmit={(e) => void handleJoinGroup(e)} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              required
              placeholder="Paste invite link or code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <Button type="submit" variant="secondary">
              Join Group
            </Button>
          </form>
        </Card>
      </div>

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
                <div className="min-w-0">
                  <p className="truncate text-base font-bold group-hover:text-brand-600">
                    {g.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {g.type.replace(/_/g, ' ')} · {g.memberCount} members · {g.currencyCode}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
              </div>

              <div className="mt-4 flex w-full items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                <Badge tone={bal > 0n ? 'receivable' : bal < 0n ? 'owed' : 'neutral'}>
                  {bal > 0n
                    ? `Owed ${formatMinor(bal, g.currencyCode, g.minorUnitDigits)}`
                    : bal < 0n
                      ? `You owe ${formatMinor(-bal, g.currencyCode, g.minorUnitDigits)}`
                      : 'Settled'}
                </Badge>
                {g.unreadChatCount > 0 ? <Badge tone="brand">{g.unreadChatCount} msg</Badge> : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
