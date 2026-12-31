// Job Portal · built by JAI SHARMA
// Runs first, in <head>: pick light or dark before anything paints (the saved choice, else the system's).
(function () {
  var t = null;
  try { t = localStorage.getItem("theme"); } catch (e) { /* private mode */ }
  if (t !== "light" && t !== "dark") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
})();
