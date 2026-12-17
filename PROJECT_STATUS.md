# Project Status — PymetSharing

**Current Phase**: Phases 1–11 Completed (Full Application Ready for Local Testing)
**Next Phase**: Phase 12 (Oracle Cloud Free Tier Deployment & Backup Automation)

## Phase Checklist
- [x] **Phase 1**: Project architecture, folder structure, database design, and UI design system
- [x] **Phase 2**: Authentication, user profiles, and database integration
- [x] **Phase 3**: Group management and invitations
- [x] **Phase 4**: Expense creation and advanced split engine
- [x] **Phase 5**: Ledger, balances, and settlement calculations
- [x] **Phase 6**: Payment requests and receiver approval
- [x] **Phase 7**: Real-time synchronization and notifications
- [x] **Phase 8**: Personal finance module
- [x] **Phase 9**: PWA, offline support, and multilingual UI (EN / বাংলা)
- [x] **Phase 10**: Reports, administration, and exports (CSV / Excel / PDF)
- [x] **Phase 11**: Security testing, integration testing, and bug fixing
- [ ] **Phase 12**: Oracle Cloud deployment and backup automation

## Local Testing Prerequisites
- Install PostgreSQL 16 (or Docker Desktop), configure `.env` in `backend/.env` with `DATABASE_URL` and `ENABLE_LOCAL_TEST_AUTH=true` (dev only), and run `npx prisma migrate dev`.
- Use `start.bat` and `stop.bat` in the project root to host locally/LAN and view your IP & ports.
