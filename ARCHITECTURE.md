# System Architecture — PymetSharing

## 1. Overview
PymetSharing is a self-hosted, multi-user Universal Expense & Settlement Management Platform combining:
- **Collaborative Group Expenses & Splitwise-style Settlements**
- **Tally-style Immutable Double-Entry Ledger & Audit Trail**
- **Strictly Private Personal Finance Management**
- **Real-time WebSocket Synchronization & Offline-Capable PWA**

## 2. Technology Stack (100% Free & Open-Source)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons, PWA Service Worker (Phase 9)
- **Backend**: Node.js 22 LTS, NestJS 11, TypeScript, REST API + Authenticated WebSockets (Phase 7)
- **Database**: PostgreSQL 16 + Prisma ORM 6
- **Infrastructure**: Docker Compose, Nginx reverse proxy, Let's Encrypt Certbot, Ubuntu Linux (Oracle Cloud VM)

## 3. Core Architectural Invariants
1. **Exact Integer Monetary Arithmetic**: All amounts are stored as `BigInt` minor currency units (e.g., cents, paise, poisha). Floating-point math is forbidden.
2. **Zero-Sum Group Ledger**: Within every group and currency, `SUM(member.netBalance) === 0` at all times.
3. **Immutable Financial History**: Expenses and settlements are never hard-deleted; corrections use reversal/void entries.
4. **Two-Party Settlement Approval**: Settlements only post to `LedgerEntry` after the creditor explicitly transitions `PENDING_APPROVAL -> APPROVED` inside an atomic database transaction with optimistic concurrency (`version`) and `idempotencyKey`.
5. **Strict Data Isolation**: Personal finance tables (`PersonalTransaction`, `PersonalBudget`, `PersonalSavingsGoal`, `PersonalDebt`) are scoped strictly to `userId` and never exposed to group members or platform admins without explicit audited authorization.

## 4. UI Design System (Mobile-First)
- **Semantic Financial Colors**:
  - `receivable` (Emerald `#059669`): Amounts owed to the user / approved credits.
  - `owed` (Rose `#e11d48`): Amounts the user owes.
  - `pending` (Amber `#d97706`): Payment requests awaiting receiver approval.
  - `brand` (Blue `#0958d9`): Primary actions and navigation.
- **Typography**: `Plus Jakarta Sans` (Latin) + `Noto Sans Bengali` (Bengali) with `tabular-nums` on all monetary figures.
- **Responsive Navigation**: 5-tab fixed bottom navigation on mobile (`<768px`), persistent 256px sidebar on tablet/desktop (`>=768px`), minimum 44px touch targets.
