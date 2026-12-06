# Security Checklist

- **Secrets management:** `TOKEN_SECRET` (login tokens) and `TICKET_TOKEN_SECRET` (ticket/QR tokens) are provided via environment variables with no hardcoded production secrets and no real values committed in Git or `.env.example`.
- **Ticket token signing & minimal payload:** Ticket tokens are signed with HMAC-SHA256 from `node:crypto`, verified with `timingSafeEqual`, and contain only `{ ref, iat }`—never attendee names, emails, or other personal data.
- **Role-based & atomic check-in:** `POST /api/checkin` requires the `staff` role, rejects forged, cancelled, refunded, or duplicate codes (returning when a duplicate was first used), and admits tickets via a single atomic conditional `UPDATE` (`WHERE reference = ? AND status = 'paid'`).
- **HTTP security headers:** Responses include `Content-Security-Policy` (without inline scripts), `X-Content-Type-Options: nosniff`, and `Referrer-Policy`.
- **Rate limiting:** Login (`POST /api/auth/login`) and check-in (`POST /api/checkin`) enforce per-client-IP rate limits.