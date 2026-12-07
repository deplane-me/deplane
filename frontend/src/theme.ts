// The Board's theme, per browser: System, Light or Dark, Dark until changed
// (frontend/DESIGN.md). It's `data-theme` on <html>, which styles/tokens.css
// reads: light values for `light`, and for `system` on a device in light mode.

const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

const KEY = 'deplane.theme';

const isTheme = (value: unknown): value is Theme =>
  typeof value === 'string' && (THEMES as readonly string[]).includes(value);

/** The browser's choice, or Dark. */
export function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return isTheme(value) ? value : 'dark';
  } catch {
    return 'dark';
  }
}

/** Shows the page in `theme`, and keeps it for this browser when `save`. */
export function applyTheme(theme: Theme, { save = false } = {}): void {
  document.documentElement.dataset.theme = theme;
  if (save) {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Private browsing, or storage off: the choice lasts this page.
    }
  }
}
