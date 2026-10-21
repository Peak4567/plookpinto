# เอกสารระบบยืนยันตัวตนด้วยรหัส OTP (PlookPinto OTP System)

เอกสารฉบับนี้อธิบายโครงสร้างและกลไกการทำงานของระบบ OTP ภายในแอปพลิเคชัน **PlookPinto** ซึ่งประกอบด้วย 2 ระบบ:
1. **ระบบสุ่มรหัสจำลอง (Simulation / Mock Mode)** — *เปิดใช้งานอยู่ในปัจจุบัน สำหรับช่วงพัฒนาและทดสอบ*
2. **ระบบส่ง OTP เข้าอีเมลจริง (Production Mode ด้วย Supabase + Resend)** — *เตรียมพร้อมสำหรับการเปิดใช้งานจริงในอนาคต*

---

## 1. เปรียบเทียบภาพรวมของทั้งสองระบบ

| คุณสมบัติ | ระบบจำลอง (Simulation Mode) | ระบบจริง (Supabase + Resend) |
|---|---|---|
| **สถานะปัจจุบัน** | **เปิดใช้งานอยู่ (Active)** | **พร้อมใช้งาน (เขียนโค้ดและคอนฟิกแล้ว)** |
| **การรับรหัส** | แสดง Pop-up บนหน้าจอแอปทันที | ส่งเข้ากล่องข้อความ (Inbox / Spam) ของอีเมล |
| **การพึ่งพาบริการภายนอก** | ไม่ต้องต่ออินเทอร์เน็ต / ไม่พึ่งพา SMTP | ต้องต่อกับ Supabase GoTrue และ Resend SMTP |
| **ความเร็วในการทดสอบ** | รวดเร็ว ไม่ต้องสลับหน้าจอไปเช็กเมล | 1–3 วินาทีตามความเร็วของเครือข่าย |
| **ข้อจำกัดเรื่อง Rate Limit** | ไม่มี สามารถกดยิงทดสอบได้ไม่จำกัด | มี Cooldown 60 วินาทีต่อครั้งตามมาตรฐาน Supabase |
| **รหัสสำหรับ Dev** | รองรับรหัสสุ่ม และรหัสกลาง `123456` | รหัส 6 หลักที่สร้างจาก Supabase GoTrue เท่านั้น |

---

## 2. ระบบสุ่มรหัสจำลอง (Simulation Mode - ปัจจุบัน)

### วัตถุประสงค์
เพื่อความสะดวกรวดเร็วของทีมนักพัฒนาและผู้ทดสอบ UI/UX โดยไม่ต้องรออีเมล ไม่ต้องกังวลเรื่องโควต้าของ Resend และไม่ติด Rate limit ระหว่างพัฒนา

### กลไกการทำงานในโค้ด ([change-email.tsx](src/app/(tabs)/account/change-email.tsx))

1. **การขอรหัส (`sendCode`):**
   - ผู้ใช้กรอกอีเมล ➔ ตรวจสอบรูปแบบอีเมล (`isValidEmail`)
   - ระบบสุ่มตัวเลข 6 หลักในเครื่อง:
     ```typescript
     const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
     ```
   - เก็บค่าลงใน State `challenge.fallbackOtp`
   - แสดงหน้าต่างแจ้งเตือนบนหน้าจอ:
     ```typescript
     Alert.alert(
       'รหัส OTP สำหรับทดสอบ',
       `รหัส OTP ยืนยันอีเมล (${email})\nของคุณคือ: ${generatedOtp}`,
       [{ text: 'ตกลง' }]
     );
     ```
   - เลื่อนหน้าจอไปขั้นตอนที่ 2 (กรอกรหัส OTP)

2. **การยืนยันรหัส (`verify`):**
   - ตรวจสอบว่ารหัสที่กรอกตรงกับ `fallbackOtp` หรือรหัส Master สำหรับนักพัฒนา (`123456`) หรือไม่
   - หากตรงกัน จะทำการอัปเดตข้อมูลอีเมลลงในตาราง `public.users` ของ Supabase ทันที:
     ```typescript
     await supabase.from('users').update({ email: challenge.email }).eq('id', profile.id);
     ```
   - เรียก `refreshProfile()` เพื่ออัปเดตสถานะของแอป

---

## 3. ระบบส่งจริงเข้า Inbox (Supabase + Resend Mode)

