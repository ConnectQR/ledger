import { getSettings } from './store.js';

export const FONTS = {
  clasica: "ui-serif, 'New York', Georgia, serif",
  moderna: "-apple-system, 'SF Pro', system-ui, sans-serif",
  redondeada: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif",
  maquina: "ui-monospace, 'SF Mono', Menlo, monospace",
};
const SIZES = { s: 0.94, m: 1, l: 1.08 };
/* Temas con decoración propia (js/decor.js + css/<tema>.css). */
export const DECORATED_THEMES = Object.freeze(['navidad']);

export function applyTheme(theme) {
  const settings = getSettings();
  const selected = theme === 'dark' ? 'tinta' : theme === 'light' ? 'papel' : theme;
  const resolved = selected === 'system'
    ? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'papel' : 'tinta')
    : selected || 'tinta';
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.setProperty('--font-text', FONTS[settings.font] || FONTS.clasica);
  root.style.setProperty('--font-num', FONTS[settings.font] || FONTS.clasica);
  root.style.setProperty('--text-scale', SIZES[settings.textSize] || 1);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--paper').trim());
  return resolved;
}
