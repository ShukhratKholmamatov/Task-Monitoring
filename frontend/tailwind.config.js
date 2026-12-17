/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', "Inter", "system-ui", "Segoe UI", "Roboto", "sans-serif"] },
      colors: {
        brand: v("brand"),
        accent: v("accent"),
        bg: v("bg"),
        surface: v("surface"),
        subtle: v("subtle"),
        fg: v("fg"),
        muted: v("muted"),
        line: v("line"),
        success: v("success"),
        warning: v("warning"),
        danger: v("danger"),
      },
      fontSize: { "2xs": ["0.6875rem", "1rem"] },
      borderRadius: { DEFAULT: "6px", md: "6px", lg: "8px" },
      boxShadow: { pop: "0 4px 16px rgb(15 23 42 / 0.10), 0 1px 3px rgb(15 23 42 / 0.08)" },
    },
  },
  plugins: [],
};
