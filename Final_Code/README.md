# PrudenceMoney

An Android personal-finance app for tracking spending in Indian rupees. You can add expenses by hand, scan a paper receipt with on-device OCR, set a monthly budget, track rent, EMIs and subscriptions, and see where the money goes.

All data stays on the phone in SQLite. There is no server, no cloud account and no analytics. Login is local to the device, and the app says so on the login screen.

Stack: React Native 0.88 + Expo SDK 58 + TypeScript, expo-sqlite, React Navigation 7, react-native-svg (hand-drawn charts), expo-camera, expo-image-picker, expo-notifications, expo-secure-store, and a local Expo module in Kotlin that runs Google ML Kit Text Recognition.

---

## 1. Quick start (Windows, Command Prompt)

Prerequisites:

- Node.js 20 or newer (tested with Node 24.15, npm 11.14)
- Android Studio, which provides the JDK 21 (`jbr` folder) and the Android SDK
- **JDK 17** (for example Eclipse Temurin 17 from adoptium.net). The React Native Gradle plugin compiles with a Java 17 toolchain. Gradle finds a JDK 17 installed with the MSI by itself. For an unzipped JDK, set `JDK17_HOME` to its folder before running the build script. Without either, Gradle tries to download one through api.foojay.io, which fails on networks that block that host with "Cannot find a Java installation … matching {languageVersion=17}". On the development machine the JDK was unzipped to `%USERPROFILE%\.jdks\jdk-17.0.21.1+2`.
- An internet connection for the first native build (Gradle distribution and Maven dependencies, including ML Kit)
- An Android phone with USB debugging, or an Android Studio emulator (API 26+)

Expo Go **cannot** run this app because it contains a custom native module (the ML Kit OCR module). Use a development build or the release APK.

```cmd
cd C:\Users\LEGION\OneDrive\Desktop\se\PrudenceMoney
npm install
```

Optional configuration (see section 7):

```cmd
copy .env.example .env
```

### Run the tests and type-check

```cmd
npm test
npm run typecheck
```

### Development build on a device or emulator

```cmd
set JAVA_HOME=C:\Program Files\Android\Android Studio\jbr
set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk
npx expo run:android
```

