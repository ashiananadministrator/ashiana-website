# Ashiana Society — Standalone Baileys WhatsApp Group Relay

This service runs **outside** the web frontend/Next.js bundle in its own Node process or Docker container.

## Important ToS & Ban-Risk Notice
- Baileys implements the WhatsApp Web multi-device protocol, which is **unofficial** and outside Meta's WhatsApp Business Terms of Service.
- **Never** pair a committee member's personal or society primary phone number. Always use a **dedicated SIM/number** created solely for relay notifications, and enforce the upstream rate limit (`3/hr`, `1 per 30s` per IP) so burst traffic cannot trigger automated anti-spam bans.
- For zero ban risk and official SLA compliance, use `WHATSAPP_PROVIDER="cloud"` (Meta WhatsApp Cloud API).

## Setup & Finding `WHATSAPP_GROUP_JID`
1. Add the dedicated bot phone number as a member of the **Ashiana Managing Committee WhatsApp Group**.
2. Copy `.env.example` to `.env` and set `BAILEYS_API_SECRET`.
3. Install dependencies and run `npm run list-groups` once, scan the terminal QR code from the dedicated bot phone:
   ```bash
   cd services/whatsapp-baileys
   npm install
   npm run list-groups
   ```
4. Copy the printed `<id>@g.us` JID for the committee group into `WHATSAPP_GROUP_JID`.
5. Start the daemon (`npm start` or Docker) behind an internal HTTPS reverse proxy / private network.
