# Changelog

## [1.1.0] - 2026-12-02
- Synced single-source versioning (`1.1.0` in `package.json`, read dynamically by Android `build.gradle`, Vite `__APP_VERSION__`, and CI release notes) and added `npm run version:check`.
- Added native mobile Export/Import JSON (`@capacitor/filesystem`, `@capacitor/share`), `@capacitor/preferences` mirroring for stats, config, sync state, and active mid-duel saves, 100 KB import validation, and a Copy/Paste JSON fallback.
- Added user-owned Google Drive `appDataFolder` sync (`suitduel_save_v1.json`) via `@capgo/capacitor-social-login` and Google Identity Services with automatic background sync on duel completion, settings changes, and app resume, plus silent re-auth across upgrades.
- Added active mid-duel persistence with a startup **Continue Game / Start New Game** prompt.
- Configured persistent Android keystore signing and automated `ANDROID_VERSION_CODE` in CI for in-place updates.
- Added `public/privacy.html` and in-app Backup & Privacy modal.
