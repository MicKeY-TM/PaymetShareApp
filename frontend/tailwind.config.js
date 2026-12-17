/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef7ff',
          100: '#d8ecff',
          500: '#1677ff',
          600: '#0958d9',
          700: '#003eb3',
        },
        receivable: {
          50: '#ecfdf5',
          600: '#059669',
          700: '#047857',
        },
        owed: {
          50: '#fff1f2',
          600: '#e11d48',
          700: '#be123c',
        },
        pending: {
          50: '#fffbeb',
          600: '#d97706',
          700: '#b45309',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
