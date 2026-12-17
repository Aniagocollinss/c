/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        canvas: {
          DEFAULT: '#0b0b0d',
          light: '#ffffff',
        },
        panel: {
          DEFAULT: '#141417',
          light: '#f5f5f7',
        },
        border: {
          DEFAULT: '#232327',
          light: '#e4e4e8',
        },
        muted: {
          DEFAULT: '#8b8b92',
          light: '#6b6b74',
        },
        accent: '#5b6ef5',
      },
    },
  },
  plugins: [],
};
