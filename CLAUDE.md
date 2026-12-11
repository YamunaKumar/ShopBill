# ShopBill: project summary and hand-off (for VS Code / Claude Code)

Owner: Yamuna. A billing, stock and GST-invoice app for her own mobile phone shop (A4 printer, UPI QR payments, Tamil Nadu GST).
Paste this file into the project root as `CLAUDE.md` so Claude in VS Code has full context.

## 1. The three code bases

| Folder / zip | What it is | Status |
|---|---|---|
| `ShopBillRN` (`ShopBill-ReactNative-CLI.zip`) | **Main app.** React Native 0.76.5 CLI, Android. Built and running on her phone ("working super good"), then extended. | Latest changes (menu, Home, purchase date, supplier invoices, GSTIN rules) are **not yet built or tested on a device**. Syntax and SQL checked only. |
| `ShopBillDesktop` (`ShopBill-Desktop.zip`) | Windows desktop: Electron + Vite + React 19 + sql.js. No scanner or OCR, no sharing with the phone. | Tested in browser and Electron under Linux. `.exe` not built yet (must run `npm run dist` on Windows). **Does not yet have:** Phone/Accessories categories, storage field, purchase date, supplier invoices, menu/Home, mandatory GSTIN. |
| `ShopBill.zip` | Old Expo prototype. | Obsolete. Ignore. |

## 2. Original requirements
- Editable shop details (name, address, contact, GSTIN). Multiple shops, switchable. Default billing shop = the one marked "Use this shop for billing", else the first shop added.
- IMEI + serial per sold item as invoice lines. Inventory (stock added per shop, sold items drawn from it).
- Discount field. Buyer name/address/mobile stored and retrievable. Repeat-buyer history.
- Formal A4 GST tax invoice: print, or PDF shared on WhatsApp.

## 3. Features in the React Native app (current)
**Navigation:** bottom tabs removed. `Home` (master page, Yamuna's design 2026-12-11: dark top bar #343A40 with ShopBill name + round account button -> Cloud sync; "Welcome to ShopBill"; white strip of 5 numbers: phones, TVs, accessories in stock, today's sales and purchases; tiles with a coloured left edge and emoji icon: New Bill, Stock, Stock Transfer, Invoices, Customers, Shop, Supplier (= Invoices on the supplier tab via `{type:'supplier'}`); Products tile and menu item removed 2026-12-11; 2 columns from 720 px wide) opens first; hamburger menu (top left) opens Home, New bill, Stock, Buyers, Invoices, Shop. Implemented as a bottom-tab navigator with the tab bar hidden (no new native deps). App starts on Shop if the active shop has no GSTIN.

