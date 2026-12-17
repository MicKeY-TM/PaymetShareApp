import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'receivable' | 'owed' | 'pending' | 'brand';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  receivable: 'bg-receivable-50 text-receivable-700 border-emerald-200',
  owed: 'bg-owed-50 text-owed-700 border-rose-200',
  pending: 'bg-pending-50 text-pending-700 border-amber-200',
  brand: 'bg-brand-50 text-brand-700 border-blue-200',
};

export function Badge({ tone = 'neutral', children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}
