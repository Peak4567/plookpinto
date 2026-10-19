/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        plook: {
          primary: '#2E7D32',      // เขียวเกษตรอินทรีย์หลัก
          secondary: '#388E3C',    // เขียวใบไม้สด
          leaf: '#5B8C4D',         // เขียวธรรมชาติต้นกล้า
          dark: '#1B5E20',         // เขียวเข้มพืชผล
          light: '#E8F5E9',        // เขียวอ่อนพื้นหลัง
          soft: '#F1F8F2',         // เขียวพาสเทลสบายตา
          mint: '#C8E6C9',         // เขียวมินต์นวล
          border: '#D0E7D2',       // ขอบสีเขียวอ่อน
        },
        // ปรับพาเลทสีทั้งหมดให้เป็นโทนเขียวเกษตรธรรมชาติ 100%
        greenTheme: {
          50: '#F1F8F2',
          100: '#E8F5E9',
          200: '#C8E6C9',
          300: '#A5D6A7',
          400: '#81C784',
          500: '#4CAF50',
          600: '#388E3C',
          700: '#2E7D32',
          800: '#1B5E20',
          900: '#0F3813',
        },
        // Alias สำหรับโค้ดเดิม ให้เปลี่ยนเป็นเขียวทั้งหมด
        shopee: {
          orange: '#2E7D32',
          orangeLight: '#E8F5E9',
          green: '#2E7D32',
          greenLight: '#E8F5E9',
          bg: '#F4F9F4',
          border: '#D0E7D2',
          text: '#1B381E',
          subtext: '#4A6B4E',
          muted: '#7A9A7E',
        }
      },
      fontFamily: {
        'kanit-light': ['Kanit-Light'],
        'kanit': ['Kanit-Regular'],
        'kanit-medium': ['Kanit-Medium'],
        // บาง คลีน สบายตา ไม่มีตัวหนาเทอะทะ
        'ibm': ['Kanit-Regular'],
        'ibm-bold': ['Kanit-Regular'],
      }
    },
  },
  plugins: [],
  corePlugins: {
    preflight: false, 
  }
}