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
          primary: '#2E7D32',
          secondary: '#388E3C',
          leaf: '#5B8C4D',
          dark: '#1B5E20',
          light: '#E8F5E9',
          soft: '#F1F8F2',
          mint: '#C8E6C9',
          border: '#D0E7D2',
        },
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
      },
      fontFamily: {
        'ibm': ['IBM-Regular'],
        'ibm-bold': ['IBM-Bold'],
      }
    },
  },
  plugins: [],
  corePlugins: {
    preflight: false, 
  }
}