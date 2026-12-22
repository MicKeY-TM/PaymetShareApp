import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch } from '../../lib/api';
import { SUPPORTED_CURRENCIES } from '../../lib/currencies';
import { formatMinor, parseMajorToMinor } from '../../lib/money';

interface PersonalSummary {
  incomeMinor: string;
  expenseMinor: string;
  savingsMinor: string;
  netCashflowMinor: string;
}

interface PersonalTx {
  id: string;
  type: 'INCOME' | 'EXPENSE' | 'SAVINGS_TRANSFER';
  title: string;
  amountMinor: string;
  currencyCode: string;
  occurredAt: string;
}

export function PersonalFinanceView({ currency: defaultCurrency }: { currency: string }) {
  const [selectedCurrency, setSelectedCurrency] = useState(defaultCurrency || 'INR');
  const [summary, setSummary] = useState<PersonalSummary | null>(null);
  const [txs, setTxs] = useState<PersonalTx[]>([]);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<'INCOME' | 'EXPENSE' | 'SAVINGS_TRANSFER'>('EXPENSE');
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currencyMeta = SUPPORTED_CURRENCIES.find((c) => c.code === selectedCurrency);
  const minorDigits = currencyMeta?.minorDigits ?? 2;

  const load = useCallback(async () => {
    const now = new Date();
    const [sumRes, txRes] = await Promise.all([
      apiFetch<PersonalSummary>(
        `/personal-finance/summary?year=${now.getUTCFullYear()}&month=${now.getUTCMonth() + 1}`,
      ),
      apiFetch<PersonalTx[]>('/personal-finance/transactions'),
    ]);
    setSummary(sumRes);
    setTxs(txRes);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const amountMinor = parseMajorToMinor(amount, minorDigits).toString();
      if (editingTxId) {
        await apiFetch(`/personal-finance/transactions/${editingTxId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            type,
            title,
            amountMinor,
            currencyCode: selectedCurrency,
            occurredAt: new Date().toISOString(),
          }),
        });
        setEditingTxId(null);
      } else {
        await apiFetch('/personal-finance/transactions', {
          method: 'POST',
          body: JSON.stringify({
            type,
            title,
            amountMinor,
            currencyCode: selectedCurrency,
            occurredAt: new Date().toISOString(),
          }),
        });
      }
      setTitle('');
      setAmount('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">Private Personal Finance</h2>
        <select
          value={selectedCurrency}
          onChange={(e) => setSelectedCurrency(e.target.value)}
          aria-label="Personal Finance Currency"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          {SUPPORTED_CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-slate-500">Monthly Income</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-receivable-600">
            {formatMinor(summary?.incomeMinor ?? '0', selectedCurrency, minorDigits)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Monthly Expenses</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-owed-600">
            {formatMinor(summary?.expenseMinor ?? '0', selectedCurrency, minorDigits)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Savings Transfers</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-brand-600">
            {formatMinor(summary?.savingsMinor ?? '0', selectedCurrency, minorDigits)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Net Cashflow</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
            {formatMinor(summary?.netCashflowMinor ?? '0', selectedCurrency, minorDigits)}
          </p>
        </Card>
      </div>

      <Card>
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          Add Private Transaction ({selectedCurrency})
        </h3>
        {error ? <p className="mb-2 text-xs text-owed-600">{error}</p> : null}
        <form onSubmit={(e) => void handleAdd(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
            className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
          >
            <option value="EXPENSE">Expense</option>
            <option value="INCOME">Income</option>
            <option value="SAVINGS_TRANSFER">Savings</option>
          </select>
          <input
            type="text"
            required
            placeholder="Title (e.g. Salary, Groceries)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
          />
          <input
            type="text"
            required
            placeholder={`Amount (${selectedCurrency})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
          />
          <Button type="submit">{editingTxId ? 'Update Entry' : 'Save Entry'}</Button>
          {editingTxId ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEditingTxId(null);
                setTitle('');
                setAmount('');
              }}
            >
              Cancel Edit
            </Button>
          ) : null}
        </form>
      </Card>

      <Card>
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          Private Transaction History <Badge tone="neutral">Strictly Private</Badge>
        </h3>
        {txs.length === 0 ? (
          <p className="text-sm text-slate-500">No personal transactions recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {txs.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">{tx.title}</p>
                  <p className="text-xs text-slate-500">
                    {tx.occurredAt.slice(0, 10)} · {tx.type}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-bold tabular-nums ${
                      tx.type === 'INCOME' ? 'text-receivable-600' : 'text-owed-600'
                    }`}
                  >
                    {tx.type === 'INCOME' ? '+' : '-'}
                    {formatMinor(tx.amountMinor, tx.currencyCode)}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditingTxId(tx.id);
                      setType(tx.type);
                      setTitle(tx.title);
                      const div = 10n ** BigInt(minorDigits);
                      const v = BigInt(tx.amountMinor);
                      setAmount(
                        minorDigits === 0
                          ? v.toString()
                          : `${(v / div).toString()}.${(v % div).toString().padStart(minorDigits, '0')}`,
                      );
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void apiFetch(`/personal-finance/transactions/${tx.id}/void`, {
                        method: 'POST',
                      }).then(() => load())
                    }
                  >
                    Void
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
