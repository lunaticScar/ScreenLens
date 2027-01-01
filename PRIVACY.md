# ScreenLens Privacy Policy

**Last updated:** December 20, 2026

ScreenLens is an independent desktop utility designed to run locally on your Windows computer with no mandatory cloud backend and no user accounts.

## Data ScreenLens Processes
- **Screen Captures:** When you trigger a capture shortcut and select a rectangular region, the cropped image is processed locally in memory using Sharp.
- **Offline OCR (`Select Text`):** Text recognition runs entirely offline on your PC using the built-in Windows OCR engine (`Windows.Media.Ocr`). A short-lived temporary image file is deleted immediately after recognition completes.
- **Google Lens Uploads:** Images are sent **only** when you explicitly confirm (`Search with Lens`) — or if you manually disable the confirmation prompt in Settings. Uploads go directly from your browser session to Google Lens (`lens.google.com`) over HTTPS. ScreenLens does not run an intermediary server and never receives, stores, or logs your image on external servers.
- **Local Preferences & Logs:** Settings (shortcut, output format, confirmation toggle) and lightweight diagnostic logs are stored strictly on your device in `%APPDATA%\screenlens`.

## Chrome Extension Permissions
- `nativeMessaging`: Communicates strictly with the local ScreenLens desktop app via `com.screenlens.host`.
- `tabs` & `scripting`: Opens Google Lens and submits your confirmed capture.
- `storage`: Stores local extension connection status for the popup UI.
- Host permissions (`lens.google.com`, `www.google.com`, `consent.google.com`, `http://127.0.0.1/*`): Used solely to fetch the single-use local capture buffer and hand it off to Google Lens.

## No Tracking or Sale of Data
ScreenLens collects no analytics, telemetry, browsing history, cookies, or personal information, and does not sell or share user data with third parties.

## Trademark Notice
ScreenLens is an independent utility and is not affiliated with, endorsed by, or sponsored by Google LLC. Google Lens and Chrome are trademarks of Google LLC.
