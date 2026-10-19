@echo off
chcp 65001 >nul
echo ============================================================
echo   PlookPinto (ปลูกปิ่นโต) - สคริปต์สั่ง Build iOS (.ipa)
echo ============================================================
echo.
echo [ขั้นตอนที่ 1] ติดตั้ง EAS CLI (ถ้ายังไม่มี)
call npx -y eas-cli --version
echo.
echo [ขั้นตอนที่ 2] ล็อกอินเข้าสู่บัญชี Expo (ฟรี)
call npx eas-cli login
echo.
echo [ขั้นตอนที่ 3] เริ่มกระบวนการ Build สำหรับ iOS บน Expo Cloud...
echo (ระบบจะทำการคอมไพล์บนเครื่อง macOS ของ Expo ให้โดยอัตโนมัติ)
call npx eas-cli build --platform ios --profile preview
echo.
pause
