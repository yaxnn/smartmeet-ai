import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        canvas: {
          DEFAULT: 'var(--bg-canvas)',
          muted: 'var(--bg-canvas-muted)',
          subtle: 'var(--bg-subtle)',
        },
        surface: {
          DEFAULT: 'var(--surface-card)',
          elevated: 'var(--surface-elevated)',
          warm: 'var(--surface-warm)',
        },
        ink: {
          DEFAULT: 'var(--ink-primary)',
          secondary: 'var(--ink-secondary)',
          muted: 'var(--ink-muted)',
        },
        coral: {
          50: '#FFF4F0',
          100: '#FFE5DC',
          200: '#FFC7B5',
          300: '#FFA084',
          400: '#FF7852',
          500: '#FF5A36',
          600: '#EB4A27',
          700: '#C73819',
        },
        border: {
          DEFAULT: 'var(--border-subtle)',
          strong: 'var(--border-strong)',
        },
      },
      borderRadius: {
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        '2xl': 'var(--radius-2xl)',
        '3xl': 'var(--radius-3xl)',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(24, 29, 37, 0.04), 0 8px 24px -8px rgba(24, 29, 37, 0.06)',
        card: '0 1px 2px rgba(24, 29, 37, 0.03), 0 12px 32px -12px rgba(28, 41, 61, 0.08)',
        coral: '0 10px 30px -10px rgba(255, 90, 54, 0.42)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