This generates `android\` (if it is missing), builds a debug APK, installs it on the connected device or running emulator, and starts the Metro bundler. After the first build you can just run `npx expo start` and open the installed dev build.

### Release APK (installable without a computer)

```cmd
set JDK17_HOME=%USERPROFILE%\.jdks\jdk-17.0.21.1+2
scripts\build-apk.cmd
```

(Leave out the `set` line if JDK 17 was installed with the MSI.) The script runs `expo prebuild`, then `gradlew assembleRelease`. It uses Android Studio's JDK 21 for Gradle and the default SDK location unless `JAVA_HOME` / `ANDROID_HOME` are already set. The first build compiles React Native's C++ code and takes a while; later builds reuse it. The finished APK is copied to:

```
dist\PrudenceMoney.apk
```

Install it with:

```cmd
%LOCALAPPDATA%\Android\Sdk\platform-tools\adb install -r dist\PrudenceMoney.apk
```

or copy the file to a phone and open it (allow "install unknown apps" for your file manager).

The APK contains native code for `arm64-v8a` (practically every Android phone of recent years) and `x86_64` (Android Studio emulators), and is about 88 MB. To build a smaller phone-only APK, set `set ARCHS=arm64-v8a` before running the script.

Long Windows paths: the OneDrive project path makes some C++ object paths longer than the 260 characters that Ninja accepts. The config plugin `plugins/withShortCmakeObjectPaths.js` passes `-DCMAKE_OBJECT_PATH_MAX=250` to CMake, which makes CMake shorten those paths. Because `android\` is generated, the fix lives in the plugin, not in `android\`.

The release APK is signed with the debug keystore that Expo's template generates. That is fine for installing and testing, not for the Play Store. For a store build, create an upload keystore and configure signing (or use `npx eas-cli@latest build -p android`).

---

## 2. Features

### Launch and accounts
- **Animated splash**: the letters of "PrudenceMoney" start spread apart and converge into the word in about 1.1 s, then a tagline fades in. The whole thing takes about 2 s and runs on the native driver while the database opens in the background.
- **Sign up** with your name, email and password. The name is a display name only: spaces, accents and non-Latin scripts are fine (`Kevin Thomas Mathew`, `José`, `राहुल शर्मा`), and two accounts may share a name. It is trimmed, inner whitespace is collapsed, it must contain a letter or digit, and it is capped at 50 characters; control and invisible formatting characters are refused (emoji joiners are kept). Email format, password strength (8+ characters with a letter and a digit) and confirmation are validated too, and every invalid field is marked at once.
- **Login** uses the email address and password. The email is the unique login identity (case-insensitive) and every record is linked to the internal numeric user id, never to the name.
- **Forgot password**: there is no email server, so sign-up shows a one-time **recovery code** (format `XXXX-XXXX-XXXX`). Entering it with the account's email lets you set a new password. The code is single-use, and a new one is issued each time.
- Passwords and recovery codes are stored only as PBKDF2-HMAC-SHA256 hashes with a 16-byte random salt. In the Android app the hashing runs in Kotlin (`javax.crypto`) at 310,000 iterations and takes well under a second. Where the native module is missing (tests, Expo Go) a pure-JS fallback uses 30,000 iterations. The iteration count is stored with each account, so both kinds of hash keep verifying. Comparison is constant-time. The session (just the user id) is kept in `expo-secure-store`.

### Onboarding (first login only)
1. Monthly budget in ₹ (can be skipped)
2. Recurring commitments: yes/no, then add rent, EMI or subscription entries
3. Categories you want to cut down on ("goal categories"). These are preferences only, never blocks: they decide which categories get a monthly over-threshold warning and appear under Potential savings.

### Home dashboard
- **Today's spending**, compared with yesterday as a percentage. If yesterday was ₹0 the app says "No spending yesterday" instead of dividing by zero.
- **Quick actions**: Add expense, Scan receipt, Recurring, Analytics.
- **Monthly budget**: progress bar, percentage used, and amount left (or amount over). Below 90% it is normal, from 90% it shows a warning, and above 100% it shows "over budget". With no budget set it shows a "Set your monthly budget" prompt.
- A banner for recurring payments that are overdue or due within 3 days.
- A warning banner for goal categories whose spending this month is above their alert threshold (amount spent and how far above).
- **Recent transactions** with "See all", which opens the full history with search plus category and source filters.

### Expenses
- Add, edit and delete. Fields: amount, title, category → subcategory, date, payment method (UPI, cash, card, bank transfer, other) and an optional note.
- Categories: Food, Clothing, Transport, Household Bills (Electricity, Water, Wi-Fi, Maintenance, Gas, Maids, Extra), Groceries (Fruits, Vegetables, Medicines, Extra), Miscellaneous.
- The category is suggested from the title as you type, and the app learns from your corrections.
- Validation: amount between ₹0.01 and ₹10 crore with at most 2 decimals, a non-empty title, a subcategory where the category requires one, and no future dates. The database enforces the same rules with CHECK constraints.

### Recurring payments
- Rent, EMI or subscription, repeating weekly, monthly, quarterly or yearly. Month-end dates are clamped, so a payment due on the 31st falls on Feb 28/29 and goes back to the 31st afterwards.
- These are **reminders, not automatic payments**. "Mark paid" lets you confirm the amount, date and payment method, then creates the expense and moves the due date forward in one database transaction. "Skip this occurrence" (in the same sheet) moves the date without creating an expense. You can also pause, resume, edit or delete an entry.
- A local notification fires at 09:00 the day before each due date.

### Receipt scanning (OCR)
1. **Scan Receipt** tab: live camera preview with a receipt guide frame, flash toggle, capture, retake, and **gallery upload**. If the phone supports it, "Auto-crop scan" opens Google's ML Kit document scanner (via expo-camera), which corrects perspective.
2. The native Kotlin module (`modules/receipt-ocr`) decodes the image with subsampling, applies EXIF rotation and checks brightness, contrast and sharpness. If the first pass finds little text it runs a second pass on a grayscale, contrast-stretched copy. It then runs **ML Kit Text Recognition** fully on-device and returns lines with bounding boxes.
3. A TypeScript parser (`src/ocr`) groups words into printed rows (corrected for skew; rotated text and debris along the left edge of the photo are dropped) and extracts each field **with a confidence level and the evidence for it**. The rule throughout is that an empty field is better than a wrong one:
   - **Merchant**: the most prominent text near the top (row height), excluding delivery platforms (Zomato, Swiggy…), order/table/server/pickup lines, addresses, GSTIN/FSSAI lines and phrases. If you have saved a receipt from the same shop before, a near-match of the OCR text is replaced with the name you saved.
   - **Date and time** (time only when printed close to the date or clearly labelled).
   - **Line items**: amounts must be decimal on receipts that print decimals; integer prices are accepted only when the layout proves it (a price header, ≥2 integer rows that reconcile, or a matching subtotal). Quantity × rate is checked, split OCR tokens ("259 00", "80-00") are repaired, and names that wrap onto a second line are joined. Kitchen order tickets (KOT) are recognised and no prices are invented for them.
   - **Subtotal, tax, discount, charges (service / delivery / packing) and round-off**, each stored separately. Tax printed as "inclusive" is shown but not added again.
   - **Total**: only from a total-type label ("Grand total", "Net payable", "Bill amount"…), never the largest number on the receipt. It is **High** confidence only when it reconciles with subtotal/items + tax + charges − discount ± round-off, or matches the amount tendered; otherwise **Medium**. Without a total label, a tax-inclusive subtotal is used at Medium. A plain sum of items is only offered as a *suggestion* button; the total field stays empty.
   - **Anomalies** are flagged, not silently fixed: an item larger than the bill, items that don't add up to the subtotal, a likely one-digit misread.
   - **Payment method** only when the receipt names exactly one; otherwise the review shows "not printed".
4. Each item is categorised: learned mappings first, then merchant type and keyword rules, then (optionally) the LLM proxy. The LLM only suggests categories for items the rules are unsure about; it never reads or changes amounts. Totals in analytics are split **by item**, so a supermarket bill with fruit and detergent counts under both categories.
5. **Review screen** (nothing is saved until you press Save): every field carries a tag. **AUTO** = high confidence, **VERIFY** = medium confidence (check it), **ENTER** = could not be read reliably, left empty for you, **EDITED** = changed by you. Under each field the evidence is shown ("Grand total matches 782.00 − 503.80 + 20.00"). The breakdown (subtotal, tax, discount, charges, round-off) is editable, item warnings are shown on the item, and the raw OCR text is available. Leaving without saving asks for confirmation.
6. When you save, a category correction is remembered for next time. The temporary image is deleted unless you chose to keep it. Kept photos are copied into the app's private storage, shown on the transaction's detail screen, and deleted with the transaction or the account.

### Analytics
- This month / last month switch, with budget progress for the selected month.
- **Donut chart** by category. Tapping a slice or legend row highlights it with an animated glow and shows its share in the centre; a second tap or "View N transactions" opens the history filtered to it (receipts with items in that category are included). Shares above zero but below 0.05% read "<0.1%", never "0%".
- **Daily spending line chart** with a 7 / 30 / 90-day switch. Days with no spending are plotted as ₹0. Tap or drag to see a day's amount. It shows the period total, the average per tracked day and the change against the previous period (also drawable as a dashed line), plus a daily-budget reference line for 7 and 30 days. Days before you started tracking are not drawn, and there are explicit empty and "not enough data" states.
- **Monthly totals** bar chart (last 6 months).
- **Insight cards** computed from your records: top category, highest-spending day, last 7 days vs the previous 7, month-to-date vs the same days last month, budget status, and categories that grew.
- **Goal categories**: this month's spend against each goal category's alert threshold.
- **Potential savings** (clearly labelled as an estimate, for goal categories only): compares the last 30 days with the 30 before when at least 60 days have been tracked, otherwise the last 7 days with the 7 before when at least 14 have been tracked, otherwise says how many more days are needed. The estimated reduction is the increase over the comparison period (never negative), each rupee counted once per category through item-level allocation.

### Notifications
- Budget alerts at 90% and 100%. Each fires **once per month per budget amount** (deduplicated in `notification_history`), and changing the budget re-arms them.
- **Category threshold alerts**: one warning per goal category per month, only when that month's spending is strictly above the category's threshold. Defaults: Food ₹10,000, Clothing ₹10,000, Transport ₹5,000, Household Bills ₹10,000, Groceries ₹10,000, Miscellaneous ₹5,000. Edit them in Profile → Category alert thresholds (per category, with "Use default" and "Restore all defaults"). If you lower a threshold (or add a goal) so that the current month is already above it, the Home banner shows the warning at once but no notification is posted for a change you just made, and that month counts as warned. Checked after saving an expense, a receipt or a recurring payment, and switched off together with budget alerts.
- Recurring reminders the day before the due date. They are rescheduled when payments change, when you log in, and when the app starts.
- Notification channels are separate for budget and reminders. Both can be switched off in Profile, and there is a "Send test notification" button.

### Profile and settings
- Change display name (no uniqueness check; the login email is shown alongside), change password (requires current password), manage budget, recurring payments and categories to reduce.
- Theme: light, dark or system. Language selector (structure ready, English only for now).
- Notification preferences, demo data load/reset, about/privacy note.
- **Log out** keeps all data. **Delete account** requires the password and typing `DELETE`; it removes the user's rows (via `ON DELETE CASCADE`), kept receipt photos and scheduled notifications. Reminders for any other local account on the same phone are rescheduled the next time that account opens the app.

### Design system and motion
- **Tokens** live in `src/theme/theme.ts`: a forest-green brand with a brass accent used sparingly, warm paper neutrals in light mode and layered green-greys in dark mode (no pure black), plus state colours, a 4-pt spacing scale, radii (controls 14, cards 20, sheets 28), standard heights (controls 52, rows 60, tab bar 64) and an Inter type scale with tabular figures for every amount.
- **Motion** lives in `src/theme/motion.ts`: four spring presets (press, snappy, sheet, gentle), three durations and named easings. Everything animates transform or opacity on the native driver. Buttons, cards and rows compress slightly on touch; content fades and rises in with a short stagger; the tab bar's selection pill and the segmented controls slide; sheets spring up and can be dragged down; progress bars glide to their value; invalid fields shake once. Screen pushes slide, forms rise from the bottom, tabs cross-fade with a small shift.
- **Reduced motion**: when Android's "Remove animations" setting is on, springs and fades complete instantly, screen transitions become fades, the splash shows the finished wordmark without movement, and the OCR scanning sweep is not drawn.
- **Haptics** (`src/theme/haptics.ts`) are kept to meaningful moments: a light tick on selection changes and tab switches, a success pulse when something is saved, a warning pulse on a failed log-in or sign-up, and a firm tap on the camera shutter.
### Demo data
Profile → **Load sample data** adds 18 realistic transactions spread over the past few weeks, dated relative to today. They include a DMart receipt with 9 items. Every sample is tagged "Sample" in the UI. Loading twice is refused, and **Remove sample data** deletes only the sample rows.

---

## 3. Project structure

```
App.tsx                       boot sequence, splash, providers
index.ts                      entry point
app.json                      Expo config (permissions, plugins, icons, splash)
modules/receipt-ocr/          local Expo module (Kotlin)
  android/src/main/java/expo/modules/receiptocr/
    ReceiptOcrModule.kt       ML Kit text recognition + image checks
    NativeCryptoModule.kt     native PBKDF2-HMAC-SHA256
  index.ts                    JS wrapper: recognizeReceipt(uri), nativePbkdf2Sha256
  errors.ts                   strips Expo's wrapper text from native errors
