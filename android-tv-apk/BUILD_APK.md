# بناء تطبيق الأندرويد الأصلي ميمي (MEMI TV) — Kotlin + Jetpack Compose + Media3 ExoPlayer

هذا المجلد يحتوي على **مشروع Android أصلي كامل** يدعم في ملف **APK واحد**:
- هواتف Android
- الأجهزة اللوحية (Tablets)
- شاشات وأجهزة **Android TV / Google TV** (واجهة `NavigationRail` + بانر Leanback + تحكم كامل بالريموت كنترول D-pad)

## المميزات المدمجة في التطبيق
- واجهة **Material 3 Dark** مطابقة لهيكل الموقع بدون تأثيرات ثلاثية أبعاد أو نيون.
- مشغل **Media3 ExoPlayer** أصلي يدعم **HLS / DASH** مع زمن تحميل منخفض جداً وتحويل تلقائي فوري لأسرع سيرفر بديل عند أي انقطاع.
- مشغل `WebView` مدمج احتياطي لسيرفرات `iframe / embed`.
- عميل **OkHttp** يربط التطبيق تلقائياً بنقاط `/api/v1/android/*` عبر الترويسة الدائمة `X-API-Key`.
- شاشة **«الربط»** داخل التطبيق لتحديث `APP_URL` و`X-API-Key` مباشرة دون إعادة بناء الـ APK عند الحاجة.

## الطريقة 1: عبر Android Studio (الأسهل)
1. افتح المجلد `android-tv-apk` داخل **Android Studio**.
2. انتظر حتى يكتمل **Gradle Sync**.
3. من لوحة التحكم `/meme` انسخ **عنوان الخادم (`APP_URL`)** و**كود `X-API-Key`**.
4. يمكنك تمريرهما وقت البناء أو لصقهما مباشرة من داخل التطبيق عبر تبويب **«الربط»**.
5. اختر: **Build ← Build Bundle(s) / APK(s) ← Build APK(s)**.
6. ستجد ملف APK في:
   `android-tv-apk/app/build/outputs/apk/debug/app-debug.apk`

## الطريقة 2: عبر سطر الأوامر (مع دمج كود X-API-Key)
```bash
cd android-tv-apk
chmod +x build-apk.sh
./build-apk.sh "https://YOUR_APP_URL" "memi_ak_YOUR_X_API_KEY"
```

## نقاط API التي يستهلكها التطبيق (تتطلب ترويسة `X-API-Key`)
- `GET /api/v1/android/bootstrap`
- `GET /api/v1/android/topics?type=tv|radio`
- `GET /api/v1/android/channels?topic=bein_sport&type=tv`
- `GET /api/v1/android/bein`
- `GET /api/v1/android/channel/{channelId}/streams?type=tv`
