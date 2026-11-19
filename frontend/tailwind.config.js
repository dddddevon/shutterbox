/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["'Space Grotesk'", "system-ui", "sans-serif"],
      },
      colors: {
        ink: "#16181d",
        brand: { 50: "#eef1ff", 500: "#4f5dff", 600: "#3d49e6", 700: "#323bc0" },
      },
    },
  },
  plugins: [],
};