plugins/withShortCmakeObjectPaths.js  config plugin for the Windows path limit
src/
  components/                 AppText, Button, Card, TextField, Chips, CategoryPicker,
                              DateField, Charts (Donut/Bar/Line), Misc (rows, banners,
                              states, FadeIn), Pressables (PressableScale), Sheet,
                              SelectRow, HeroSurface
  constants/categories.ts     category tree, payment methods, frequencies
  db/                         Db interface, expo-sqlite adapter, migrations
  repositories/               SQL access only (users, prefs, budgets, transactions,
                              recurring, mappings, notification history)
  services/                   auth, finance (dashboard/analytics), recurring, budget
                              alerts, onboarding, demo data, receipt draft/save,
                              notifications, session, receipt image storage,
                              categorization (rules, learned, optional remote)
  ocr/                        row builder + receipt parser (pure TypeScript)
  screens/                    auth, onboarding, home, expenses, recurring, scan,
                              analytics, profile
  navigation/                 root stack, bottom tabs, custom animated TabBar
  state/AppContext.tsx        session, preferences, theme, data-change signal
  theme/                      theme.ts (tokens), motion.ts (springs, reduced motion),
                              haptics.ts
  i18n/, utils/               strings, money/date/validation helpers
server/categorizer-proxy.mjs  OPTIONAL LLM proxy (holds the API key, not the app)
scripts/build-apk.cmd         release APK build
scripts/generate-icons.mjs    regenerates the PNG icons/splash
tests/                        unit + integration tests on an in-memory SQLite
```

Screens call services, services call repositories, and repositories run SQL. Pure logic (parsing, money, dates, recurrence, budget states, categorisation) has no React or Expo imports, so the same code runs in the tests.

---

## 4. Database schema

SQLite file `prudencemoney.db`, WAL mode, `PRAGMA foreign_keys = ON`. Versioned with `PRAGMA user_version` in `src/db/migrations.ts`; each migration and its version bump run in one transaction.

**All money is stored as INTEGER paise** (₹12.50 → 1250), so no floating-point arithmetic touches amounts. Dates are local `YYYY-MM-DD` text and timestamps are ISO-8601 UTC.

| Table | Purpose |
|---|---|
| `users` | display name (not unique, v4), email (case-insensitive unique login), PBKDF2 hash + salt + iterations, recovery code hash, onboarding flag |
| `user_preferences` | theme, language, notification switches, demo-data flag |
| `categories` | seeded category tree (`parent_id` for subcategories) |
| `user_category_preferences` | goal categories (categories to reduce) |
| `category_thresholds` | per-user monthly alert threshold per top-level category, `is_custom` flag (v3) |
| `monthly_budgets` | `month` = `YYYY-MM` or `default` |
| `recurring_payments` | kind, frequency, next due date, last paid, active, scheduled notification id |
| `transactions` | amount, title, category/subcategory, date/time, payment method, note, `source` (`manual`, `ocr`, `recurring`, `sample`), receipt subtotal/tax/discount, charges (v3), kept image URI (v2) |
| `transaction_items` | receipt line items with their own category, `auto_detected` / `user_corrected` flags |
| `merchant_category_mappings` | learned keyword → category from your corrections |
| `notification_history` | `UNIQUE(user_id, kind, ref_key)` stops duplicate alerts |

Indexes: `transactions(user_id, txn_date DESC, id DESC)`, `(user_id, category_id, txn_date)`, `(user_id, source)`, `transaction_items(transaction_id)`, `recurring_payments(user_id, active, next_due_date)`.

Migrations: v1 creates everything above; v2 adds `transactions.receipt_image_uri`; v3 adds `category_thresholds` (existing monthly targets become custom thresholds, everyone else gets the defaults) and `transactions.charges_paise`; v4 rebuilds `users` without the UNIQUE constraint on the display name (SQLite's documented table-rebuild procedure: foreign keys switched off outside the transaction, every column and id copied, `PRAGMA foreign_key_check` must pass before commit, foreign keys switched back on). No row is changed or deleted by any migration.

---

## 5. Dependencies

Runtime (all installed with versions matched to Expo SDK 58):

| Package | Why |
|---|---|
| expo, react, react-native | framework |
| expo-sqlite | local database |
| expo-secure-store | session token storage |
| expo-crypto | secure random bytes for salts and recovery codes |
| @noble/hashes | audited pure-JS PBKDF2 / SHA-256 |
| expo-camera | camera preview, torch, ML Kit document scanner |
| expo-image-picker | gallery upload |
| expo-file-system | deleting/keeping receipt images |
| expo-notifications, expo-device | local notifications |
| @react-navigation/native, native-stack, bottom-tabs, react-native-screens, react-native-safe-area-context | navigation |
| react-native-svg | donut and bar charts |
| @react-native-community/datetimepicker | date field |
| @expo/vector-icons, expo-font | icons; embeds the Inter font at build time |
| @expo-google-fonts/inter | Inter 400/500/600/700 font files (OFL licence) |
| expo-haptics | light haptic confirmation on selections and saves |
| expo-splash-screen, expo-status-bar, expo-system-ui, expo-build-properties | app shell, minSdk 26 |

Native (in `modules/receipt-ocr/android/build.gradle`): `com.google.mlkit:text-recognition:16.0.1` (bundled Latin model, works offline) and `androidx.exifinterface:exifinterface:1.3.7`.

Dev: typescript, @types/react, @types/node, tsx (runs the tests), eslint + eslint-config-expo (`npx expo lint`).

---

## 6. Tests

`npm test` runs 46 test groups against a real in-memory SQLite (Node's built-in `node:sqlite`) using the same migrations and repositories as the app. `npx tsc --noEmit` and `npx expo lint` are clean.

- money parsing and formatting, date and recurrence maths, share and percent-change formatting
- receipt parsing on six realistic Indian receipt layouts (supermarket, restaurant with GST and round-off, pharmacy, fuel, kirana with no total, GST printed after the total), on the exact rows ML Kit returned for a test receipt on the emulator (including its misreads), and on garbage input
- **five real receipt photos**: the ML Kit output for each is stored in `tests/fixtures/real-ocr/` (customer names redacted) and every field is checked against the printed receipt. Per-field results are in [docs/OCR_RESULTS.md](docs/OCR_RESULTS.md). `npx tsx scripts/ocr-parse.ts` prints the full parse for each fixture.
- anomaly flags, merchant memory, charges stored separately
- daily trend series (zero days, tracking start, previous period), goal comparisons and the 7/30-day window rule, distribution and "<0.1%"
- thresholds: defaults, custom values, restore, strictly-above rule, once per category per month, goal categories only
- migration v3 on a database populated through the v1 schema (data preserved, targets carried over)
- payment-method detection, row building for skewed photos, categorisation and learned mappings
- auth (sign up, duplicates, wrong password, all field errors at once, single-use recovery, PBKDF2 against the RFC test vectors, native and JS hashes interchangeable)
- onboarding, expense CRUD feeding the dashboard and budget, divide-by-zero cases
- database-level validation, deduplicated budget alerts, OCR save with item-level analytics
- analytics and savings figures computed from records, recurring payment confirmation
- demo data load/reset, logout vs account deletion

---

## 7. Optional LLM categorisation

Rule-based categorisation always runs on the device. For items it is unsure about, the review screen can ask an LLM, but **no API key is ever put in the app**: anything inside an APK can be extracted. Instead:

1. Run the proxy on a computer you control:
   ```cmd
   cd server
   npm install
   set ANTHROPIC_API_KEY=your-key
   node categorizer-proxy.mjs
   ```
2. Put its address in `.env` before building: `EXPO_PUBLIC_CATEGORIZER_URL=http://<your-pc-ip>:8787`

