# Family Money

An expense tracker for Android that a whole family can share, in English and Arabic.

**Install:** open [Releases](../../releases) on the phone and tap `FamilyMoney.apk` in the newest one.

**Build:** every push builds the APK and publishes it as a release (see the Actions tab). To build it yourself, open this folder in Android Studio, or run `./gradlew :app:assembleRelease`.

**Signing:** Android installs an update over an existing copy only when both were signed with the same key. The key is not in this repository. Save it as the secrets `SIGNING_KEY` (the key file, base64) and `SIGNING_PASSWORD` under Settings > Secrets and variables > Actions, and every build uses it. Until then each build gets a temporary key, so save a backup in the app and uninstall the old copy before installing a new one.

The app's screens are in `app/src/main/assets/web`.
