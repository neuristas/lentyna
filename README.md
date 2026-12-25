# Lentyna

Personal EPUB library PWA (Lithuanian UI). Reads a shared OneDrive / SharePoint folder through
Microsoft Graph, shows the books as a bookshelf, and reads them in an integrated epub.js reader.

React · TypeScript · Vite · Tailwind CSS · MSAL Browser · Microsoft Graph · epub.js · IndexedDB · Workbox.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run icons      # regenerate PNG icons from public/favicon.svg
```

The app is fully static (no backend, no client secret). Host `dist/` on any **HTTPS** origin
(GitHub Pages workflow included in `.github/workflows/deploy.yml`; set *Settings → Pages → Source*
to **GitHub Actions**. Netlify, Cloudflare Pages or your own server work too; the build uses
relative paths, so any sub-path such as `/lentyna/` is fine). On Android open the URL in Chrome → menu → **Install app**.

## One-time Microsoft setup (needed for the OneDrive integration)

Browser cookies do not give API access, so the app signs in with MSAL (authorization code + PKCE).

1. <https://entra.microsoft.com> → **App registrations** → **New registration**
   - Name: `Lentyna`
   - Supported account types: **Accounts in any organizational directory (Multitenant)**
   - Redirect URI: platform **Single-page application (SPA)**, value = the exact URL the app is
     served from, with trailing slash (the app shows it in *Nustatymai → Kaip gauti programos ID*).
     Add `http://localhost:5173/` too for development.
2. **API permissions** → Microsoft Graph → Delegated → **Files.Read.All** (read-only).
3. In *Nustatymai → Ryšio nustatymai* enter the **Application (client) ID** and the **shared
   folder address** (copy it from the browser while the shared OneDrive folder is open). Both are
   stored only in that browser. The client ID can also be baked in with the repository variable
   `VITE_MSAL_CLIENT_ID`; it is public, not a secret. The folder address is never in the source.
4. *Nustatymai → Prisijungti su „Microsoft“*. Sign-in goes to the folder owner's tenant, derived
   from the folder address (`contoso-my.sharepoint.com` → `contoso.onmicrosoft.com`), so a guest
   account receives a token for that tenant.

### What can block guest access

| Symptom at sign-in | Cause | What to do |
|---|---|---|
| "Need admin approval" | Tenant does not let guests consent to apps | Ask the tenant admin to approve the app, or use the catalog import |
| "Account does not exist in tenant" | Folder was shared by one-time passcode, no guest account exists | Graph cannot work; use the catalog import |
| Sync error `folderNotResolved` | Folder not resolvable by URL | Paste the original invitation link into *Kvietimo nuoroda* and sync again |

### Fallback: catalog import

1. On a desktop browser open the shared folder while signed in.
2. DevTools console → paste `tools/export-catalog.js` (also *Nustatymai → Kopijuoti scenarijų*).
   It lists the folder recursively via SharePoint REST with your browser session (read-only) and
   downloads `lentyna-katalogas.json` with real file names and the exact per-file URLs.
   For covers and real titles use `tools/export-covers.js` instead (*Scenarijus su viršeliais*): it
   reads only the OPF and cover of each EPUB, is resumable, and downloads `lentyna-virseliai.zip`.
3. *Nustatymai → Importuoti katalogą* (accepts the JSON, CSV or ZIP).

Catalog books get the full shelf, search, favourites, collections and **Atverti OneDrive**.
In-app reading of a catalog book needs its file once (*Pridėti atsisiųstą failą* on the book page).

### Private library server

*Nustatymai → Bibliotekos serveris* links the shelf to a web library that serves the same folder
(`GET /api/books`, `/api/books/:id/file`, `/api/books/:id/cover`, `/reader.html?id=`), for example on a
Tailscale network. If it sends `Access-Control-Allow-Origin` for this site, Lentyna syncs the list and
opens books in its own reader (offline copies, highlights). If not, the server's reader is shown inside
Lentyna and the list is imported once with `tools/export-library.js`. The address stays on the device.

## How it works

- `src/lib/graph.ts` – GET-only Graph client: resolves the folder (`/shares/u!…` with
  `Prefer: redeemSharingLinkIfNecessary`, site path, sharedWithMe), crawls sub-folders with
  `@odata.nextLink` pagination, 429/503 back-off.
- `src/lib/sync.ts` – incremental sync by item id + eTag; auto-sync on start / foreground;
  background metadata queue (3 concurrent).
- `src/lib/zip.ts`, `epubMeta.ts` – reads OPF metadata and the cover with HTTP Range requests,
  so large books are not downloaded just to show a cover. Covers are downscaled and cached.
- `src/lib/files.ts` – on-demand book download, cached in IndexedDB for offline reading.
- `src/screens/Reader.tsx` – epub.js reader: paginated/scrolled, themes, fonts, TOC, bookmarks,
  highlights, notes, search, progress, time left, resume.
- `src/nav.ts` – history-backed navigation (Android back button closes sheets/reader first).

## Privacy

Everything stays on the device (IndexedDB + MSAL cache). The app talks only to Microsoft
(`login.microsoftonline.com`, `graph.microsoft.com`, SharePoint download URLs). Fonts are bundled.
It never writes to OneDrive. *Nustatymai* has sign-out, clear book cache, and delete all data.

## Verification status

Tested end-to-end in Chromium (Pixel 7 emulation) against a **mocked** Graph API serving real
EPUB files: sync, pagination, sub-folders, range-based covers, new-book detection, reader,
annotations, resume, catalog import, offline reload and reading, back navigation.

**Not yet tested against the real OneDrive folder** – that requires the app registration above
and an interactive sign-in. The catalog export script is likewise untested on the live site.