The proxy sends only item names and the merchant name, never amounts or personal data. It uses Claude (`claude-opus-5-5` by default, changeable with `CATEGORIZER_MODEL`) with a JSON schema restricted to the app's category ids. The app validates every answer and keeps the rule-based result if the proxy is missing, slow (8 s timeout) or returns anything unexpected. Answers from the LLM are labelled as such in the review screen.

---

## 8. Assumptions

- Single device, offline, several local accounts possible. No sync or backup.
- Currency is INR only, with Indian digit grouping (₹1,23,456.78).
- "Forgot password" cannot email anyone, so it uses the recovery code shown at sign-up. If you lose both the password and the code, the account cannot be recovered. That is deliberate: there is no back door.
- Budget is monthly. A month-specific value overrides the standing default.
- Categories to reduce are guidance and never block an expense.
- Recurring payments are reminders the user confirms, never automatic debits.
- Expenses cannot be dated in the future. Recurring start dates can be.
- The week starts on Monday.
- React Navigation was chosen over Expo Router, which the specification allowed. The scaffold's AGENTS.md prefers Expo Router; the app does not use file-based routing.

## 9. Extra features (beyond the specification)

- Recovery-code password reset that works fully offline
- ML Kit document scanner for auto-crop and perspective correction, where available
- Image quality checks with a contrast-enhanced second OCR pass
- Learned merchant/item → category mappings
- Item-level category split in analytics
- Search and source filters in transaction history
- Skip-occurrence and pause/resume for recurring payments, and an estimated monthly commitments total
- Option to keep receipt photos, viewable later from the transaction
- Due-soon banner for recurring payments on the dashboard
- Test notification button, dark theme

