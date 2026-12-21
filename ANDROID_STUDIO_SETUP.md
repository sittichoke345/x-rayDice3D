# วิธีเปิดโปรเจกต์ X-ray Dice 3D ใน Android Studio และสร้างไฟล์ APK

โปรเจกต์นี้เตรียมไฟล์ `capacitor.config.json` ไว้แล้ว เพื่อให้ห่อเป็นแอป Android Studio ได้ง่าย โดยชี้ไปยังเซิร์ฟเวอร์ HTTPS เพื่อให้ระบบตรวจสอบภาพวัตถุ (`/api/verify-object`) ทำงานได้โดยไม่ต้องฝัง API Key ไว้ในไฟล์ APK

## 1. นำโค้ดออกจาก AI Studio ลงเครื่องคอมพิวเตอร์
กดปุ่ม **GitHub** ในแชทเพื่อซิงก์โค้ดไปยัง Repository ของคุณ แล้ว `git clone` ลงเครื่อง

## 2. ติดตั้ง Capacitor และสร้างโฟลเดอร์ Android
เปิด Terminal ในโฟลเดอร์โปรเจกต์แล้วรันคำสั่ง:

```bash
npm install
npm install @capacitor/core @capacitor/android
npm install -D @capacitor/cli
npx cap add android
```

## 3. เพิ่มสิทธิ์กล้อง ไมโครโฟน และอินเทอร์เน็ต
เปิดไฟล์ `android/app/src/main/AndroidManifest.xml` แล้วตรวจสอบว่ามีสิทธิ์เหล่านี้ก่อน `<application>`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />

<uses-feature android:name="android.hardware.camera" android:required="false" />
<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />
```

## 4. ซิงก์และเปลี่ยน URL เซิร์ฟเวอร์ (ถ้าเผยแพร่ลิงก์ใหม่)
หากคุณกด **Publish** ได้ลิงก์ถาวรใหม่ ให้แก้ค่า `"url"` ใน `capacitor.config.json` เป็นลิงก์ถาวรของคุณ จากนั้นรัน:

```bash
npm run build
npx cap sync android
npx cap open android
```

## 5. Build เป็นไฟล์ APK ใน Android Studio
1. รอ Android Studio โหลด Gradle เสร็จ
2. ไปที่เมนู **Build → Build Bundle(s) / APK(s) → Build APK(s)**
3. เมื่อเสร็จแล้ว กด **locate** เพื่อรับไฟล์ `app-debug.apk`
4. ส่งไฟล์ `app-debug.apk` เข้ามือถือ Android แล้วกดติดตั้งได้เลย (อาจต้องอนุญาต "ติดตั้งแอปจากแหล่งที่ไม่รู้จัก")
