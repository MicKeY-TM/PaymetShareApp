import { X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { apiFetch, saveOfflineDraft } from '../../lib/api';
import { formatMinor, parseMajorToMinor } from '../../lib/money';

interface MemberOption {
  userId: string;
  fullName: string;
}

interface AddExpenseModalProps {
  groupId: string;
  currencyCode: string;
  minorUnitDigits: number;
  currentUserId: string;
  members: MemberOption[];
  onClose: () => void;
  onSaved: () => void;
}

type SplitMethodType =
  | 'EQUAL'
  | 'UNEQUAL'
  | 'PERCENTAGE'
  | 'SHARES'
  | 'SELECTED'
  | 'CUSTOM'
  | 'PERSONAL';

function allocateWeightsClient(totalMinor: bigint, weights: bigint[]): bigint[] {
  const totalWeight = weights.reduce((a, b) => a + b, 0n);
  if (totalWeight <= 0n || totalMinor <= 0n) return weights.map(() => 0n);
  const base = weights.map((w) => (totalMinor * w) / totalWeight);
  let rem = totalMinor - base.reduce((a, b) => a + b, 0n);
  const res = [...base];
  let idx = 0;
  while (rem > 0n) {
    if (weights[idx] > 0n) {
      res[idx] += 1n;
      rem -= 1n;
    }
    idx = (idx + 1) % res.length;
  }
  return res;
}

export function AddExpenseModal({
  groupId,
  currencyCode,
  minorUnitDigits,
  currentUserId,
  members,
  onClose,
  onSaved,
}: AddExpenseModalProps) {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Meals');
  const [description, setDescription] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [splitMethod, setSplitMethod] = useState<SplitMethodType>('EQUAL');
  const [multiPayer, setMultiPayer] = useState(false);
  const [singlePayerId, setSinglePayerId] = useState(currentUserId);
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(members.map((m) => [m.userId, true])),
  );
  const [exactAmounts, setExactAmounts] = useState<Record<string, string>>({});
  const [percentages, setPercentages] = useState<Record<string, string>>({});
  const [shares, setShares] = useState<Record<string, string>>(() =>
    Object.fromEntries(members.map((m) => [m.userId, '1'])),
  );
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.userId.localeCompare(b.userId)),
    [members],
  );

  const preview = useMemo(() => {
    try {
      if (!amount.trim()) return { valid: false, totalMinor: 0n, rows: [], note: 'Enter amount' };
      const totalMinor = parseMajorToMinor(amount, minorUnitDigits);
      if (totalMinor <= 0n) return { valid: false, totalMinor: 0n, rows: [], note: 'Amount > 0' };

      if (splitMethod === 'PERSONAL') {
        return {
          valid: true,
          totalMinor,
          rows: [{ userId: currentUserId, name: 'You (Personal)', minor: totalMinor }],
          note: 'Personal expense (does not affect other members)',
        };
      }

      if (splitMethod === 'EQUAL' || splitMethod === 'SELECTED') {
        const active = sortedMembers.filter((m) =>
          splitMethod === 'SELECTED' ? selectedIds[m.userId] !== false : true,
        );
        if (active.length === 0) {
          return { valid: false, totalMinor, rows: [], note: 'Select at least 1 member' };
        }
        const alloc = allocateWeightsClient(
          totalMinor,
          active.map(() => 1n),
        );
        return {
          valid: true,
          totalMinor,
          rows: active.map((m, i) => ({ userId: m.userId, name: m.fullName, minor: alloc[i] })),
          note: `Split equally among ${active.length} member(s)`,
        };
      }

      if (splitMethod === 'PERCENTAGE') {
        const bps = sortedMembers.map((m) =>
          Math.round(Number(percentages[m.userId] || '0') * 100),
        );
        const sumBps = bps.reduce((a, b) => a + b, 0);
        if (sumBps !== 10000) {
          return {
            valid: false,
            totalMinor,
            rows: [],
            note: `Percentages sum to ${(sumBps / 100).toFixed(2)}% (must equal 100%)`,
          };
        }
        const alloc = allocateWeightsClient(
          totalMinor,
          bps.map((b) => BigInt(b)),
        );
        return {
          valid: true,
          totalMinor,
          rows: sortedMembers.map((m, i) => ({
            userId: m.userId,
            name: m.fullName,
            minor: alloc[i],
          })),
          note: '100% allocated',
        };
      }

      if (splitMethod === 'SHARES') {
        const milli = sortedMembers.map((m) => Math.round(Number(shares[m.userId] || '0') * 1000));
        if (milli.some((v) => v < 0) || milli.reduce((a, b) => a + b, 0) <= 0) {
          return { valid: false, totalMinor, rows: [], note: 'Enter valid share weights' };
        }
        const alloc = allocateWeightsClient(
          totalMinor,
          milli.map((v) => BigInt(v)),
        );
        return {
          valid: true,
          totalMinor,
          rows: sortedMembers.map((m, i) => ({
            userId: m.userId,
            name: m.fullName,
            minor: alloc[i],
          })),
          note: 'Proportional shares allocated',
        };
      }

      // UNEQUAL or CUSTOM
      const rows = sortedMembers.map((m) => {
        const val = exactAmounts[m.userId]?.trim() || '0';
        return {
          userId: m.userId,
          name: m.fullName,
          minor: parseMajorToMinor(val, minorUnitDigits),
        };
      });
      const sum = rows.reduce((a, r) => a + r.minor, 0n);
      if (sum !== totalMinor) {
        return {
          valid: false,
          totalMinor,
          rows,
          note: `Allocated ${formatMinor(sum, currencyCode, minorUnitDigits)} != ${formatMinor(totalMinor, currencyCode, minorUnitDigits)}`,
        };
      }
      return { valid: true, totalMinor, rows, note: 'Exact amounts match total' };
    } catch (err) {
      return {
        valid: false,
        totalMinor: 0n,
        rows: [],
        note: err instanceof Error ? err.message : 'Invalid input',
      };
    }
  }, [
    amount,
    currencyCode,
    currentUserId,
    exactAmounts,
    minorUnitDigits,
    percentages,
    selectedIds,
    shares,
    sortedMembers,
    splitMethod,
  ]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!preview.valid) {
      setError(preview.note);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const totalMinor = preview.totalMinor;
      let payers: Array<{ userId: string; paidAmountMinor: string }>;
      if (!multiPayer) {
        payers = [{ userId: singlePayerId, paidAmountMinor: totalMinor.toString() }];
      } else {
        payers = sortedMembers
          .map((m) => {
            const raw = payerAmounts[m.userId]?.trim() || '0';
            const minor = parseMajorToMinor(raw, minorUnitDigits);
            return { userId: m.userId, paidAmountMinor: minor.toString(), minor };
          })
          .filter((p) => p.minor > 0n)
          .map(({ userId, paidAmountMinor }) => ({ userId, paidAmountMinor }));

        const payerSum = payers.reduce((a, p) => a + BigInt(p.paidAmountMinor), 0n);
        if (payerSum !== totalMinor) {
          throw new Error('Total paid by payers must equal expense amount');
        }
      }

      const splits =
        splitMethod === 'PERSONAL'
          ? [{ userId: currentUserId }]
          : splitMethod === 'EQUAL'
            ? sortedMembers.map((m) => ({ userId: m.userId }))
            : splitMethod === 'SELECTED'
              ? sortedMembers.map((m) => ({
                  userId: m.userId,
                  isParticipant: selectedIds[m.userId] !== false,
                }))
              : splitMethod === 'PERCENTAGE'
                ? sortedMembers.map((m) => ({
                    userId: m.userId,
                    percentageBps: Math.round(Number(percentages[m.userId] || '0') * 100),
                  }))
                : splitMethod === 'SHARES'
                  ? sortedMembers.map((m) => ({
                      userId: m.userId,
                      shareWeight: Number(shares[m.userId] || '0'),
                    }))
                  : preview.rows.map((r) => ({
                      userId: r.userId,
                      owedAmountMinor: r.minor.toString(),
                    }));

      const idempotencyKey = crypto.randomUUID();
      const payload = {
        groupId,
        title: title.trim(),
        description: description.trim() || undefined,
        amountMinor: totalMinor.toString(),
        currencyCode,
        category,
        expenseDate: new Date(expenseDate).toISOString(),
        splitMethod,
        isPersonalOnly: splitMethod === 'PERSONAL',
        idempotencyKey,
        payers,
        splits,
      };

      if (!navigator.onLine) {
        saveOfflineDraft({ idempotencyKey, createdAt: new Date().toISOString(), payload });
        onSaved();
        return;
      }

      const created = await apiFetch<{ id: string }>('/expenses', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (receiptFile) {
        const fd = new FormData();
        fd.append('file', receiptFile);
        await apiFetch(`/expenses/${created.id}/receipt`, { method: 'POST', body: fd });
      }

      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-4 shadow-xl dark:bg-slate-900 sm:rounded-3xl sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Add Expense ({currencyCode})</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error ? (
          <div className="mb-4 rounded-xl border border-rose-200 bg-owed-50 px-3.5 py-2.5 text-xs font-medium text-owed-700">
            {error}
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Dinner, Hotel, Cab"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Amount ({currencyCode})</label>
              <input
                type="text"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Category</label>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Date</label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Description (optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes about this expense"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          {/* Paid By */}
          <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold">Paid By</span>
              <button
                type="button"
                onClick={() => setMultiPayer((v) => !v)}
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                {multiPayer ? 'Switch to Single Payer' : 'Multiple Payers'}
              </button>
            </div>
            {!multiPayer ? (
              <select
                value={singlePayerId}
                onChange={(e) => setSinglePayerId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                {sortedMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.fullName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-2">
                {sortedMembers.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">{m.fullName}</span>
                    <input
                      type="text"
                      placeholder="0.00"
                      value={payerAmounts[m.userId] ?? ''}
                      onChange={(e) =>
                        setPayerAmounts((p) => ({ ...p, [m.userId]: e.target.value }))
                      }
                      className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Split Method */}
          <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
            <label className="mb-2 block text-xs font-bold">Split Method</label>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(
                [
                  ['EQUAL', 'Equal'],
                  ['UNEQUAL', 'Unequal'],
                  ['PERCENTAGE', 'Percentage %'],
                  ['SHARES', 'Shares'],
                  ['SELECTED', 'Selected'],
                  ['CUSTOM', 'Custom'],
                  ['PERSONAL', 'Personal'],
                ] as const
              ).map(([method, label]) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setSplitMethod(method)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    splitMethod === method
                      ? 'border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-blue-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {splitMethod === 'SELECTED' ? (
              <div className="space-y-1.5">
                {sortedMembers.map((m) => (
                  <label key={m.userId} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedIds[m.userId] !== false}
                      onChange={(e) =>
                        setSelectedIds((p) => ({ ...p, [m.userId]: e.target.checked }))
                      }
                    />
                    <span>{m.fullName}</span>
                  </label>
                ))}
              </div>
            ) : null}

            {splitMethod === 'PERCENTAGE' ? (
              <div className="space-y-2">
                {sortedMembers.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2 text-xs">
                    <span>{m.fullName}</span>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="%"
                      value={percentages[m.userId] ?? ''}
                      onChange={(e) =>
                        setPercentages((p) => ({ ...p, [m.userId]: e.target.value }))
                      }
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                ))}
              </div>
            ) : null}

            {splitMethod === 'SHARES' ? (
              <div className="space-y-2">
                {sortedMembers.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2 text-xs">
                    <span>{m.fullName}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={shares[m.userId] ?? '1'}
                      onChange={(e) => setShares((p) => ({ ...p, [m.userId]: e.target.value }))}
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                ))}
              </div>
            ) : null}

            {splitMethod === 'UNEQUAL' || splitMethod === 'CUSTOM' ? (
              <div className="space-y-2">
                {sortedMembers.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2 text-xs">
                    <span>{m.fullName}</span>
                    <input
                      type="text"
                      placeholder="0.00"
                      value={exactAmounts[m.userId] ?? ''}
                      onChange={(e) =>
                        setExactAmounts((p) => ({ ...p, [m.userId]: e.target.value }))
                      }
                      className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                ))}
              </div>
            ) : null}

            {/* Live Calculation Preview */}
            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/70">
              <p
                className={`font-semibold ${
                  preview.valid ? 'text-receivable-700' : 'text-pending-700'
                }`}
              >
                {preview.note}
              </p>
              {preview.rows.length > 0 ? (
                <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {preview.rows.map((r) => (
                    <div key={r.userId} className="flex justify-between">
                      <span className="truncate">{r.name}</span>
                      <span className="font-bold tabular-nums">
                        {formatMinor(r.minor, currencyCode, minorUnitDigits)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Receipt Attachment (optional)</label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-slate-600"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || !preview.valid}>
              {submitting ? 'Saving...' : 'Save Expense'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
