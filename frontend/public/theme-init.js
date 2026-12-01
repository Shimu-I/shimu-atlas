// Applies the saved theme before first paint. A separate file (not inline) so the strict
// Content-Security-Policy can forbid inline scripts.
try {
  var t = localStorage.getItem("atlas-theme");
  if (!t) t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
} catch (e) {}
