# بناء تطبيق ميمي (MEMI TV) بصيغة APK لجميع الأجهزة

يدعم هذا المشروع في ملف **APK واحد**:
- هواتف Android
- الأجهزة اللوحية (Tablets)
- شاشات وأجهزة **Android TV / Google TV** (مع بانر Leanback وريموت كنترول كامل: الأسهم، موافق/OK، رجوع، تغيير القنوات Channel+/Channel-، كتم الصوت، تشغيل/إيقاف مؤقت).

## الطريقة 1: عبر Android Studio (الأسهل والأسرع)
1. افتح المجلد `android-tv-apk` داخل **Android Studio**.
2. انتظر حتى ينتهي Gradle Sync تلقائياً.
3. لتغيير رابط المنصة عند الحاجة، عدّل `APP_URL` داخل `app/build.gradle.kts` (الافتراضي: `https://memetv.ai.studio`).
4. من القائمة العلوية اختر: **Build ← Build Bundle(s) / APK(s) ← Build APK(s)**.
5. ستجد ملف التثبيت الجاهز في:
   `android-tv-apk/app/build/outputs/apk/debug/app-debug.apk`

## الطريقة 2: سطر الأوامر (Gradle)
```bash
cd android-tv-apk
chmod +x build-apk.sh
./build-apk.sh https://memetv.ai.studio
```

## الطريقة 3: عبر Bubblewrap (TWA)
```bash
npm install -g @bubblewrap/cli
cd android-tv-apk
bubblewrap build
```
*(يمكنك استبدال `sha256_cert_fingerprints` داخل `public/.well-known/assetlinks.json` ببصمة مفتاح التوقيع الخاص بك لإخفاء شريط المتصفح بالكامل).*

## التثبيت على Android TV
1. فعّل خيار تثبيت التطبيقات من مصادر غير معروفة على التلفزيون.
2. انقل ملف `app-debug.apk` عبر USB أو تطبيق Send Files to TV.
3. ثبّت التطبيق — سيظهر بأيقونة وبانر **MEMI TV** في واجهة Android TV الرئيسية مع دعم كامل للريموت كنترول.
