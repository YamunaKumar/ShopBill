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
    npm run build:apk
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
