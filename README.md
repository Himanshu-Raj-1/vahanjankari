# VahanJankari — RC Download & DL Download Verification Portal

VahanJankari is a full-stack, bilingual (**English & Hindi**) Indian Vehicle Registration (**RC Download**) and Driving Licence (**DL Download**) verification platform with Light & Dark mode, built with **React, Vite, Tailwind CSS, Express.js, Firebase (Auth, Firestore, Storage), Firebase Admin SDK (`verifyIdToken`), Way2API, and PDFKit**.

---

## Key Capabilities

1. **Way2API RC Download (`POST /api/v1/rc/text-pdf`)**:
   - Validates Indian RTO formats (`DL3CAB1234`) and Bharat Series (`22BH4821AA`), fetches live records server-side from Way2API, maps `data.result`, displays a **Free Masked Preview**, and gates full unmasked details + official PDF behind verified payment.
2. **Way2API DL Download (`POST /api/v1/driving-license/text-pdf`)**:
   - Validates DL number + Date of Birth (automatically formatted to `DD/MM/YYYY` for Way2API), maps `data.result`, displays a **Free Masked Preview**, and unlocks complete licence validity + official PDF upon verification.
3. **Billing Protection & Request Logging**:
   - Tracks Way2API `charged` field on every lookup in the Admin Dashboard.
   - Deduplicates concurrent in-flight requests and caches `SUCCESS` responses for 30 minutes on the server so Customer Preview → Admin Unlock does not trigger duplicate Way2API charges.
   - Handles `SUCCESS`, `FAILED`, `PENDING`, and error responses cleanly without hardcoded sample data.
4. **Zero-Trust Personal UPI QR & Manual UTR Verification**:
   - Generates unique order IDs (`VS-ORD-...`) with duplicate active order protection.
   - Displays the owner's personal UPI QR code for the exact ₹40 amount.
   - Submitting a UTR or optional screenshot **never** auto-approves the order; it records `payment_pending` until a verified admin matches the UPI statement and approves it.
5. **Official PDF Viewer + PDFKit Summary Reports**:
   - Unlocked reports provide inline viewing & direct download of Way2API's official PDF when available, alongside a permanent VahanJankari PDFKit A4 summary report.

---

## Environment Variables (Hostinger Environment Secrets)

Configure these secrets in **Hostinger hPanel -> Websites -> Node.js -> Environment Variables** (or AI Studio **Settings -> Secrets**). Never commit `WAY2API_API_KEY` into source code or prefix it with `VITE_`:

```bash
PORT=3000
NODE_ENV=production
APP_URL="https://yourdomain.com"

WAY2API_API_KEY="YOUR_WAY2API_SECRET_KEY"
WAY2API_RC_URL="https://app.way2api.com/api/v1/rc/text-pdf"
WAY2API_DL_URL="https://app.way2api.com/api/v1/driving-license/text-pdf"
WAY2API_TIMEOUT_MS=20000

DEFAULT_REPORT_PRICE_INR=40
ADMIN_EMAILS="ramchu819@gmail.com"
```

---

## Hostinger Node.js Deployment Instructions

1. Push this repository to **GitHub**.
2. In **Hostinger hPanel -> Websites -> Node.js**, connect your GitHub repository.
3. Configure Build & Start commands:
   - **Build command**: `npm install && npm run build`
   - **Start command**: `npx tsx server.ts` (or `npm start` on Node 22.6+)
4. Add `WAY2API_API_KEY`, `NODE_ENV=production`, `APP_URL`, and `ADMIN_EMAILS` in Hostinger's **Environment Variables** panel.
5. Add your Hostinger domain under **Firebase Console -> Authentication -> Settings -> Authorized domains**.
6. Deploy `firestore.rules` to your Firebase project via `firebase deploy --only firestore:rules`.
