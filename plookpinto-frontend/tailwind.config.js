/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}"
  ],
  theme: {
    extend: {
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