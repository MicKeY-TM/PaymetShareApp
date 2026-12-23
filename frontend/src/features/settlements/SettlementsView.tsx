import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch, getStoredTokens } from '../../lib/api';
import { formatMinor } from '../../lib/money';

interface SettlementItem {
  id: string;
  groupId: string;
  debtorId: string;
  creditorId: string;
  amountMinor: string;
  currencyCode: string;
  status: string;
  paymentMethod: string | null;
  version: number;
  debtor?: { id: string; fullName: string };
  creditor?: { id: string; fullName: string };
  group?: { id: string; name: string };
}

function statusTone(status: string): BadgeTone {
  if (status === 'APPROVED') return 'receivable';
  if (status === 'PENDING_APPROVAL') return 'pending';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'owed';
  return 'neutral';
}

export function SettlementsView({ currentUserId }: { currentUserId: string }) {
  const [groups, setGroups] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [settlements, setSettlements] = useState<SettlementItem[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<SettlementItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [gList, pending] = await Promise.all([
      apiFetch<Array<{ id: string; name: string }>>('/groups'),
      apiFetch<SettlementItem[]>('/settlements/pending-approvals'),
    ]);
    setGroups(gList);
    setPendingApprovals(pending);
    const gid = selectedGroupId || gList[0]?.id || '';
    if (gid) {
      setSelectedGroupId(gid);
      const list = await apiFetch<SettlementItem[]>(`/settlements/group/${gid}`);
      setSettlements(list);
    }
  }, [selectedGroupId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) return;
    const socket = io('/ws', { auth: { token: tokens.accessToken } });
    if (selectedGroupId) {
      socket.emit('group:subscribe', { groupId: selectedGroupId });
    }
    socket.on('group:updated', () => void load());
    socket.on('notification', () => void load());
    return () => {
      socket.disconnect();
    };
  }, [selectedGroupId, load]);

  async function markPaid(s: SettlementItem) {
    setError(null);
    try {
      await apiFetch(`/settlements/${s.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({ paymentMethod, version: s.version }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark paid');
    }
  }

  async function approve(s: SettlementItem) {
    setError(null);
    try {
      await apiFetch(`/settlements/${s.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ version: s.version }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve');
    }
  }

  async function reject(s: SettlementItem) {
    setError(null);
    try {
      await apiFetch(`/settlements/${s.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ version: s.version, reason: 'Payment not received' }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject');
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-owed-50 px-4 py-2 text-sm text-owed-700">
          {error}
        </div>
      ) : null}

      <Card>
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          Approval Requests Waiting on You ({pendingApprovals.length})
        </h3>
        {pendingApprovals.length === 0 ? (
          <p className="text-sm text-slate-500">No incoming payment confirmations pending.</p>
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-pending-50 p-3"
              >
                <div className="text-sm">
                  <p className="font-semibold text-slate-900">
                    {s.debtor?.fullName} marked{' '}
                    {formatMinor(s.amountMinor, s.currencyCode)} as paid
                  </p>
                  <p className="text-xs text-slate-600">
                    Group: {s.group?.name} · Method: {s.paymentMethod} (Not posted to ledger until approved)
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void approve(s)}>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void reject(s)}>
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">Group Settlements</h3>
          <div className="flex items-center gap-2">
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="bKash / Mobile">bKash / Mobile</option>
              <option value="Cash">Cash</option>
            </select>
            <select
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {settlements.length === 0 ? (
          <p className="text-sm text-slate-500">No settlements in this group yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {settlements.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">
                    {s.debtor?.fullName} → {s.creditor?.fullName}{' '}
                    <Badge tone={statusTone(s.status)}>{s.status}</Badge>
                  </p>
                  <p className="text-xs font-bold tabular-nums text-slate-700">
                    {formatMinor(s.amountMinor, s.currencyCode)}
                    {s.paymentMethod ? ` · ${s.paymentMethod}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  {s.debtorId === currentUserId &&
                  (s.status === 'UNPAID' || s.status === 'PAYMENT_REQUESTED') ? (
                    <Button size="sm" onClick={() => void markPaid(s)}>
                      Mark as Paid
                    </Button>
                  ) : null}
                  {s.creditorId === currentUserId && s.status === 'PENDING_APPROVAL' ? (
                    <>
                      <Button size="sm" onClick={() => void approve(s)}>
                        Approve
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => void reject(s)}>
                        Reject
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
