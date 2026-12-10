const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const scale = (name) => Object.fromEntries(steps.map((step) => [step, `var(--${name}-${step})`]));
const neutral = scale("neutral");

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          ...scale("brand"),
          DEFAULT: "var(--brand)",
          dark: "var(--brand-dark)",
          light: "var(--brand-light)",
          mid: "var(--brand-600)",
        },
        accent: {
          50: "var(--accent-50)",
          100: "var(--accent-100)",
          400: "var(--accent-400)",
          500: "var(--accent-500)",
          600: "var(--accent-600)",
          DEFAULT: "var(--accent)",
          light: "var(--accent-light)",
        },
        ink: { DEFAULT: "var(--ink)", 2: "var(--ink-2)" },
        canvas: "var(--canvas)",
        surface: { DEFAULT: "var(--surface)", 2: "var(--surface-2)", 3: "var(--surface-3)" },
        line: { DEFAULT: "var(--line)", 2: "var(--line-2)", control: "var(--line-control)" },
        // Existing utility names share the corporate neutral ramp.
        slate: neutral,
        gray: neutral,
        neutral,
        white: "var(--surface)",
        success: { DEFAULT: "var(--success)", light: "var(--success-light)" },
        danger: { DEFAULT: "var(--danger)", light: "var(--danger-light)" },
        warning: { DEFAULT: "var(--warning)", light: "var(--warning-light)" },
        info: { DEFAULT: "var(--info)", light: "var(--info-light)" },
      },
      fontFamily: {
        display: ["Inter", "Sarabun", "Segoe UI", "system-ui", "sans-serif"],
        sans: [
          "Inter",
          "Sarabun",
          "Segoe UI",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
        mono: ["JetBrains Mono", "Fira Code", "Cascadia Code", "monospace"],
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        panel: "var(--shadow-xs)",
        card: "var(--shadow-card)",
        "card-hover": "var(--shadow-card-hover)",
        sidebar: "var(--shadow-sidebar)",
        header: "var(--shadow-header)",
        modal: "var(--shadow-modal)",
        btn: "var(--shadow-btn)",
        inner: "inset 0 2px 4px rgba(0, 0, 0, 0.06)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
      },
      borderRadius: {
        DEFAULT: "var(--radius-md)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
        full: "var(--radius-sm)",
      },
      transitionDuration: {
        DEFAULT: "200ms",
      },
    },
  },
  plugins: [],
};
