import type { Config } from "tailwindcss";

// Spec §10 palette. Bullish / bearish are the only two colours that carry trading meaning.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#05080D",
        surface: "#101820",
        line: "#1C2733",
        primary: "#2BF08A",
        secondary: "#A8B4C0",
        bull: "#22C55E",
        bear: "#F43F5E",
        warn: "#F5B942",
      },
      fontFamily: { sans: ["Inter", "Kantumruy Pro", "system-ui", "sans-serif"] },
      borderRadius: { xl: "14px" },
    },
  },
  plugins: [],
};
export default config;
