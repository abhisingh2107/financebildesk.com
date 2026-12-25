# AURIC – Master Prompt Gap Check (filled)

## Covered / preserved (already in codebase)

| Area | Status |
|------|--------|
| Auth (register/login/logout/password help/session) | Preserved |
| Admin panel + RBAC | Preserved |
| Wallet, deposits (UTR + screenshot → admin), withdrawals (UPI) | Preserved |
| TDM 1v1, room, screenshots, WIN/NOT WIN, 5-min window | Preserved (`tdm_settle_winner`, `tdm_resolve_timeouts`) |
| Classic tournaments join + admin manage | Preserved |
| Staff/Admin alerts | Unchanged |
| Work tasks / earn | Preserved |
| Mobile bottom nav Home / Tournaments / History | Done |
| Design: white / navy / yellow, cards, mobile-first | Dashboard + tokens |

## Gaps filled in this update

1. **Real-time user notifications** – `UserAlerts` polls DB every 4s, toast + sound, unread badge count, Notifications page, mark-all-read, dedupe.
2. **Notification events added** – opponent joined (deduped id), room ready (player + admin room), match result for **loser**, existing winner/deposit/withdrawal notices remain.
3. **History** – TDM shows win/loss + reward; Classic tournaments listed with format/status/entry; user-owned only.
4. **Home dashboard** – matches prompt: Play•Compete•Win, Classic/TDM cards without prize pool, Work section, wallet, earn rewards, no extra bonus/deposit CTAs on home.
5. **Design tokens** – navy / gold helpers in `styles.css`.

## Intentionally not rebuilt

- Payment verification still **admin-approved** (no frontend-only credit).
- No second wallet or parallel tournament system.
- No WebSocket layer (hosting is TanStack Start + SQL); **polling + Push API** used instead (prompt allows this).
- TDM business rules kept in existing SQL functions.

## Migrations

**None required** for these changes. Uses existing `notifications` table and indexes.

## Env vars (names only)

- `DATABASE_URL`
- Auth provider vars already used by the project
- Optional: web-push VAPID keys if push is configured server-side

## Run locally

```bash
cd auric-audit
npm install
npm run dev
```

## Remaining limitations

- Sound needs one user gesture on mobile before first chime.
- Background push only after browser permission + VAPID configured.
- Live “instant” while app is open = 4s poll (not socket).
- Classic tournament **winner ranking UI** still admin-driven via existing award endpoints.
