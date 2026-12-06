/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          900: "#0D1857",
          800: "#16245C",
          700: "#1E3178",
        },
        canvas: "#F1F1F1",
        line: "#D5D5D5",
        ink: "#121212",
        muted: "#4D4D4D",
        blue: {
          DEFAULT: "#0D1857",
          hover: "#060922",
        },
        danger: {
          DEFAULT: "#C40000",
          hover: "#9E0000",
          soft: "#F8E8E8",
        },
        ok: {
          DEFAULT: "#217234",
          soft: "#E5F2EB",
        },
        warn: {
          DEFAULT: "#9B6A01",
          soft: "#F8F1E3",
        },
        selected: "#E6E8F2",
        gold: {
          DEFAULT: "#E6B325",
          hover: "#C99612",
        },
      },
      fontFamily: {
        sans: ["Jost", "Segoe UI", "sans-serif"],
      },
    },
  },
  plugins: [],
};
