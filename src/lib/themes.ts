export const THEMES = { system: "System", light: "Light", sepia: "Sepia", sky: "Sky", dark: "Dark", midnight: "Midnight", graphite: "Graphite" } as const;
export type Theme = keyof typeof THEMES;
/** Remembers this browser's last theme, so pages before login match too. */
export const THEME_KEY = "theme";

/**
 * Runs in <head> before the first paint. "System" becomes light or dark here and follows the OS.
 * Colours for each name are in globals.css.
 */
export const THEME_SCRIPT = `(function(){var q=matchMedia("(prefers-color-scheme: dark)");
window.applyTheme=function(){var t;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}
document.documentElement.dataset.theme=t&&t!=="system"?t:q.matches?"dark":"light"};
applyTheme();q.addEventListener("change",applyTheme);addEventListener("storage",applyTheme)})()`;

export function saveTheme(theme: Theme) {
  localStorage.setItem(THEME_KEY, theme);
  (window as unknown as { applyTheme?: () => void }).applyTheme?.();
}
