export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          black: "#00072D",
          dark: "#051650",
          deep: "#0A2472",
          cobalt: "#123499",
          ice: "#DDE2F6",
        },
      },
      fontFamily: {
        display: ["Montserrat", "sans-serif"],
        sans: ["Inter", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
