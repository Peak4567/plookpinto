@echo off
chcp 65001 >nul
echo ======================================================
echo    PlookPinto (ปลูกปิ่นโต) - ตัวติดตั้ง Android อัตโนมัติ
echo ======================================================
echo.
echo กำลังตรวจสอบการเชื่อมต่อมือถือ Android ผ่านสาย USB...
adb devices
echo.
if not exist "%~dp0plookpinto.apk" (
    echo [ERROR] ไม่พบไฟล์ plookpinto.apk ในโฟลเดอร์นี้
    pause
    exit /b 1
)

echo กำลังติดตั้ง plookpinto.apk ไปยังเครื่องมือถือ...
adb install -r "%~dp0plookpinto.apk"

if %errorlevel% equ 0 (
    echo.
    echo ======================================================
    echo  [สำเร็จ] ติดตั้งแอป PlookPinto บนมือถือเรียบร้อยแล้ว!
    echo ======================================================
) else (
    echo.
    echo [คำแนะนำ] หากต่อสาย USB อย่าลืมเปิด "USB Debugging" ในตัวเลือกนักพัฒนา
    echo หรือสามารถส่งไฟล์ plookpinto.apk ไปยังมือถือและกดติดตั้งได้โดยตรง
)
echo.
pause
