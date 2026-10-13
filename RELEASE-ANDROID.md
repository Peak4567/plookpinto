# คู่มือปล่อยแอป Android (PlookPinto)

เอกสารนี้สำหรับ Peak4567 การปล่อยแอปขึ้น Google Play ทำด้วย **Gradle บนเครื่องของเจ้าของเอง** ไม่ใช้ EAS Build และไม่มี OTA (`expo-updates` และ `eas.json` ถูกเอาออกแล้ว) ทุกการอัปเดตต้องผ่าน Play Store

| รายการ | ค่า |
|---|---|
| Package / applicationId | `com.peak.plookpinto` |
| โฟลเดอร์ native | `plookpinto-frontend/android/` (**commit ไว้ใน git แล้ว** ไม่ใช่ไฟล์ที่สร้างอัตโนมัติ) |
| `versionName` ปัจจุบันใน repo | `1.0.0` (ต้องตรงกับ `version` ใน `app.json`) |
| `versionCode` ปัจจุบันใน repo | `1` (ดูกติกาในข้อ 4) |
| ชื่อตัวแปร signing | `PLOOKPINTO_UPLOAD_STORE_FILE`, `PLOOKPINTO_UPLOAD_STORE_PASSWORD`, `PLOOKPINTO_UPLOAD_KEY_ALIAS`, `PLOOKPINTO_UPLOAD_KEY_PASSWORD` |

> **สำคัญ:** keystore สำหรับอัปโหลด (upload key) คือกุญแจที่ใช้เซ็น AAB ถ้าหายและไม่มีสำรอง การอัปเดตแอปตัวเดิมจะทำยากมาก เก็บสำรองอย่างน้อย 2 ที่ที่แยกกัน (ดูข้อ 1.4)

---

## 0. สิ่งที่ต้องมีบนเครื่อง

- **JDK** (ตามเวอร์ชันที่ Android Gradle Plugin ของโปรเจกต์ต้องการ — ตรวจในไฟล์ `android/` ก่อน VERIFY) และตั้ง `JAVA_HOME`
  เครื่องมือ `keytool` และ `jarsigner` มากับ JDK
- **Android SDK** พร้อม build tools และ platform ตาม `android/build.gradle` (`compileSdkVersion`, `buildToolsVersion`, `ndkVersion`)
- **Node.js** ตาม `plookpinto-frontend/package.json` และ `npm ci` ไว้แล้วในโฟลเดอร์ `plookpinto-frontend`
- **Google Play Console** บัญชีที่เป็นเจ้าของแอป `com.peak.plookpinto`

```powershell
cd E:\PlookPinto\plookpinto\plookpinto-frontend
npm ci
```

---

## 1. สร้าง upload keystore (ทำครั้งเดียว)

### 1.1 สร้างไฟล์ keystore นอก repo

