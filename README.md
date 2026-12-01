# ShopBill – mobile shop billing (React Native CLI, Android)

Plain React Native 0.76 project (no Expo). Offline-first; data is stored in SQLite on the phone.

## Libraries
SQLite: @op-engineering/op-sqlite · Barcode/IMEI scan: react-native-vision-camera ·
Print: react-native-print · PDF: react-native-html-to-pdf · Share (WhatsApp): react-native-share

## One-time setup on your computer
1. Node.js 18+ and JDK 17.
2. Android Studio (installs the Android SDK). Set `ANDROID_HOME` to the SDK folder
   (Windows: `%LOCALAPPDATA%\Android\Sdk`, macOS: `~/Library/Android/sdk`).
3. `npm install`

## Run on a phone (debug)
Enable USB debugging on the phone, connect it, then:

    npm start            # terminal 1: Metro
    npm run android      # terminal 2: builds and installs the app

## Build the APK to install on the shop phone
    npm run build:apk   # works on Windows, macOS and Linux
APK: `android/app/build/outputs/apk/release/app-release.apk`. Copy it to the phone and install it
(allow "install unknown apps"). It is signed with the debug key, which is fine for sideloading.
For Google Play, create your own keystore and set it in `android/app/build.gradle`.

No Android Studio? Push this folder to a GitHub repository, open Actions > Build APK > Run workflow,
and download `ShopBill-apk` from the finished run.

## First run
Shop tab: enter name, address, phone, GSTIN, state code, prefix. Stock tab: add phones (scan IMEI).
Bill tab: buyer mobile, scan/search items, discount, payment, Save invoice, then Print or Share PDF.

## Notes
- New Architecture is on (default in RN 0.76); react-native-html-to-pdf 1.x needs it.
- The app id is `com.shopbillrn`. Change it in `android/app/build.gradle` if you want your own.

## Box label OCR (Stock tab)
"Scan box label (auto-fill)" photographs the label and reads it on the phone (offline, Google ML Kit).
It fills only Brand, Model (item name), Colour, RAM and MRP. IMEI, serial and prices are never filled from the label.
Every field stays editable. The text that was read is shown under the button so you can see what the camera saw.
In the scanner: tap the label to focus, use the Torch button in poor light, then tap Capture.
RAM is taken from "8GB RAM", "RAM: 8GB" or a pair like "8GB+128GB" (the smaller number). A lone "128GB" is storage, so RAM stays empty.

## Barcode scans
IMEI 1, IMEI 2 and Serial each have a Scan button. Every scanner opens ready to scan, has a Torch button and a
Close scanner button. Each one auto-picks the right kind of barcode; other barcodes it sees are listed so you can tap
the correct one. The scan icon next to a search box scans an IMEI or serial and searches for it (Stock and Bill tabs).

## Stock tab
- RAM: type it or tap a quick pick (2 GB ... 64 GB).
- Clear empties the form (and cancels an edit).
- Each item in All stock has Edit (loads it into the form above) and Delete.
- "Show items of" filters the list by shop; All shops shows every item.

## Shops
The Shop combo on the Bill and Stock tabs lists every shop added on the Shop tab and starts on the one marked
"Use this shop for billing" (the first shop added if none is marked). New stock is saved under the selected shop,
and the all-stock list shows each item's shop.

## Stock categories (Phone / Accessories)
- Stock tab has a **Phone | Accessories** switch at the top of the form.
- **Phone**: model name, brand, colour, memory (storage), RAM, MRP, IMEI 1, IMEI 2, serial number, label scan. Quantity is always 1.
- **Accessories**: scroll to pick the type (Headset is selected by default; Charger, Power bank, Mouse pad, Mouse). IMEI, serial, memory and RAM are hidden. Quantity is editable.
- All stock list has a type filter and shows the category on each item. Older items become Phones automatically.
- Billing: phone lines are quantity 1; accessory lines have - / + quantity limited to stock.

## Menu, Home, supplier invoices, purchase date
- The bottom tabs are gone. **Home** opens first (shop summary and shortcuts); the menu (three lines, top left) opens every section.
- **Stock**: new "Purchase date and time" field (today and now by default, format YYYY-MM-DD HH:mm, Now button). Shown on each stock item.
- **Invoices**: switch between Customer invoices and Supplier invoices. A supplier invoice uses the purchase date as its main date, checks the printed total, blocks duplicate invoice numbers and IMEIs, picks CGST+SGST or IGST from the GSTIN state codes, and adds the items to stock with that purchase date.
- **Shop**: GSTIN is required, must be valid and must be different for each shop. Billing and supplier invoices need the shop GSTIN.

## Products, EAN, HSN and manufacturer
- New **Products** menu: one row per EAN (model, category, sub category, brand, manufacturer, HSN, GST %, RAM, storage, colour). Edit HSN / GST % there; unsold stock of that product follows.
- Starting data (loaded once at first start): the **HSN list** (16 item types) and the **Brand list** (24 brands with manufacturer) from "Mobile Shop HSN & Brand Master". Samsung is set to Phones.
- **Stock** and **Supplier invoice** items have an EAN field (scan or type, 8 to 13 digits). A known EAN fills model, brand, colour, RAM, storage, HSN and GST %. A new EAN is added to the Product table on save. The manufacturer shows under Brand. HSN and GST % fill from the item type (Phone, Headset, Charger, Power bank).
- Supplier invoice: EAN is required for phones. If the invoice HSN differs from the saved product HSN you choose which to keep.
- S/N, IMEI 1 and IMEI 2 stay on each stock unit.
- Mouse and Mouse pad have no HSN in the list yet: type it by hand until your CA confirms the codes.

## Supplier list, invoice page and item popup
- Invoices > Supplier invoices: suppliers listed with their invoices (invoice no, date, total).
- Tap an invoice: new page with the invoice header and its items (model, category, manufacturer, discount, purchase amount).
- Tap an item: popup with supplier and GSTIN, shop and GSTIN, stock available, purchase amount, brand, model, manufacturer, HSN, GST %, EAN, IMEI.
- Supplier invoice lines have an optional discount (Rs) per item. Purchase amount = rate x qty - discount; stock cost uses it.