## 10. Incomplete features and known limitations

- **OCR accuracy is measured on five real receipts only** (see [docs/OCR_RESULTS.md](docs/OCR_RESULTS.md)); that is far too few to state an overall accuracy rate. Known misses on them: OCR misspells some merchant and item names (shown as VERIFY), one receipt prints no readable time, a kitchen order ticket has no prices to read, and the Domino's delivery slip yields no merchant name.
- **OCR has been tested on the emulator, not on a physical phone camera.** On an Android 17 (API 37) emulator (Pixel 6 Pro image), a gallery upload of a generated supermarket receipt was read in about 8 s. Merchant, date, total (₹534, not the ₹600 tendered or ₹66 change), tax, all 5 items with categories and the payment method came out correctly, and the saved bill showed up in history and analytics. Real photos of faded thermal paper, crumpled receipts, handwriting and non-Latin scripts (Hindi and other languages) will read poorly. ML Kit's bundled model is Latin-script only.
- Notification delivery while the app is killed depends on the phone's battery optimisation (some manufacturers delay or drop scheduled notifications). Budget alerts are checked when an expense is saved, not in the background.
- Only English strings exist. The language setting and `t()` structure are in place for adding more.
- No export/backup, no multi-currency, no income tracking, no cloud sync.
- iOS is not configured or tested. The OCR module is Android-only; on iOS the scan screen would say OCR is unavailable.
- The release APK is debug-signed (see section 1).
- **What was verified on the emulator** with the release APK: sign-up with recovery code, onboarding, the dashboard figures, adding an expense with validation and category suggestion, a rent reminder added during onboarding, sample data, the analytics numbers (checked by hand), a test notification, logout and login (including a wrong password), and the OCR flow above. The camera capture path and the ML Kit document scanner need a real camera and were not exercised.
- Expo Go cannot run the app (custom native module).

## 11. Privacy

Everything is stored in the app's private storage on the phone. Camera permission is used only for receipts. Microphone and broad storage permissions are explicitly blocked in `app.json`. OCR runs on-device. Nothing leaves the phone unless you configure the optional categoriser proxy, and then only item names are sent.
