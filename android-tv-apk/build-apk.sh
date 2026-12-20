#!/usr/bin/env bash
set -euo pipefail

APP_URL="${1:-https://ais-pre-5ue4mofj34xrrnob4a2ayc-904747422986.europe-west2.run.app}"
X_API_KEY="${2:-}"

echo "=== Building Native MEMI TV APK (Kotlin + Compose + Media3 ExoPlayer) ==="
echo "Target URL: ${APP_URL}"

cd "$(dirname "$0")"

if command -v gradle >/dev/null 2>&1; then
  gradle assembleDebug -PAPP_URL="${APP_URL}" -PX_API_KEY="${X_API_KEY}"
  echo "APK generated at: app/build/outputs/apk/debug/app-debug.apk"
elif [ -x "./gradlew" ]; then
  ./gradlew assembleDebug -PAPP_URL="${APP_URL}" -PX_API_KEY="${X_API_KEY}"
  echo "APK generated at: app/build/outputs/apk/debug/app-debug.apk"
else
  echo "Gradle is not installed in this environment."
  echo "Open the 'android-tv-apk' folder in Android Studio and click: Build -> Build Bundle(s) / APK(s) -> Build APK(s)"
  exit 1
fi
