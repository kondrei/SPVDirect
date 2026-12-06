# SPVDirect frontend

The React app for SPVDirect (Phase 3). The UI is Romanian and follows the SPVDirect design system: petrol `brand`, IBM Plex Sans/Mono, light and dark themes.

**Stack:** Vite 8 · React 19 · TypeScript 6 · React Router 8 · TanStack Query 5 · Vitest + Testing Library · oxlint. No UI library: the components in `src/components/ui/` are the design system's, ported to TSX.

## Run it

```bash
cd backend && npm run dev        # https://localhost:3000 (needs npm run cert:dev once)
cd frontend
npm install
npm run dev                      # http://localhost:5173 (must match FRONTEND_URL)
```

Open http://localhost:5173, create an account, then **Conectează certificat**.

## How it talks to the API

The browser only talks to Vite. Vite proxies `/api/*` to `https://localhost:3000/*` (`vite.config.ts`, self-signed certificate accepted), so the `spv_session` cookie is first-party and every `fetch` uses `credentials: 'include'`.

ANAF OAuth works like this:

1. **Conectează certificat** is a plain link to `/api/accountants/:accountantId/anaf/connect`, a full-page navigation, because the backend answers with a redirect to logincert.anaf.ro.
2. The backend sets the `spv_anaf_oauth` state cookie through the proxy. Cookies ignore the port, so the browser sends it to `https://localhost:3000/anaf/callback` when ANAF redirects back.
3. The callback redirects to `/accountants/:accountantId/connections?status=ok|error&message=…`. The Connections page shows that result as a banner, rendering the message as text only.

Every page lives under `/accountants/:accountantId/` (e.g. `/accountants/1/companies/3`). Any other path redirects there for the signed-in accountant, and another accountant's URL shows "Nu aveți acces la acest cont."

Authorization links, including the page the certificate holder opens, are served by the backend (`GET /anaf/authorize/:token`) and don't touch this app.

**Production:** Caddy (`Caddyfile`) serves the app on `spvdirect.<domain>` and proxies `api.spvdirect.<domain>` to the backend, so the image is built with `VITE_API_URL=https://api.spvdirect.<domain>`. The two hosts are the same site (use a domain you own), so the `SameSite=Lax` session cookie (host-only on the API host) is sent with every `fetch`. Everything that sets or reads a backend cookie, the ANAF connect link and callback included, must go to the API host. Read API responses with `fetch` (`api()`, `downloadFile`, blob URLs): the API answers `Cross-Origin-Resource-Policy: same-origin`, so an `<img>`, `<iframe>` or `<embed>` pointing at it is blocked. The company logo is the one route that allows `same-site`.

## Commands

| | |
|---|---|
| `npm run dev` | Dev server on :5173 with the API proxy |
| `npm test` | Unit and page tests (Vitest, jsdom; fetch is stubbed, no backend needed) |
| `npm run typecheck` · `npm run lint` | `tsc -b` · oxlint |
| `npm run build` | Typecheck + production build to `dist/` |
| `npm run screenshots` | Regenerates the landing and README screenshots (see below) |

## Layout

```
src/
  api/          client.ts (fetch wrapper, ApiError, Romanian messages, file downloads) · types.ts · hooks/ (TanStack Query, one module per feature: auth, profile, companies, connections, spv, invoices, efactura, publicStats; queryKeys holds every key, accountantPath builds /accountants/:accountantId URLs)
  components/ui design-system components: Button, Badge/StatusBadge, TextField, Card, Alert, DataTable, Stat, Icon, Wordmark
  components/   app pieces: PageHead, EmptyState, QueryError, ConfirmButton, CopyField, SelectField; invoices/ (SendPanel, StornoPanel, company invoicing cards, useInvoiceActions + InvoiceActionResults shared by the list and the "invoice issued" screen) and efactura/ (status badge) hold the feature ones
  layout/       AppLayout (sidebar, session guard) · AccountRedirect
  pages/        grouped by feature (auth/, companies/, invoices/, efactura/) plus the standalone pages: Landing (`/`, with the Autentificare / Cont nou tabs at `/?auth=login|register`; `/login` and `/register` redirect there), Panou (with the Activitate card: every logged operation, filter by company, pages of 20), Firme, Firmă, Certificate ANAF, Mesaje SPV (import of the list opened at ANAF, archive with filter, download and PDF upload, document requests; no ANAF sync, see docs/adr/0001), Facturi (list, issue, PDF/XML, email, Storage), e-Factura (uploads, ANAF messages, validator), e-Transport (placeholder)
  pages/invoices/ InvoiceNewPage composes BuyerCard, InvoiceLinesCard and the options/totals cards around one reducer in invoiceForm.ts (form state, VAT rates realigned when the delivery date changes, validation, payload)
  lib/format.ts CUI rules (mirror the backend DTO), dates in Europe/Bucharest, decimal input, Romanian plurals, certificate status
  styles/       tokens.css (generated from the design system) · components.css · app.css
  screenshots/  sample data (fixtures.ts), the app harness and the desktop + mobile collage used by `npm run screenshots`
```

## Screenshots

The landing gallery and the root README show `public/screenshots/<page>-<light|dark>.webp`: the real app, rendered with the sample data in `src/screenshots/fixtures.ts`, framed as a desktop window (1280×800) with a phone (390×844) beside it. The pages are listed in `src/pages/landing/screenshots.ts`.

Run `npm run screenshots` after changing the menu, a page on the list or its sample data. The script starts Vite on :5198, opens `screenshots/collage.html` in headless Edge or Chrome (or the browser in `SCREENSHOT_BROWSER`) and writes the images. A page that asks for data the fixtures lack prints `screenshot: no sample data for ...`; add it to `SCREENSHOT_API`.

## Conventions

- **Styling:** use tokens only (`var(--brand)`, `var(--space-4)`). Never hard-code colours. Both themes must stay readable. The theme is `<html data-theme>`: it follows the OS until the user toggles it in the sidebar.
- **Forms:** use `TextField`, `TextAreaField` and `SelectField`; never hand-write `<label>` + `<select className="spv-input">`.
- **Session data:** query keys are not scoped by accountant, so logging in and any 401 drop every cached query except `me` and the public stats (`removeAccountData`). Keep it that way when adding queries.
- **Status:** always show it through `StatusBadge` (tone, icon and word). A certificate is `expiring` when its refresh token ends within 30 days; this is derived in `lib/format.ts`, not stored.
- **Copy:** Romanian with ș/ț (comma below), and imperative button labels ("Adaugă firmă"). Say what happened, then why, then what to do. Backend error messages are already Romanian and are shown as they are.
- **Formats:** dates `DD.MM.YYYY` · CUI as `RO 12345678` in mono · amounts `12.480,00`.
- **e-Factura** has four pages: uploads and their state (`/efactura`), messages from ANAF (`/efactura/messages`, with import into the archive: per message, the selection, or the whole period in batches of 50), the archive (`/efactura/archive`, received/sent tabs, filters in the URL, `/efactura/archive/:archiveId` for one invoice with PDF/XML/ZIP and email) and the validator (`/efactura/validator`). Invoices can also be sent and validated from the Facturi list. **e-Transport** is still a placeholder. Both use `DataTable` + `StatusBadge` (`ok`, `nok`, `processing`), following the design system's InvoicesMock.
