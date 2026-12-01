# Changelog

## [0.2.0] - 2026-12-01
- Added native mobile Export/Import JSON (`@capacitor/filesystem`, `@capacitor/share`), `@capacitor/preferences` mirroring, 100 KB import validation, and a Copy/Paste JSON fallback.
- Added user-owned Google Drive `appDataFolder` sync (`suitduel_save_v1.json`) via `@capgo/capacitor-social-login` and Google Identity Services with side-by-side conflict confirmation and local losing-save backup.
- Configured persistent Android keystore signing and automated `ANDROID_VERSION_CODE` in CI for in-place updates.
- Added `public/privacy.html` and in-app Backup & Privacy modal.
