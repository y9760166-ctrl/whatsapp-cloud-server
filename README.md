# WhatsApp Cloud Server

A first backend prototype for the WhatsApp Cloud Station project.

## Current endpoints

- `GET /health` — public health check.
- `GET /api/status` — session state for the supplied user.
- `POST /api/start` — start a WhatsApp Web session.
- `GET /api/qr` — retrieve the real QR image as a data URL.
- `POST /api/stop` — stop that user's session.

All `/api` endpoints require:
- `Authorization: Bearer <API_SECRET>`
- `X-User-Id: <stable authenticated user id>`

The API secret must only be stored on a trusted server-side backend. Never put it in browser JavaScript or expose it to website visitors. The website backend must verify the logged-in user and pass that user's stable ID; do not trust a user ID supplied directly by an untrusted browser.

## Deploy configuration

- Runtime: Node.js 20 or newer
- Build command: `npm install`
- Start command: `npm start`
- Environment variables:
  - `API_SECRET`: random secret of at least 32 characters
  - `MAX_SESSIONS`: maximum simultaneous sessions (default: 1)
  - `DATA_DIR`: session data directory (default: `./data`)

The host must support Chromium/Puppeteer and provide enough RAM and CPU. A small free instance may not be sufficient.

## Important limitations

1. This prototype uses the unofficial `whatsapp-web.js` browser automation library, not the official WhatsApp Business Platform API. WhatsApp may change its web client or restrict accounts using unofficial automation. Use only an account you control and accept this risk.
2. Session data is stored locally under `DATA_DIR`. If the hosting provider uses ephemeral storage or replaces/restarts the instance, login sessions may be lost. Persistent storage is required for reliable reconnection.
3. The default capacity is one simultaneous session to reduce memory pressure. Multiple users need adequate server resources and a higher `MAX_SESSIONS` setting.
4. This prototype does not yet provide a live screen/control stream, account registration, SMS/voice verification, billing, or production-grade per-user authorization. The QR endpoint only returns the login QR.
5. Do not expose this service directly to the public website. Put a trusted backend/API proxy in front of it, enforce ownership checks, and keep `API_SECRET` server-side.

This is a starting prototype, not a production-ready multi-tenant service.