### สถาปัตยกรรม (Architecture)
```
[Mobile App] 
     ↓ เรียก supabase.auth.signInWithOtp()
[Supabase Auth (GoTrue)] 
     ↓ ส่งคำขอผ่าน Custom SMTP (Port 587 / TLS)
[Resend Server (smtp.resend.com)] 
     ↓ ยิงอีเมลพร้อมรหัส OTP 6 หลัก
[Inbox ผู้ใช้งาน (Gmail / Outlook / etc.)]
```

### การตั้งค่าที่เตรียมไว้บน Supabase Dashboard
1. **Custom SMTP Settings:**
   - **Host:** `smtp.resend.com`
   - **Port:** `587` (หรือ `465`)
   - **Username:** `resend`
   - **Password:** Resend API Key (`re_...`)
   - **Sender email address:** `onboarding@resend.dev` (หรือโดเมนจริง เช่น `noreply@plookpinto.com`)
2. **Email Templates (สำคัญ):**
   - ในแท็บ **Magic Link** และ **Change Email Address** ต้องระบุแท็ก `{{ .Token }}` เพื่อให้แสดงตัวเลข 6 หลักแทนที่จะเป็นลิงก์คลิก
3. **URL & Auth Settings:**
   - **OTP Expiry:** 600 วินาที (10 นาที)
   - **OTP Length:** 6 หลัก

### จุดสำคัญทางเทคนิคที่แก้ไขไว้แล้ว
- **Trigger `on_auth_user_created` ในฐานข้อมูล:** ฐานข้อมูลมี Trigger บังคับว่าผู้ใช้ใหม่ต้องมี `username` เสมอ ในโค้ดจึงมีการส่ง metadata `username` จำลองแนบไปด้วยเสมอ เพื่อป้องกันปัญหา `Database error saving new user`
- **Rate Limit Handling:** ดักจับ Error Code 429 และแสดงข้อความแจ้งเตือนให้ผู้ใช้รอ 60 วินาทีอย่างถูกต้อง

---

## 4. วิธีการสลับกลับไปใช้ระบบส่งเมลจริง (Switch to Production)

เมื่อพร้อมปล่อยแอปเวอร์ชันจริงและต้องการให้ระบบส่งรหัสเข้า Inbox ผู้ใช้งาน ให้ดำเนินการดังนี้:

### ขั้นตอนที่ 1: ตรวจสอบ Resend
- หากใช้ **โดเมนจริง** (เช่น `@plookpinto.com`): ตรวจสอบว่าได้ Verify โดเมนในหน้า [Resend Domains](https://resend.com/domains) แล้ว และตั้งค่า Sender Email ใน Supabase ให้ตรงกัน
- หากใช้ **Sandbox (`onboarding@resend.dev`)**: จะส่งเข้าได้เฉพาะอีเมลที่เป็นเจ้าของบัญชี Resend เท่านั้น

### ขั้นตอนที่ 2: ปรับโค้ดใน `change-email.tsx`
เปิดไฟล์ `src/app/(tabs)/account/change-email.tsx`:

1. **ในฟังก์ชัน `sendCode`:**
   สลับมาใช้โค้ดเรียก Supabase (เอา Comment ออก):
   ```typescript
   // ส่ง OTP ตรงไปยังอีเมลที่ระบุผ่าน Supabase + Resend
   const tempUsername = 'user_' + Math.floor(100000 + Math.random() * 900000);
   const { error: otpErr } = await supabase.auth.signInWithOtp({
     email,
     options: {
       shouldCreateUser: true,
       data: { username: tempUsername },
     },
   });

   if (otpErr) {
     if (otpErr.message?.includes('rate_limit') || (otpErr as any).status === 429) {
       throw new Error('กรุณารอ 60 วินาทีก่อนกดขอรหัส OTP ใหม่อีกครั้ง');
     }
     throw new Error(otpErr.message || 'ไม่สามารถส่งรหัส OTP ได้');
   }

   setChallenge({ maskedEmail: email, email });
   setOtp('');
   Alert.alert('ส่งรหัส OTP สำเร็จ', `ระบบได้ส่งรหัส OTP 6 หลักไปยัง ${email} เรียบร้อยแล้ว`);
   ```

2. **ในฟังก์ชัน `verify`:**
   ให้ตรวจสอบรหัสผ่าน `supabase.auth.verifyOtp`:
   ```typescript
   const { error: verifyErr } = await supabase.auth.verifyOtp({
     email: challenge.email,
     token,
     type: 'email',
   });

   if (verifyErr) {
     throw new Error('รหัส OTP ไม่ถูกต้องหรือหมดอายุแล้ว');
   }
   ```
