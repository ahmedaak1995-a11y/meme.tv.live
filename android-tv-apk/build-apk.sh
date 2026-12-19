#!/usr/bin/env bash
set -euo pipefail

APP_URL="${1:-https://memetv.ai.studio}"
echo "=== Building MEMI TV APK (Phone + Tablet + Android TV) ==="
echo "Target URL: ${APP_URL}"

cd "$(dirname "$0")"

if command -v gradle >/dev/null 2>&1; then
  gradle assembleDebug -PAPP_URL="${APP_URL}"
  echo "APK generated at: app/build/outputs/apk/debug/app-debug.apk"
elif [ -x "./gradlew" ]; then
  ./gradlew assembleDebug -PAPP_URL="${APP_URL}"
  echo "APK generated at: app/build/outputs/apk/debug/app-debug.apk"
else
  echo "Gradle is not installed in this environment."
  echo "Open the 'android-tv-apk' folder in Android Studio and click: Build -> Build Bundle(s) / APK(s) -> Build APK(s)"
  exit 1
fi
