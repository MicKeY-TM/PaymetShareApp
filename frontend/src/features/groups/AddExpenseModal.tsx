import { X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { apiFetch, saveOfflineDraft } from '../../lib/api';
import { generateUuid } from '../../lib/id';
import { formatMinor, parseMajorToMinor } from '../../lib/money';

interface MemberOption {
  userId: string;
  fullName: string;
}

interface EditableExpense {
  id: string;
  title: string;
  description: string | null;
  amountMinor: string;
  category: string;
  splitMethod: string;
  isPersonalOnly: boolean;
  expenseDate: string;
  payers: Array<{ userId: string; paidAmountMinor: string }>;
  splits?: Array<{
    userId: string;
    owedAmountMinor: string;
    shareWeight: number | null;
    percentageBps: number | null;
    isParticipant: boolean;
  }>;
}

interface AddExpenseModalProps {
  groupId: string;
  currencyCode: string;
  minorUnitDigits: number;
  currentUserId: string;
  members: MemberOption[];
  initialExpense?: EditableExpense | null;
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
  initialExpense,
  onClose,
  onSaved,
}: AddExpenseModalProps) {
  const formatMinorForInput = (minorStr: string) => {
    const val = BigInt(minorStr || '0');
    if (minorUnitDigits === 0) return val.toString();
    const div = 10n ** BigInt(minorUnitDigits);
    return `${(val / div).toString()}.${(val % div).toString().padStart(minorUnitDigits, '0')}`;
  };

  const [title, setTitle] = useState(initialExpense?.title ?? '');
  const [amount, setAmount] = useState(
    initialExpense ? formatMinorForInput(initialExpense.amountMinor) : '',
  );
  const [category, setCategory] = useState(initialExpense?.category ?? 'Meals');
  const [description, setDescription] = useState(initialExpense?.description ?? '');
  const [expenseDate, setExpenseDate] = useState(
    initialExpense?.expenseDate ? initialExpense.expenseDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
  );
  const [splitMethod, setSplitMethod] = useState<SplitMethodType>(
    (initialExpense?.splitMethod as SplitMethodType) ?? 'EQUAL',
  );
  const [multiPayer, setMultiPayer] = useState((initialExpense?.payers?.length ?? 0) > 1);
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>(() =>
    initialExpense?.payers
      ? Object.fromEntries(
          initialExpense.payers.map((p) => [p.userId, formatMinorForInput(p.paidAmountMinor)]),
        )
      : {},
  );
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>(() =>
    initialExpense?.splits
      ? Object.fromEntries(
          members.map((m) => {
            const sp = initialExpense.splits?.find((s) => s.userId === m.userId);
            return [m.userId, sp ? sp.isParticipant : false];
          }),
        )
      : Object.fromEntries(members.map((m) => [m.userId, true])),
  );
  const [exactAmounts, setExactAmounts] = useState<Record<string, string>>(() =>
    initialExpense?.splits
      ? Object.fromEntries(
          initialExpense.splits.map((s) => [s.userId, formatMinorForInput(s.owedAmountMinor)]),
        )
      : {},
  );
  const [percentages, setPercentages] = useState<Record<string, string>>(() =>
    initialExpense?.splits
      ? Object.fromEntries(
          initialExpense.splits.map((s) => [
            s.userId,
            s.percentageBps != null ? (s.percentageBps / 100).toString() : '',
          ]),
        )
      : {},
  );
  const [shares, setShares] = useState<Record<string, string>>(() =>
    initialExpense?.splits
      ? Object.fromEntries(
          initialExpense.splits.map((s) => [
            s.userId,
            s.shareWeight != null ? (s.shareWeight / 1000).toString() : '1',
          ]),
        )
      : Object.fromEntries(members.map((m) => [m.userId, '1'])),
  );
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.userId.localeCompare(b.userId)),
    [members],
  );

  const activeMembers = useMemo(
    () => sortedMembers.filter((m) => selectedIds[m.userId] !== false),
    [sortedMembers, selectedIds],
  );

  const currentUserName =
    members.find((m) => m.userId === currentUserId)?.fullName ?? 'Your Account';

  const preview = useMemo(() => {
    try {
      if (!amount.trim()) return { valid: false, totalMinor: 0n, rows: [], note: 'Enter amount' };
      const totalMinor = parseMajorToMinor(amount, minorUnitDigits);
      if (totalMinor <= 0n) return { valid: false, totalMinor: 0n, rows: [], note: 'Amount > 0' };

      if (splitMethod === 'PERSONAL') {
        return {
          valid: true,
          totalMinor,
          rows: [{ userId: currentUserId, name: `${currentUserName} (Personal)`, minor: totalMinor }],
          note: 'Personal expense (does not affect other members)',
        };
      }

      if (activeMembers.length === 0) {
        return { valid: false, totalMinor, rows: [], note: 'Select at least 1 sharing member' };
      }

      if (splitMethod === 'EQUAL' || splitMethod === 'SELECTED') {
        const alloc = allocateWeightsClient(
          totalMinor,
          activeMembers.map(() => 1n),
        );
        return {
          valid: true,
          totalMinor,
          rows: activeMembers.map((m, i) => ({ userId: m.userId, name: m.fullName, minor: alloc[i] })),
          note: `Split equally among ${activeMembers.length} selected member(s)`,
        };
      }

      if (splitMethod === 'PERCENTAGE') {
        const bps = sortedMembers.map((m) =>
          selectedIds[m.userId] !== false ? Math.round(Number(percentages[m.userId] || '0') * 100) : 0,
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
          rows: sortedMembers
            .map((m, i) => ({ userId: m.userId, name: m.fullName, minor: alloc[i] }))
            .filter((_, i) => selectedIds[sortedMembers[i].userId] !== false),
          note: '100% allocated',
        };
      }

      if (splitMethod === 'SHARES') {
        const milli = sortedMembers.map((m) =>
          selectedIds[m.userId] !== false ? Math.round(Number(shares[m.userId] || '0') * 1000) : 0,
        );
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
          rows: sortedMembers
            .map((m, i) => ({ userId: m.userId, name: m.fullName, minor: alloc[i] }))
            .filter((_, i) => selectedIds[sortedMembers[i].userId] !== false),
          note: 'Proportional shares allocated',
        };
      }

      // UNEQUAL or CUSTOM
      const rows = sortedMembers.map((m) => {
        const val = selectedIds[m.userId] !== false ? exactAmounts[m.userId]?.trim() || '0' : '0';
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
          rows: rows.filter((_, i) => selectedIds[sortedMembers[i].userId] !== false),
          note: `Allocated ${formatMinor(sum, currencyCode, minorUnitDigits)} != ${formatMinor(totalMinor, currencyCode, minorUnitDigits)}`,
        };
      }
      return {
        valid: true,
        totalMinor,
        rows: rows.filter((_, i) => selectedIds[sortedMembers[i].userId] !== false),
        note: 'Exact amounts match total',
      };
    } catch (err) {
      return {
        valid: false,
        totalMinor: 0n,
        rows: [],
        note: err instanceof Error ? err.message : 'Invalid input',
      };
    }
  }, [
    activeMembers,
    amount,
    currencyCode,
    currentUserId,
    currentUserName,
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
        // Single-payer is strictly locked to the logged-in user's own account
        payers = [{ userId: currentUserId, paidAmountMinor: totalMinor.toString() }];
      } else {
        payers = sortedMembers
          .map((m) => {
            const raw = payerAmounts[m.userId]?.trim() || '0';
            const minor = parseMajorToMinor(raw, minorUnitDigits);
            return { userId: m.userId, paidAmountMinor: minor.toString(), minor };
          })
          .filter((p) => p.minor > 0n)
          .map(({ userId, paidAmountMinor }) => ({ userId, paidAmountMinor }));

        if (payers.length < 2) {
          throw new Error('Multiple payers mode requires at least 2 payers');
        }
        const payerSum = payers.reduce((a, p) => a + BigInt(p.paidAmountMinor), 0n);
        if (payerSum !== totalMinor) {
          throw new Error('Total paid by payers must equal expense amount');
        }
      }

      const effectiveMethod =
        splitMethod === 'EQUAL' && activeMembers.length < sortedMembers.length
          ? 'SELECTED'
          : splitMethod;

      const splits =
        effectiveMethod === 'PERSONAL'
          ? [{ userId: currentUserId }]
          : effectiveMethod === 'EQUAL'
            ? sortedMembers.map((m) => ({ userId: m.userId }))
            : effectiveMethod === 'SELECTED'
              ? sortedMembers.map((m) => ({
                  userId: m.userId,
                  isParticipant: selectedIds[m.userId] !== false,
                }))
              : effectiveMethod === 'PERCENTAGE'
                ? sortedMembers.map((m) => ({
                    userId: m.userId,
                    percentageBps:
                      selectedIds[m.userId] !== false
                        ? Math.round(Number(percentages[m.userId] || '0') * 100)
                        : 0,
                  }))
                : effectiveMethod === 'SHARES'
                  ? sortedMembers.map((m) => ({
                      userId: m.userId,
                      shareWeight:
                        selectedIds[m.userId] !== false ? Number(shares[m.userId] || '0') : 0,
                    }))
                  : sortedMembers.map((m) => {
                      const val =
                        selectedIds[m.userId] !== false ? exactAmounts[m.userId]?.trim() || '0' : '0';
                      return {
                        userId: m.userId,
                        owedAmountMinor: parseMajorToMinor(val, minorUnitDigits).toString(),
                      };
                    });

      const idempotencyKey = generateUuid();
      const payload = {
        groupId,
        title: title.trim(),
        description: description.trim() || undefined,
        amountMinor: totalMinor.toString(),
        currencyCode,
        category,
        expenseDate: new Date(expenseDate).toISOString(),
        splitMethod: effectiveMethod,
        isPersonalOnly: effectiveMethod === 'PERSONAL',
        idempotencyKey,
        payers,
        splits,
      };

      if (initialExpense) {
        await apiFetch(`/expenses/${initialExpense.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: payload.title,
            description: payload.description,
            amountMinor: payload.amountMinor,
            category: payload.category,
            expenseDate: payload.expenseDate,
            splitMethod: payload.splitMethod,
            isPersonalOnly: payload.isPersonalOnly,
            payers: payload.payers,
            splits: payload.splits,
          }),
        });
        onSaved();
        return;
      }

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
          <h2 className="text-lg font-bold">
            {initialExpense ? `Edit Expense (${currencyCode})` : `Add Expense (${currencyCode})`}
          </h2>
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

          {/* Paid By: Single payer locked to own account; Multiple payers optional */}
          <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold">Paid By</span>
              {sortedMembers.length > 1 && splitMethod !== 'PERSONAL' ? (
                <button
                  type="button"
                  onClick={() => setMultiPayer((v) => !v)}
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  {multiPayer ? 'Switch to Single Payer (You)' : 'Multiple People Paid Together'}
                </button>
              ) : null}
            </div>
            {!multiPayer ? (
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                Paid by your account: {currentUserName}
              </div>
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

          {/* Split Method & Member Selection */}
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
                  onClick={() => {
                    setSplitMethod(method);
                    if (method === 'PERSONAL') setMultiPayer(false);
                  }}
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

            {splitMethod !== 'PERSONAL' ? (
              <div className="mb-3 space-y-2">
                <p className="text-[11px] font-semibold text-slate-500">
                  Who is sharing this expense?
                </p>
                {sortedMembers.map((m) => {
                  const checked = selectedIds[m.userId] !== false;
                  return (
                    <div key={m.userId} className="flex items-center justify-between gap-2 text-xs">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedIds((p) => ({ ...p, [m.userId]: e.target.checked }))
                          }
                        />
                        <span className={checked ? 'font-medium' : 'text-slate-400 line-through'}>
                          {m.fullName}
                        </span>
                      </label>

                      {checked && splitMethod === 'PERCENTAGE' ? (
                        <input
                          type="number"
                          step="0.01"
                          placeholder="%"
                          value={percentages[m.userId] ?? ''}
                          onChange={(e) =>
                            setPercentages((p) => ({ ...p, [m.userId]: e.target.value }))
                          }
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right dark:border-slate-700 dark:bg-slate-800"
                        />
                      ) : null}

                      {checked && splitMethod === 'SHARES' ? (
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={shares[m.userId] ?? '1'}
                          onChange={(e) => setShares((p) => ({ ...p, [m.userId]: e.target.value }))}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right dark:border-slate-700 dark:bg-slate-800"
                        />
                      ) : null}

                      {checked && (splitMethod === 'UNEQUAL' || splitMethod === 'CUSTOM') ? (
                        <input
                          type="text"
                          placeholder="0.00"
                          value={exactAmounts[m.userId] ?? ''}
                          onChange={(e) =>
                            setExactAmounts((p) => ({ ...p, [m.userId]: e.target.value }))
                          }
                          className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right dark:border-slate-700 dark:bg-slate-800"
                        />
                      ) : null}
                    </div>
                  );
                })}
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