เก็บไฟล์นอก repo เด็ดขาด (ตัวอย่างโฟลเดอร์ `C:\Users\walid\keys\`):

```powershell
New-Item -ItemType Directory -Force -Path "C:\Users\walid\keys" | Out-Null

keytool -genkeypair -v `
  -storetype PKCS12 `
  -keystore "C:\Users\walid\keys\plookpinto-upload.jks" `
  -alias plookpinto-upload `
  -keyalg RSA -keysize 2048 `
  -validity 10000
```
- keytool จะถามรหัสผ่าน keystore และข้อมูลผู้ออกใบรับรอง (ชื่อ/องค์กร/ประเทศ `TH`) ตั้งรหัสที่ยาวและเก็บไว้ในตัวจัดการรหัสผ่าน
- `-validity 10000` (ประมาณ 27 ปี) เผื่อให้ key ใช้ได้นานพอ (Google Play กำหนดอายุขั้นต่ำของ key ไว้ — VERIFY ตัวเลขปัจจุบันในเอกสารของ Play Console)
- **ใช้นามสกุล `.jks` เท่านั้น** เพราะ `.gitignore` ของ repo ครอบคลุม `*.jks` (แต่ยังไม่ครอบคลุม `*.keystore`)
- รหัส keystore กับรหัส key อาจเป็นค่าเดียวกันได้ (PKCS12 บังคับให้เหมือนกัน)

### 1.2 ตรวจ keystore

```powershell
keytool -list -v -keystore "C:\Users\walid\keys\plookpinto-upload.jks" -alias plookpinto-upload
```
จด **SHA-256** และ **SHA-1** ของ certificate ไว้ เพราะ Play Console จะถามตอนลงทะเบียน upload key

### 1.3 ใส่ค่าใน gradle.properties ระดับผู้ใช้ (ไม่ commit)

ไฟล์นี้อยู่ที่ `C:\Users\walid\.gradle\gradle.properties` (Gradle user home) **ไม่ใช่** `gradle.properties` ใน repo:

```properties
PLOOKPINTO_UPLOAD_STORE_FILE=C:/Users/walid/keys/plookpinto-upload.jks
PLOOKPINTO_UPLOAD_STORE_PASSWORD=<รหัส keystore>
PLOOKPINTO_UPLOAD_KEY_ALIAS=plookpinto-upload
PLOOKPINTO_UPLOAD_KEY_PASSWORD=<รหัส key>
```
- ใช้เครื่องหมาย `/` ในพาธ เพราะ `\` ใน `.properties` เป็นอักขระ escape
- ถ้าไม่มีค่าครบทั้ง 4 ตัว `build.gradle` จะไม่ยอมสร้าง release artifact และแสดงข้อความว่า `PLOOKPINTO_UPLOAD_*` ยังไม่ได้ตั้งค่า (การ build แบบ debug ไม่ได้รับผลกระทบ)
- การ build release ด้วย debug keystore ถูกบล็อกโดยเจตนา ดังนั้นไม่มีทางที่ AAB ที่ใช้ขึ้นสโตร์จะเซ็นด้วย key ผิด

### 1.4 สำรอง keystore

- เก็บไฟล์ `plookpinto-upload.jks` และรหัสผ่านอย่างน้อย 2 ที่ที่แยกกัน (เช่น flash drive เข้ารหัส + ตัวจัดการรหัสผ่าน)
- **ห้าม** อัปโหลดไฟล์ keystore ไปที่แชต อีเมล หรือ cloud แบบไม่เข้ารหัส
- ทดสอบว่าเปิดสำรองได้จริงอย่างน้อยปีละครั้ง (`keytool -list` ด้วยไฟล์สำรอง)

---

## 2. ก่อน build: ตรวจ native project

- โฟลเดอร์ `android/` ถูก commit แล้ว Expo **ไม่** sync ให้อัตโนมัติจาก `app.json`
- ตรวจว่าไม่มีการอ้างถึง OTA เหลืออยู่ (รันจากโฟลเดอร์ `plookpinto-frontend`):
  ```powershell
  Get-ChildItem -Path android -Recurse -File -Exclude *.keystore,*.jks |
    Select-String -Pattern "expo-updates","expo_runtime_version","EXPO_RUNTIME_VERSION"
  ```
  ควรไม่พบผล (ถ้าเจอให้แจ้งทีมพัฒนา อย่าแก้เองด้วยการ prebuild)

### 2.1 เมื่อไหร่ควรรัน `expo prebuild`

รันเฉพาะเมื่อมีการเปลี่ยน config เนทีฟ เช่น เพิ่ม/ลบ plugin ใน `app.json`, เปลี่ยน permission, เพิ่ม native library, อัปเกรด Expo SDK

```powershell
cd E:\PlookPinto\plookpinto\plookpinto-frontend
npx expo prebuild --platform android --no-install
```

**คำเตือนสำคัญ:** `prebuild` เขียนทับไฟล์ที่ Expo ควบคุม (เช่น `android/app/build.gradle`) ส่วนการตั้งค่า **signing** และ guard ที่เราเขียนเองอาจหายได้ ทุกครั้งหลัง prebuild ให้ทำดังนี้:
1. `git diff -- plookpinto-frontend/android` อ่านทุกการเปลี่ยนแปลง
2. ตรวจว่ายังมีบล็อก `signingConfigs.release` ที่อ่าน `PLOOKPINTO_UPLOAD_*`, `buildTypes.release` ที่ใช้ `signingConfigs.release`, และ `gradle.taskGraph.whenReady` ใน `app/build.gradle`
3. ถ้าหาย ให้กู้จาก git (`git checkout -- <ไฟล์>` เฉพาะส่วนที่ไม่ควรเปลี่ยน) แล้วใส่ค่าที่หายกลับเอง **ห้าม** commit โดยไม่ได้ตรวจ
4. ตรวจ `versionCode` และ `versionName` ยังเป็นค่าที่ตั้งตามข้อ 3

### 2.2 การแจ้งเตือน (push) ของ V3 — ต้องทำก่อน build รอบนี้

รอบ V3 เพิ่มโมดูลเนทีฟ `expo-notifications` (มี plugin ใน `app.json` แล้ว) และ `expo-document-picker` (อยู่ใน `package.json` แล้ว) จึงต้อง **build Android ใหม่** ทุกครั้ง และ **Expo Go ไม่สามารถรับ push ระยะไกลได้** (ทดสอบ push ด้วย build ที่ติดตั้งจริงเท่านั้น) รายละเอียดฝั่งหลังบ้านดูที่ `SETUP-BACKEND.md` ข้อ 3.10 (g)

1. **`google-services.json`** — ดาวน์โหลดจาก Firebase console ของแอป Android `com.peak.plookpinto` แล้ววางที่
   `plookpinto-frontend\android\app\google-services.json` (ตำแหน่งมาตรฐานของ Google Services Gradle plugin)
   - ไฟล์นี้เป็นไฟล์ตั้งค่าของแอป ไม่ใช่ secret ฝั่งเซิร์ฟเวอร์ แต่เจ้าของต้องตัดสินใจก่อน commit และห้ามสร้างไฟล์ปลอมขึ้นมาแทน
   - secret ฝั่งเซิร์ฟเวอร์คือ `FCM_SERVICE_ACCOUNT` ซึ่งอยู่ที่ Supabase Edge secret เท่านั้น ห้ามใส่ใน repo
2. **`app.json`** — มี `expo-notifications` ใน `plugins` (พร้อม `color` แล้ว) ถ้าใช้ `googleServicesFile` ให้ตั้งภายใต้ `android` ให้ชี้ไปยังตำแหน่งจริง เช่น `./android/app/google-services.json` (VERIFY)
3. **ผลกระทบต่อโฟลเดอร์ `android/` ที่ commit ไว้ (VERIFY ข้อ I.4 ใน `supabase/DESIGN-V3.md`)** — `app.json` ที่แก้แล้วจะไม่ไปแก้ `android/` เองโดยอัตโนมัติ เลือกหนึ่งทาง:
   - **(ก) prebuild:** รัน `npx expo prebuild --platform android --no-install` แล้วทำตามข้อ 2.1 *ทุกขั้น* (อ่าน `git diff`, กู้บล็อก `signingConfigs.release` และ `gradle.taskGraph.whenReady`, ตรวจ `versionCode` / `versionName`)
   - **(ข) แก้มือ:** เพิ่ม Google Services plugin ใน `android/build.gradle` และ `android/app/build.gradle` เอง (ตรวจก่อนว่ายังไม่มี) แล้วอ่าน `git diff` ให้ครบ
   - บันทึกว่าเลือกทางใดและผลลัพธ์ไว้ใน `SETUP-BACKEND.md` ข้อ 13.9 #16
4. **สิทธิ์ `POST_NOTIFICATIONS`** — Android 13 ขึ้นไปต้องขอสิทธิ์ตอนรันจริง และ manifest ต้องประกาศไว้ ณ ตอนเขียนเอกสารนี้ `android/app/src/main/AndroidManifest.xml` **ยังไม่มี** permission นี้ (ตรวจแล้ว) จึงต้องได้มาจาก expo-notifications (prebuild) หรือเพิ่มเอง หลัง build ให้ตรวจ manifest ที่ merge แล้ว:
   ```powershell
   cd E:\PlookPinto\plookpinto\plookpinto-frontend
   Get-ChildItem -Path android\app\build\intermediates -Recurse -Filter AndroidManifest.xml | Select-String -Pattern "POST_NOTIFICATIONS"
   ```
   ต้องพบบรรทัดที่มี `android.permission.POST_NOTIFICATIONS` อย่างน้อยหนึ่งไฟล์ (ถ้าไม่พบ ห้ามอัปโหลดขึ้นสโตร์)
5. **build และทดสอบ** — ใช้ `npx expo run:android` สำหรับ debug หรือ `.\gradlew.bat clean bundleRelease` (ข้อ 4) สำหรับ AAB แล้วทดสอบการแจ้งเตือนบนเครื่องจริงตาม `SETUP-BACKEND.md` ข้อ 3.10 (g)
6. **เลขเวอร์ชัน** — รุ่นที่มีการแจ้งเตือนเป็นรุ่นใหม่ ต้องเพิ่ม `versionCode` และตั้ง `versionName` ให้ตรงกับ `app.json` ตามกติกาข้อ 3 เสมอ

---

## 3. ตั้งค่าเวอร์ชัน (ก่อนทุกการ build ขึ้นสโตร์)

เลขเวอร์ชันมี 2 ที่ที่ต้องตรงกัน:

| ไฟล์ | ค่า | ใช้ทำอะไร |
|---|---|---|
| `plookpinto-frontend/app.json` → `expo.version` | เช่น `2.0.0` | ค่าทางการของแอป |
| `plookpinto-frontend/android/app/build.gradle` → `versionName` | เช่น `"2.0.0"` (ต้องตรงกับ app.json) | แอปอ่านค่านี้จากแพ็กเกจที่ติดตั้ง (`nativeApplicationVersion`) และใช้เทียบกับ `latest_version` / `min_supported_version` ในฐานข้อมูล |
| `plookpinto-frontend/android/app/build.gradle` → `versionCode` | จำนวนเต็มเช่น `2` | Play Store ใช้เทียบว่าเป็นรุ่นใหม่กว่าหรือไม่ |

### กติกา versionCode
- **ต้องเพิ่มขึ้นเสมอ** ทุกครั้งที่อัปโหลด AAB เข้า Play Console ไม่ว่า track ใด (internal/closed/production)
- ห้ามใช้ `versionCode` ซ้ำ แม้ build นั้นจะถูกยกเลิกไปแล้ว
- ตรวจค่าล่าสุดที่อัปโหลดแล้วได้จาก Play Console → App bundle explorer / Release overview ถ้า upload ถูกปฏิเสธเพราะ versionCode ให้เพิ่มเลขแล้ว build ใหม่
- repo ตอนนี้ตั้ง `versionCode 1` ถ้ายังไม่เคยอัปโหลดรุ่นใดขึ้น Play Console เลขนี้ใช้ได้ครั้งแรก แต่ถ้าเคยอัปโหลดแล้ว ต้องเลือกเลขที่สูงกว่า

### กติกา versionName
- รูปแบบ `MAJOR.MINOR.PATCH` (เช่น `2.0.0`)
- ต้องตรงกับ `version` ใน `app.json` และ `latest_version` / `min_supported_version` ในฐานข้อมูลทุกตัวอักษร (การเทียบเป็นเชิงตัวเลขต่อส่วน ดู `src/lib/version.ts`)
- แนะนำ: การเปลี่ยนแปลงที่ทำให้แอปเก่าใช้ฐานข้อมูลใหม่ไม่ได้ (เช่น V2 auth) ควรเพิ่ม MAJOR (ตัวอย่าง `2.0.0`) ส่วนแก้บั๊กเล็กเพิ่ม PATCH — การตัดสินใจเป็นของเจ้าของ

### ตัวอย่างการแก้ไขสำหรับรุ่น V2
```json
// app.json
"version": "2.0.0"
```
```groovy
// android/app/build.gradle (ใน defaultConfig)
versionCode 2
versionName "2.0.0"
```
ค่าในตัวอย่างนี้ **เป็นตัวอย่างเท่านั้น** ให้ตรวจ versionCode กับ Play Console ก่อนใช้จริง

---

## 4. Build AAB

ทำใน PowerShell (ไม่ใช่ `./gradlew` แบบ bash):

```powershell
cd E:\PlookPinto\plookpinto\plookpinto-frontend\android
.\gradlew.bat clean bundleRelease
```

- ผลลัพธ์: `E:\PlookPinto\plookpinto\plookpinto-frontend\android\app\build\outputs\bundle\release\app-release.aab`
- ถ้า build ล้มเหลวด้วยข้อความ `PLOOKPINTO_UPLOAD_*` ให้กลับไปข้อ 1.3
- คำสั่ง `npm run android:release` (= `expo run:android --variant release`) เป็นการ **build APK แล้วติดตั้งลงอุปกรณ์** ใช้ทดสอบ release บนเครื่องจริงเท่านั้น ไม่ใช่สำหรับอัปโหลดสโตร์ ถ้าต้องการ APK ทดสอบภายนอก ใช้ `.\gradlew.bat assembleRelease`

### 4.1 ตรวจ AAB ก่อนอัปโหลด

```powershell
cd E:\PlookPinto\plookpinto\plookpinto-frontend\android\app\build\outputs\bundle\release
jarsigner -verify -verbose -certs app-release.aab
```
- ต้องแสดงว่า `jar verified` และ certificate เป็น upload key ของเรา (SHA-256 ตรงกับข้อ 1.2)
- ตรวจขนาดและ versionCode/versionName: เปิดใน Play Console หลังอัปโหลดจะแสดงให้เช่นกัน

### 4.2 ทดสอบ release บนเครื่องก่อนขึ้นสโตร์

- ติดตั้ง APK ของ `assembleRelease` หรือใช้ `npm run android:release` กับอุปกรณ์จริง
- ทดสอบ: เปิดแอปครั้งแรก (ไม่มี session), สมัคร/ล็อกอิน OTP, หน้าสินค้า, ตะกร้า, และการตรวจเวอร์ชัน (ถ้า `latest_version` สูงกว่าเวอร์ชันที่ติดตั้ง แอปควรแสดงข้อความแนะนำอัปเดต)

---

## 5. อัปโหลดเข้า Play Console

**ครั้งแรกเท่านั้น**
1. สร้างแอปใหม่ (หรือใช้แอปเดิม) ด้วย package name `com.peak.plookpinto` (เปลี่ยนไม่ได้ในอนาคต)
2. เปิด **Play App Signing** (ค่าเริ่มต้นของแอปใหม่) — Google จะเก็บ app signing key ไว้ เราเก็บเพียง upload key ตามข้อ 1
3. ลงทะเบียน upload key: ในการอัปโหลดครั้งแรกระบบจะขอ certificate ของ upload key (ใช้ค่า SHA-256 จากข้อ 1.2 ตรวจว่าตรงกัน)
4. กรอก Store listing, Data safety, นโยบายความเป็นส่วนตัว, content rating, target audience ให้ครบตามที่ Play Console กำหนด (ข้อมูลส่วนตัวที่แอปเก็บ: อีเมล, ชื่อ, เบอร์โทร, ที่อยู่จัดส่ง, รูปโปรไฟล์, เอกสารยืนยันตัวตนร้านค้า — ต้องประกาศให้ตรง)

**ทุกครั้งที่ปล่อยรุ่นใหม่**
1. Play Console → Testing → **Internal testing** → Create new release → อัปโหลด `app-release.aab`
2. ใส่ release notes (ภาษาไทย) อธิบายการเปลี่ยนแปลง
3. ทดสอบกับทีมภายใน (ถ้าเป็นรุ่น V2 ที่มีการเปลี่ยน auth ให้ทดสอบทั้งสมัคร/ล็อกอิน/ซื้อสินค้า)
4. เมื่อพร้อม: Production → Create new release (อาจเลือก staged rollout เช่น 10% → 50% → 100%)
5. ดู pre-launch report และ crash ใน Android vitals หลังปล่อย

**Rollback / หยุดการแจกจ่าย**
- Play ไม่มีปุ่ม rollback อัตโนมัติ: ใช้ **Halt rollout** หรือลดเปอร์เซ็นต์ rollout
- ถ้าต้องถอยเวอร์ชันจริง ให้ build ซอร์สของรุ่นเดิม (ที่แก้บั๊กแล้ว) แล้วอัปโหลดเป็น AAB ใหม่ที่มี **versionCode สูงกว่า** รุ่นที่มีปัญหา — Play ไม่รับ AAB ที่ versionCode ต่ำกว่าหรือซ้ำกับที่เคยใช้

**ถ้าสูญเสีย upload key:** ใช้ขั้นตอน upload key reset ของ Google Play (ติดต่อผ่าน Play Console — VERIFY ขั้นตอนปัจจุบัน) ซึ่งต้องใช้เวลา จึงสำรอง keystore ตามข้อ 1.4 ตั้งแต่แรก

---

## 6. หลังรุ่นขึ้นใช้งานจริง: ตั้งค่าเวอร์ชันในฐานข้อมูล

หลังจากรุ่นใหม่เข้า production และผู้ใช้เริ่มอัปเดตแล้ว (ดูจาก Play Console) ค่อยตั้ง `latest_version` ใน SQL Editor:

```sql
update public.system_settings
   set latest_version = '2.0.0'
 where id = 1;

-- ตรวจผล
select latest_version, min_supported_version, android_store_url, update_message
from public.system_settings where id = 1;
```

- **อย่าตั้ง `min_supported_version` ที่นี่** ค่านี้ตั้งเฉพาะในขั้นตอน cutover (`SETUP-BACKEND.md` ขั้น 7) เท่านั้น เพราะจะบังคับผู้ใช้ทุกคนอัปเดตทันที
- `android_store_url` มีค่าเริ่มต้นเป็นลิงก์ Play Store ของแอปอยู่แล้ว ไม่ต้องแก้ เว้นแต่เปลี่ยน package
- การเทียบเวอร์ชันของแอปใช้ `versionName` (ไม่ใช่ `versionCode`)

---

## 7. ปัญหาที่พบบ่อย

| อาการ | สาเหตุ | วิธีแก้ |
|---|---|---|
| build ล้มด้วย `PLOOKPINTO_UPLOAD_* are not set` | ยังไม่ได้ใส่ค่าใน `~/.gradle/gradle.properties` | ทำข้อ 1.3 |
| `Keystore was tampered with, or password was incorrect` | รหัสผิด หรือพาธใน `PLOOKPINTO_UPLOAD_STORE_FILE` ไม่ถูก | ตรวจด้วย `keytool -list -keystore ...` และตรวจพาธให้ใช้ `/` |
| Play Console ปฏิเสธ "Version code X has already been used" | `versionCode` ไม่เพิ่มขึ้น | เพิ่ม `versionCode` ใน `build.gradle` แล้ว build ใหม่ |
| Play Console ปฏิเสธเพราะ certificate ไม่ตรง | เซ็นด้วย key อื่น | ตรวจ `jarsigner -verify -certs` ให้ตรงกับ upload key ที่ลงทะเบียน |
| แอปขึ้นข้อความอัปเดตทั้งที่เวอร์ชันล่าสุดแล้ว | `versionName` ไม่ตรงกับ `latest_version` (เช่น `2.0` vs `2.0.0`) | ตั้งให้เป็น `MAJOR.MINOR.PATCH` เท่ากันทุกที่ |
| `prebuild` แล้ว release ไม่เซ็นด้วย upload key | บล็อก signing ถูกเขียนทับ | ทำข้อ 2.1 ขั้นตอนกู้คืน |

---

## 8. Checklist ก่อนอัปโหลดทุกครั้ง

- [ ] `app.json` `version` = `build.gradle` `versionName`
- [ ] `versionCode` สูงกว่ารุ่นที่เคยอัปโหลดแล้ว
- [ ] `.\gradlew.bat clean bundleRelease` ผ่าน
- [ ] `jarsigner -verify -certs` เป็น upload key ของเรา
- [ ] ทดสอบ release บนเครื่องจริงแล้ว
- [ ] ไม่มี `expo-updates` / OTA ในโค้ด
- [ ] (V3) `google-services.json` อยู่ที่ตำแหน่งที่กำหนด และยังไม่ถูก commit โดยไม่ได้ตัดสินใจ (ข้อ 2.2)
- [ ] (V3) `POST_NOTIFICATIONS` อยู่ใน manifest ที่ merge แล้ว และทดสอบแจ้งเตือนบนเครื่องจริงแล้ว (ข้อ 2.2)
- [ ] release notes ภาษาไทย
- [ ] หลังรุ่นใช้งานจริง ตั้ง `latest_version` (ข้อ 6) — `min_supported_version` ตั้งเฉพาะ cutover
