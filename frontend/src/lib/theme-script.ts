// Shared by the server layout and the client theme provider (lib/theme.tsx). Not a
// "use client" module, so the layout gets the script text itself.

export const STORAGE_KEY = "theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Runs inline before the page paints: apply the saved theme to <html>. Mirrors apply() in theme.tsx. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("${DARK_QUERY}").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"}catch(e){}})()`;
