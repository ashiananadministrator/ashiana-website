# Ashiana Society Website

This repository contains the source code and project files for the official Ashiana Society website.

The website has been created using **Antigravity** and is intended to provide residents, members, and visitors with useful information related to Ashiana Society, including updates, notices, redevelopment-related information, documents, contact details, and other society-related content.

## Website Purpose

The Ashiana Society website is designed to serve as a digital information platform for society members and stakeholders. It may include:

- Society announcements and updates
- Important notices
- Redevelopment-related information
- Contact details
- Useful documents and references
- Resident communication support
- Public-facing society information

## Project Status

This website is currently live and may be updated from time to time based on society requirements, member feedback, and administrative needs.

## Managed and Maintained By

This website is managed and maintained by:

**Suhas Dhumal**  
Email: **admin@ashianasociety.com**

For website updates, corrections, access-related queries, or administrative communication, please contact the above email address.

## Technology Used

- Website Builder / Development Platform: **Antigravity**
- Hosting / Deployment: As configured for the live Ashiana Society website
- Domain: **ashianasociety.com**

## Repository Usage

This repository is intended for website maintenance, updates, version control, and future improvements.

Developers or contributors working on this project should ensure that:

- Content is accurate before publishing
- No confidential society documents are uploaded publicly without approval
- Resident/member data is not exposed
- Legal, financial, and redevelopment-related content is reviewed before publication
- Changes are properly tested before going live

## Contribution Guidelines

This is a private or society-managed project. Contributions, edits, or updates should only be made by authorized persons.

Before making changes:

1. Review the existing website content.
2. Confirm the change with the authorized society representative.
3. Test the update before deployment.
4. Avoid uploading sensitive or confidential information.
5. Maintain a clear and professional tone across the website.

## Legal Disclaimer

The information provided on the Ashiana Society website is for general informational and communication purposes only. While efforts are made to keep the information accurate and up to date, Ashiana Society, its committee members, website administrators, maintainers, and contributors make no warranties or representations regarding the completeness, accuracy, reliability, suitability, or availability of any information, documents, content, or related materials published on the website.

Any reliance placed on such information is strictly at the user’s own risk.

The website may contain information related to society matters, notices, redevelopment updates, documents, third-party references, or external links. Such content should not be treated as legal, financial, technical, real estate, redevelopment, or professional advice. Users are encouraged to verify important information directly with the authorized society representatives or relevant professionals before taking any action.

Ashiana Society and the website maintainers shall not be liable for any loss, damage, misunderstanding, dispute, or consequence arising directly or indirectly from the use of this website or reliance on any information available through it.

Any documents, notices, images, logos, names, or materials published on the website remain the property of their respective owners unless otherwise stated. Unauthorized copying, misuse, redistribution, or modification of website content is not permitted.

The website administrator reserves the right to update, modify, remove, or correct any content at any time without prior notice.

## Privacy Notice

Users should not submit or share sensitive personal information through the website unless the method of communication has been officially approved by the society.

Any personal data, documents, or communication shared with the website administrator or society representatives will be handled only for the intended society-related purpose, subject to applicable rules and reasonable confidentiality practices.

## Contact

For queries related to the website, please contact:

**admin@ashianasociety.com**

---

© Ashiana Society. All rights reserved.


---

## Get In Touch Feedback Form — Email & WhatsApp Setup

