import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch, getStoredTokens } from '../../lib/api';

export function ReportsView() {
  const [groups, setGroups] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');

  useEffect(() => {
    void apiFetch<Array<{ id: string; name: string }>>('/groups').then((list) => {
      setGroups(list);
      if (list[0]) setSelectedGroupId(list[0].id);
    });
  }, []);

  async function download(url: string, filename: string) {
    const tokens = getStoredTokens();
    const res = await fetch(`/api/v1${url}`, {
      headers: tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(href);
  }

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="mb-3 text-sm font-bold text-slate-900">Personal Finance Exports</h3>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void download('/reports/personal/export?format=csv', 'personal.csv')}
          >
            Export CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void download('/reports/personal/export?format=xlsx', 'personal.xlsx')}
          >
            Export Excel
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void download('/reports/personal/export?format=pdf', 'personal.pdf')}
          >
            Export PDF
          </Button>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Group Expense Exports</h3>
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
        {selectedGroupId ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void download(`/reports/group/${selectedGroupId}/export?format=csv`, 'group.csv')
              }
            >
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void download(`/reports/group/${selectedGroupId}/export?format=xlsx`, 'group.xlsx')
              }
            >
              Export Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void download(`/reports/group/${selectedGroupId}/export?format=pdf`, 'group.pdf')
              }
            >
              Export PDF
            </Button>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Join or create a group to export group reports.</p>
        )}
      </Card>
    </div>
  );
}
