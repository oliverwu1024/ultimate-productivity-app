// Pre-paint theme: reads the same localStorage key as the app, falls back to
// the system preference.
(function () {
  try {
    var stored = localStorage.getItem("ultiq_theme");
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (stored === "dark" || (stored !== "light" && prefersDark)) {
      document.documentElement.classList.add("dark");
    }
  } catch (e) {}
})();
