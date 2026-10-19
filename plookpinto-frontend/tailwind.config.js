/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        shopee: {
          orange: '#EE4D2D',
          orangeLight: '#FFF5F1',
          green: '#26AA99',
          greenLight: '#E8F5E9',
          bg: '#F5F5F5',
          border: '#E8E8E8',
          text: '#222222',
          subtext: '#757575',
          muted: '#9E9E9E',
        },
        plook: {
          green: '#2E7D32',
          lightGreen: '#E8F5E9',
          darkGreen: '#1B5E20',
          orange: '#EE4D2D',
          gold: '#FFB300',
        }
      },
      fontFamily: {
        'kanit-light': ['Kanit-Light'],
        'kanit': ['Kanit-Regular'],
        'kanit-medium': ['Kanit-Medium'],
        // Backward compatibility without heavy boldness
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