### 1. Environment Variables
Copy `.env.example` to `.env.local` (or set them in Vercel / Node hosting):
- **Email (`committee@ashianasociety.com`):** Set `RESEND_API_KEY` (or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`).
- **Bot Protection:** Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (or `HCAPTCHA_SECRET_KEY`). When unconfigured, the checkbox fallback works with honeypot + IP rate-limiting.
- **WhatsApp Provider (`FEEDBACK_WHATSAPP_PROVIDER`):** `"cloud"` (default, official Meta Cloud API) or `"baileys"` (standalone relay).

### 2. Option A (`WHATSAPP_PROVIDER="cloud"`): Obtaining Meta WhatsApp Cloud API Credentials
1. Sign in to [Meta for Developers](https://developers.facebook.com/) and create a **Business** app, then add the **WhatsApp** product.
2. In **WhatsApp > API Setup**, copy your **Phone Number ID** into `WHATSAPP_CLOUD_PHONE_NUMBER_ID`.
3. In **Business Settings > System Users**, create a System User with `whatsapp_business_messaging` permission and generate a permanent token -> set `WHATSAPP_CLOUD_ACCESS_TOKEN`.
4. Add comma-separated committee admin phone numbers (E.164 digits, e.g. `+919820000001,+919820000002`) to `COMMITTEE_ADMIN_NUMBERS`.
5. *(Recommended)* Create an approved utility template in WhatsApp Manager so outside-24h-window alerts never fail, and set `WHATSAPP_CLOUD_TEMPLATE_NAME`.

### 3. Option B (`WHATSAPP_PROVIDER="baileys"`): Standalone Group Relay & Finding `WHATSAPP_GROUP_JID`
> **ToS & Ban Risk Warning:** Baileys uses the unofficial WhatsApp Web multi-device protocol. Always pair a **dedicated secondary phone number** (never a personal or primary society number), keep the bot in only the Managing Committee group, and keep rate limits (`3/hr`, `1/30s`) enabled to minimize account ban risk.

1. Add the dedicated bot number to the **Ashiana Managing Committee WhatsApp Group**.
2. Run the standalone service in `services/whatsapp-baileys/`:
   ```bash
   cd services/whatsapp-baileys
   cp .env.example .env
   npm install
   npm run list-groups
   ```
3. Scan the QR code using the dedicated bot phone; copy the `<digits>@g.us` JID printed for the committee group into `WHATSAPP_GROUP_JID` (in both `services/whatsapp-baileys/.env` and the API server env).
4. Start the relay (`npm start` or Docker via `services/whatsapp-baileys/Dockerfile`) behind an internal HTTPS URL (`BAILEYS_SERVICE_URL`) and share `BAILEYS_API_SECRET` with the API server.

### 4. Deployment & Static-Site Integration
- **Backend (`POST /api/feedback`):** Deploy the Next.js app to Vercel / Node (`npm run build && npm start`) with the environment variables above. CORS permits `https://ashianasociety.com`, `https://www.ashianasociety.com`, `https://ashiananadministrator.github.io`, `APP_ORIGIN`, `VERCEL_URL`, and any comma-separated `FEEDBACK_ALLOWED_ORIGINS`.
- **Static Frontend (`ashianasociety.com` on GitHub Pages):** GitHub Pages only serves static files and cannot run `/api/feedback` directly. Host the Next.js backend on a Node/Vercel origin (e.g. `https://api.ashianasociety.com` or `https://your-app.vercel.app`) and set `window.ASHIANA_FEEDBACK_API_URL = "https://your-backend-origin/api/feedback"` and `window.ASHIANA_TURNSTILE_SITE_KEY = "<your-turnstile-site-key>"` in `index.html` (or host the entire Next.js app on `ashianasociety.com`). Until the `/api/feedback` backend is connected, the static form gracefully falls back to a pre-filled `mailto:committee@ashianasociety.com` and Copy Message prompt.

### 5. Manual Test Plan
1. **Validation & Counter:** Submit empty form -> blocked with accessible `aria-live` error; type >1000 chars -> blocked at 1000.
2. **Honeypot & Captcha:** Fill `#fbWebsiteUrl` via DevTools -> `POST /api/feedback` returns `400`.
3. **Rate Limit:** Submit twice within 30 seconds -> second call returns `429 Retry-After`; 4th call within 1 hour returns `429`.
4. **Dual Delivery:** Submit valid feedback with and without Email -> confirm `committee@ashianasociety.com` receives plain-text + HTML email (`Reply-To` set only when visitor gave email) and WhatsApp receives `"📩 New Feedback (website)..."` with IST timestamp.
5. **Partial Failure:** Temporarily invalidate `RESEND_API_KEY` while WhatsApp succeeds -> endpoint returns `200 OK` and logs only non-PII error code.
