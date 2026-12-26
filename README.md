# Sifr — صِفر (GitHub APK starter)

Offline-first Arabic RTL starter for an Android local records list with backup and Bluetooth Classic RFCOMM.

## Important status

This is a starter/MVP, not yet production-grade. Data persists locally in `localStorage` (not Room); backup is JSON and is **not encrypted**; synchronization uses a basic revision/timestamp merge and the Bluetooth plugin's data event. Bluetooth handshaking, multi-packet framing, comprehensive conflict resolution, and rigorous tests need verification on two real Android phones. Use only with records you have permission to store.

## Build APK using GitHub Actions

1. Create a new GitHub repository.
2. Upload the contents of this folder to the repository root (including hidden `.github` folder).
3. Commit to the `main` branch.
4. Open **Actions** tab.
5. Select **Build Sifr Android APK** and run workflow, or wait for push workflow.
6. Open the completed run, scroll to **Artifacts**, download `Sifr-debug-APK`.
7. Extract ZIP and install `app-debug.apk` on Android.

## Local preview

With Node.js installed:
```bash
npm install
npm run build
```
Preview `index.html` with a local server (Bluetooth functions are Android-only and won't work in browser).

## Bluetooth note

The app relies on the Android-only Capacitor Bluetooth Classic plugin. Pair the two phones in Android Bluetooth settings before using the app. The plugin's API docs: https://github.com/yesprasoon/capacitor-bluetooth-communication

## Privacy and security

- Records remain locally on each device until explicitly exported or sent to the paired device.
- The JSON backup is plaintext; store it carefully.
- This MVP doesn't implement end-to-end authentication between the two peers.
- Don't enter highly sensitive information. Improve authentication and encrypt backups before production use.
