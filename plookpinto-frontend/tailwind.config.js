/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}"
  ],
  theme: {
    extend: {},
  },
  plugins: [],
  corePlugins: {
    // ปิดตัวแปลงที่ทำให้เกิด Async บั๊กใน React Native บางตัว
    preflight: false, 
  }
}