**Stock (`InventoryScreen`):**
- Category switch **Phone | Accessories**. Phone: model name, brand, colour, **Memory (storage)** chips 32 GB to 1 TB, **RAM** chips, IMEI 1 (first field, replaces EAN for phones; TVs: serial no first, optional; a TV without a serial is counted by qty like an accessory, with a serial it is 1 unit: `isUnitItem(row)` in catalog.js, used by billing, transfers, createTransfer; accessories have no EAN and no serial box), IMEI 2, serial; no MRP, HSN or GST % box (HSN and GST % from the item type, GST % editable in New bill; a scanned MRP fills selling + purchase price); "Scan box label" fills everything; the Scan button next to IMEI 1 / IMEI 2 / Serial opens the same photo label scan with only that field (`OcrScanner only={['imei2']}`, `findSerial` in ocrParse) (2026-12-11); qty fixed at 1. Accessories: scrollable sub-category chips (Headset default, Charger, Power bank, Mouse pad, Mouse, then the shop's own types such as Smart Watch from table `subcats`; `src/SubcatChips.js`: a + chip (last in the row) opens a text box, saved on Done/leave; tapping a selected own type renames it everywhere); IMEI/serial/memory/RAM hidden; qty editable. The add/edit form has a ✕ close icon at the top. New supplier-invoice items of unknown category ('other') get their accessory type chosen in the item popup (brand and model from the invoice description, editable; HSN fixed).
- **Purchase date and time** field (default now, typed `YYYY-MM-DD HH:mm`, "Now" button). Stored in `inventory.purchase_date`.
- Shop combo (new stock saved under selected shop), list shows shop name, category, purchase date. Filters: shop ("All shops"), in stock/sold/all (Sold = lines with a sale in `invoice_lines` or status sold, shown with the qty sold, so partly sold accessories appear), type combo on the In stock / Sold / All row (`Dropdown inline`: box as wide as its text, right-aligned; the list floats over the page under the box, nothing moves; All types / Phones / TVs / Accessories; Accessories opens a folding row: folded it shows the chosen type ▾, open it is headed "Accessory type" with the chips, scrolled to the chosen one; picking folds it). Search by name/brand/colour/RAM/storage/subcategory/shop/IMEI/serial with a barcode scan icon. Bottom of the list: a collapsible "Total" section (header: grand total at the right + chevron; open: one line per category with units and selling value of what is listed). Edit, Delete, Clear. Duplicate IMEI (IMEI 1 or 2) blocked.
- OCR box-label scan (ML Kit, offline) fills brand, model, colour, RAM, MRP (`src/ocrParse.js`). Scanner has torch, tap-to-focus, "Close scanner" button.

**Billing (`BillingScreen`):** shop combo, buyer by 10-digit mobile (repeat-buyer autofill), search/scan items, phone lines qty 1, accessory lines have -/+ qty limited to stock, editable price, discount % or Rs (spread proportionally across lines), payment mode (Cash/UPI/Card/Finance). Line price = selling price before GST; ONE GST % for the whole bill (default 18, 0/5/12/18/28) and CGST+SGST vs IGST chosen with ✎ on the "Bill total" box; GST added on top, lines saved GST-included with that rate (no per-item GST, 2026-12-11). Blocks save if shop has no GSTIN or any line price is 0.

**Invoices (`InvoicesScreen`):** switch **Customer invoices | Supplier invoices**.
- Customer: 3 levels. **List** (search by invoice no/customer/shop, shop filter, date filter, sort; card shows invoice no, shop, customer, date, payment mode, amount) → **InvoiceDetailScreen** (shop, date, payment mode, customer, each sold item as its own row with qty/rate (before GST)/amount, a GST section (price before GST, discount, CGST+SGST or IGST with %, round off), total; header: PDF, Share, ⋮ Print). Editable since 2026-12-11 (not for staff): ✎ per item = qty (phones/TVs with serial stay 1; max = sold here + in stock) and rate before GST, red trash removes an item (Yes/No; the last item cannot go), ✎ on GST = type + one % for the bill, ✎ on Customer = name, mobile (10 digits), address, GSTIN (buyer found by mobile or added, `customer_json` updated); "Save changes" calls `updateInvoice` in db.js (one transaction: lines, totals with the same discount amount, stock back/out), number and date unchanged. Whole-invoice delete (not staff): red trash on each list card and "Delete this invoice" at the bottom of the details, Yes/No (`askDeleteInvoice` in InvoicesScreen -> `deleteInvoice` in db.js: items back into stock, lines + bill removed in one transaction; the number is not reused) → **InvoicePdfScreen** (the A4 invoice HTML in a WebView via react-native-webview; header: Download via Android Save-as, Share). Phone back button: PDF → details → list.
- Supplier (`PurchaseScreen`): **purchase date is the main date**. Supplier identified by GSTIN (unique; known supplier autofills). Fields: supplier invoice no, optional IRN, optional printed total (must match computed total within Rs. 1). Lines: Phone (IMEI 1 = the "Batch" value on supplier invoices) or Accessory, HSN, GST %, rate incl. tax, optional selling price. CGST+SGST vs IGST decided by comparing first two digits of supplier and shop GSTIN. Duplicate (supplier, invoice no) and duplicate IMEI blocked. Hand-entry form (2026-12-11) matches Stock: phone IMEI 1 (Batch) + IMEI 2 with photo-scan buttons (that field only), TV serial optional (no serial = qty editable; `createPurchase` keeps the qty), accessories no EAN/serial, no HSN/GST % boxes (from the item type). Saving inserts stock rows (cost = rate incl. tax, price = optional selling price or 0, purchase_date = invoice purchase date) plus `purchase_lines`.

**Stock transfer (`TransfersScreen` history, `NewTransferScreen` 3 steps Shops → Products → Review + success, `TransferDetailScreen`):** menu and Home item "Stock transfer". From/To shop (never the same) and date; only the From shop's in-stock items; phones/TVs ticked per IMEI/serial (or −/+), accessories −/+ up to available (oldest stock line first). `createTransfer` in `src/db.js` runs in ONE transaction and re-checks stock (double tap = one transfer): a whole line changes `shop_id`; part of an accessory line lowers the source qty and tops up the same item in the other shop (or adds a copy). Number `ST/FY/0001`, one series for all shops. No delete: "Reverse transfer" makes a new transfer back (original becomes 'reversed'); a copy made by a transfer merges back into the original line. Tables `transfers`, `transfer_lines`.

**Shop (`ShopScreen`):** GSTIN **mandatory, valid 15-char format, unique across shops**; state code auto-filled from GSTIN; "Use this shop for billing" requires a saved GSTIN.

**Buyers (`CustomersScreen`):** buyer list with purchase history.

## 4. Data model (SQLite via op-sqlite, `src/db.js`)
- `shops(id,name,address,phone,gstin,state_code,prefix,terms,last_seq,active)`
- `inventory(id,name,hsn,gst_rate,imei,imei2,serial,cost,price,qty,status,added_on,purchase_date,brand,color,mrp,ram,storage,category['phone'|'accessory'],subcategory,shop_id)`; unique partial indexes on imei, imei2. (An old unused `exp_date` column still exists.)
- `customers(id,name,mobile UNIQUE,address,gstin)`; `invoices` (+ `shop_json`, `customer_json` snapshots); `invoice_lines`.
- `suppliers(id,name,gstin UNIQUE,address,phone,state_code)`; `purchases(...,UNIQUE(supplier_id,invoice_no))`; `purchase_lines`.
- Migration: `addCols()` adds missing columns on old databases; old stock backfilled to category 'phone', default shop, and `purchase_date=added_on`.
- Invoice number: `PREFIX/FY/0001` per shop, FY April to March (e.g. `INV/26-27/0001`). Prefix uniqueness is enforced in the desktop app only.
- GST: prices are GST-inclusive; bill discount spread proportionally; round to the rupee with a round-off line; amount in words (Indian system).

## 4b. Cloud sync (Supabase, two-way) — phase 1 done and working with the real project (2026-12-07); PWA phase 2 built; staff UI phase 3
- Decisions: keep Android app + add PWA; two-way sync; owner + staff (staff limited to their shop, no deletes, no supplier invoices); invoice and transfer numbers from the cloud (`next_number` RPC), so billing needs internet once cloud is set up.
- `src/syncCore.js` (no RN imports, tested by `node scripts/test-sync.mjs`): adds `uid`, `updated_at`, `dirty` to every synced table plus triggers (insert/update mark dirty, delete -> `sync_deleted`); `sync_ctl.applying=1` silences triggers while sync writes. Push sends dirty rows (links as uids, `shop_uid` for staff rules); pull applies rows newer than local (newest `updated_at` wins), maps uids back to local ids, matches natural keys (mobile, gstin, brand, hsn+ean, imei...). First sync pulls first and drops the untouched starter shop. Local-only columns: `shops.active`, `shops.last_seq`.
- `src/sync.js`: Supabase client (session in the `kv` table), `kickSync()` after bills, supplier invoices, categories/sub-categories, transfers; also on start, foreground, every 5 min. `cloudNumber()`.
- `supabase/schema.sql`: `sync_rows` (JSON rows), `members`, `invites`, `counters`, RPCs `ensure_member`, `invite_staff`, `next_number`, `push_rows`; row level security for owner/staff.
- `CloudScreen` (menu "Cloud sync"): project URL + anon key, sign in / create account, status, Sync now, owner adds staff.
- op-sqlite wrapper `execAsync` splits on ";" — create triggers with `runAsync` (one statement).
- The shop's project URL + anon key are built in (`src/cloudDefaults.js`; a value saved on the device wins). No passwords in code: the Supabase session stays signed in; the last e-mail is remembered (`kv.cloud_email`). Signed in, the Cloud sync page shows only Sync status; "Account and settings" shows the rest.
- **Login gate (App.js):** not signed in -> `LoginScreen` (mobile +91 -> SMS OTP via Supabase phone auth, `sendOtp`/`verifyOtp`; "Sign in with e-mail" as backup) -> sync -> no shop with a GSTIN -> `GstSetupScreen` (GSTIN -> `gstLookup` = Edge Function `supabase/functions/gst-lookup` holding `GST_API_KEY`, default service gstincheck.co.in, GST-portal field names; or typed by hand) -> app. Log out returns to login (`onSignedOut`). SMS: Supabase test numbers for now, Twilio later (decided 2026-12-07). The GST registry cannot be searched by mobile number; lookup is by GSTIN.
- Mobile on accounts: `members.phone`; e-mail accounts link a mobile in Cloud sync (`linkPhone`, OTP type `phone_change`); staff can be invited by mobile (`phone_invites`, `invite_staff_phone`). `ensure_member()` now also returns `phone` (schema.sql drops and recreates it).
- Project URL must be only `https://<ref>.supabase.co` (".../rest/v1/" gives "invalid path specified in request url"); `cleanProjectUrl()` trims it.

## 4c. PWA (browser version, phase 2)
- Same `App.js` + `src/` drawn with react-native-web, built by Vite 8 (`vite.config.mjs`, root `web/`). `npm run web` (try at http://localhost:5173), `npm run build:web` -> `dist-web/` (static site: Netlify Drop / Vercel).
- `*.web.js` files replace the phone file. Rule (Yamuna): never hide import options on the web. Camera scanning is on wherever the browser has a camera (since 2026-12-11; before that only in the installed PWA).
  - `src/Scanner.web.js`: camera (installed PWA or normal tab, 2026-12-11 change by Yamuna) -> zxing barcode scan (torch if available) plus the typing/USB box; no camera -> typing/USB box only.
  - `src/OcrScanner.web.js` (Yamuna's flow, 2026-12-11): camera with a red frame + Torch -> "Take photo" (ImageCapture still photo, else video frame) -> only the part inside the red frame is read once by tesseract.js (`src/webOcr.js`, eng data downloaded on first use) -> `parseBoxText` -> photo + values shown -> "Use this" / "Take again"; no camera -> message. Colour = the words after the "Colour/Color" label (or the next line).
  - `parseBoxText` (`src/ocrParse.js`) also returns `storage`, `imei`, `imei2` (15-digit numbers passing the Luhn check digit, so misread numbers are dropped). Barcode scanner on the web: after 3 s without a barcode it also OCRs the printed IMEIs (one -> used, two -> listed to tap). Supplier hand entry (phones) has "Scan box label".
  - Supplier PDF import on web: `src/pdfRead.web.js` (file chooser + pdf.js text via `src/pdfTextRows.js`, same row shape as ML Kit; verified identical parse on `samples/Phone.pdf` vs `Phone.ocr.json`). Scanned (image-only) PDFs have no text -> message to use the phone app. Phone reader moved to `src/pdfRead.js`.
- `web/shims/`: `opsqlite.js` = op-sqlite API on sql.js, whole DB saved to IndexedDB (debounced after writes, on hide/close), one tab only (Web Locks; second tab shows "already open"); `print.js` = print / Share / Save via the browser print window ("Save as PDF"); supplier PDF import is phone-only; webview = iframe; RN internals used by react-native-screens stubbed. `web/polyfills.js`: `Alert.alert` as a dialog, BackHandler no-op.
- Publishing: GitHub Pages (https://yamunakumar.github.io/ShopBill/). `.github/workflows/auto-merge.yml`: every push to `cloud-sync` is merged into `main` by the bot, which then starts `pages.yml` (build + deploy) with `gh workflow run` (a bot push alone does not trigger workflows). Merge conflict = failed run, main unchanged. Pushing `main` directly also publishes.
- `web/public`: manifest, `sw.js` (offline start; Supabase never cached), icons. Data in the browser is separate per browser/PC; it fills from the cloud on first sync.
- Tested in headless Chrome: Home, menu, Stock add, New bill -> invoice saved -> invoice view, data kept after reload, Alert dialogs, second-tab message. Not yet tested: sign-in + sync with the real project from the browser, printing on the A4 printer.

## 5. Key files (React Native)
`App.js` (navigator), `src/db.js` (schema, `createInvoice`, `createPurchase`), `src/invoice.js` (calc, HTML invoice, print/share), `src/ui.js` (Field, DateTimeField, Btn, Chip, Segmented, Dropdown, ScanIconButton, Card), `src/Menu.js`, `src/catalog.js` (RAM/storage/sub-category lists), `src/dt.js` (date helpers), `src/Scanner.js`, `src/OcrScanner.js`, `src/ocrParse.js`, `src/ShopPicker.js`, `src/useShop.js`, `src/screens/*`, `scripts/gradle.js`, `android/gradle.properties` (VisionCamera code scanner on, frame processors off).
Libraries: op-sqlite, react-native-vision-camera 4.7.3, @react-native-ml-kit/text-recognition, react-native-print / html-to-pdf / share, react-native-webview (invoice PDF view), react-navigation v6 (native + bottom-tabs), react-native-screens, safe-area-context. `.npmrc` has `legacy-peer-deps=true`.

## 6. Build and run (Windows)
- Keep the project in a **short path** (e.g. `E:\ShopBill`) to avoid long-path codegen errors; use `npm ci`/`npm install`.
- Use `npm run build:apk` (cross-platform `scripts/gradle.js`, not `./gradlew`). Lint is disabled for release builds (`lint { checkReleaseBuilds false }`).
- Desktop: `npm install`, `npm start`; `npm run dist` on Windows for the installer and portable `.exe`. Data at `%APPDATA%\ShopBill\shopbill.db`, PDFs in `Documents\ShopBill Invoices`, daily auto-backups (14 kept). Tests: `npm run test:db`, `node scripts/browser-test.cjs`.

## 7. Past problems already solved (do not repeat)
`./gradlew` not recognised on Windows; react-native-screens codegen ENOENT from a long or incomplete node_modules path; lintVitalReportRelease "No variants exist"; npm ERESOLVE (legacy-peer-deps); OCR not working because the camera was deactivated on capture; OCR brand wrongly taken from "Manufactured by ..." lines; invalid `inset` style.

## 8. Sample supplier invoice (analysed)
Amar Communications Oppo (GSTIN 33BYFPN4517H1ZI) to Sree Velan Mobiles (33BZOPB2536E2ZP), invoice ACO/2349/26-27 dated 20-Nov-26, e-invoice with IRN. One line: OPPO F35 5G 6/128GB Wave Blue, HSN 85171300, qty 1, Rs. 37,499 incl. tax (taxable 31,778.81, CGST 9% 2,860.09, SGST 9% 2,860.09, round off 0.01). "Batch" 869862081222351 = IMEI 1. This is the model for the supplier invoice screen.

## 9. Open items and decisions to confirm
1. **Build and test the latest phone-app changes on a device** (nothing from the menu/Home/supplier-invoice/purchase-date round has run on Android yet).
2. Purchase price is saved **including tax**; ask whether it should be ex-tax (input tax credit).
3. Supplier PDF import (auto-fill from text PDF) offered, not built. Better suited to the desktop app.
4. Desktop app needs the same changes: categories, storage, purchase date, supplier invoices, Home/menu, mandatory unique GSTIN.
5. Billing currently searches all stock in the phone app; the desktop app only offers the selected shop's stock. Decide which is wanted.
6. Unanswered: what "after clicking Close scanner, scanning should start" means; date picker instead of typed date/time; supplier invoice view/edit/delete after saving (currently view only); editing/deleting stock created from a supplier invoice does not update the purchase record.
7. Possible polish: one-time prompt for existing shops with duplicate or missing GSTIN, purchase return, payments to suppliers.

## 10. Style notes for working with Yamuna
Plain-language replies; she wants a **flowchart first** for new features, then the code, changes made in the existing project (not a new one), delivered as a zip she can drop into VS Code. Shop uses A4 printer. Windows PC.

## 11. UI colour scheme (use on every new or redesigned screen)
- **Section headers** (collapsible): background **#E2F1EB** (RGB 226, 241, 235); title dark navy `#14213D`; icon, pencil and chevron dark green `#0E5A3C`.
- **All buttons: #0A8F78**: filled buttons, outline buttons (border + text), selected tabs/segments and chips. Set once as `C.btn` in `src/ui.js`.
- **Totals / amounts to highlight:** green text `#1B7A3E` on `#DDF3E2`; info banners and strips `#E6F4EA`.
- **Icons:** pencil ✎ for edit and a red outline trash (`TrashIcon` in `src/ImportGroup.js`) for delete, no circles around icons; delete always asks Yes/No.
- **Reuse** `GSection`, `Tile`, `Badge` and the `G` colours from `src/InvoiceUI.js`, and `Btn` from `src/ui.js`, instead of new colours.
