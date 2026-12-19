// Applies the saved theme before the first paint, so dark mode is there
// from the first frame on every page instead of flashing light until
// React mounts. A blocking classic script in <head>; kept as a file
// because the CSP forbids inline scripts. Keep the key in step with
// src/hooks/useTheme.ts.
try {
  if (localStorage.getItem("scoutbangers:theme") === "dark") {
    document.documentElement.classList.add("dark")
  }
} catch {
  // Storage unavailable (private mode): stay light.
}
