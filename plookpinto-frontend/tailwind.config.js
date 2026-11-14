/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        brand: '#2E7D32',
        'brand-dark': '#1B5E20',
        'brand-soft': '#E8F5E9',
        'brand-line': '#C8E6C9',
        sale: '#D92D20',
        'sale-soft': '#FEECEB',
        'header-from': '#FCE4EC',
        'header-to': '#FFFFFF',
        page: '#F5F5F5',
        card: '#FFFFFF',
        line: '#EEEEEE',
        ink: '#1F1F1F',
        'ink-2': '#424242',
        'ink-3': '#666666',
        'ink-4': '#9E9E9E',
        warn: '#B45309',
        'warn-soft': '#FEF3C7',
        info: '#1D4ED8',
        'info-soft': '#DBEAFE',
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
        // Named kanit* (not sans/medium/bold) so they don't collide with Tailwind's font-weight classes,
        // which would add a fontWeight on top of the custom family and make Android substitute a system font.
        kanit: ['Kanit-Regular'],
        'kanit-medium': ['Kanit-Medium'],
        'kanit-bold': ['Kanit-Bold'],
      },
      fontSize: {
        caption: ['11px', { lineHeight: '16px' }],
        small: ['12px', { lineHeight: '18px' }],
        body: ['14px', { lineHeight: '21px' }],
        title: ['16px', { lineHeight: '24px' }],
        h2: ['20px', { lineHeight: '28px' }],
        h1: ['24px', { lineHeight: '32px' }],
      },
      borderRadius: {
        card: '8px',
        sheet: '12px',
      },
    },
  },
  plugins: [],
  corePlugins: {
    preflight: false, 
  }
}