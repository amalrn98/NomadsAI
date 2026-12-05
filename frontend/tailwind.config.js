/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // NomadsAI tokens. Signal is a fill colour and always carries ink text.
        ink: { DEFAULT: "#14213D", soft: "#24345A" },
        chart: "#EEF3F6",
        paper: "#FFFFFF",
        signal: { DEFAULT: "#FFC533", deep: "#E5A800", wash: "#FFF4D1" },
        line: { DEFAULT: "#C9D3DC", soft: "#DDE5EB" },
        muted: "#51606F",
        danger: { DEFAULT: "#B42318", wash: "#FDECEA" },
        ok: { DEFAULT: "#1E6B47", wash: "#E5F4EC" },
      },
      fontFamily: {
        display: ['"Bricolage Grotesque Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ['"Public Sans Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: {
        // Display sizes scale with the viewport and stay readable on small phones.
        "display-xl": ["clamp(2.6rem, 7vw, 4.75rem)", { lineHeight: "1", letterSpacing: "-0.035em" }],
        "display-lg": ["clamp(2rem, 4.5vw, 3.25rem)", { lineHeight: "1.05", letterSpacing: "-0.03em" }],
        "display-md": ["clamp(1.5rem, 3vw, 2rem)", { lineHeight: "1.15", letterSpacing: "-0.02em" }],
      },
      borderRadius: {
        field: "10px",
        panel: "16px",
      },
      maxWidth: {
        prose: "68ch",
      },
      keyframes: {
        "route-progress": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(250%)" },
        },
        caret: { "0%, 100%": { opacity: "1" }, "50%": { opacity: "0" } },
      },
      animation: {
        "route-progress": "route-progress 1.6s ease-in-out infinite",
        caret: "caret 1s step-end infinite",
      },
    },
  },
  plugins: [],
};
