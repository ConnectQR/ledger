import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as store from '../js/store.js';
const css = readFileSync(new URL('../css/themes.css', import.meta.url), 'utf8');
function luminance(hex) {
  const rgb = hex.match(/[\da-f]{2}/gi).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
}
function ratio(a, b) { const [x, y] = [luminance(a), luminance(b)].sort((a, b) => b - a); return (x + .05) / (y + .05); }
test('paletas cumplen contrastes', () => {
  for (const name of store.THEMES.filter(x => x !== 'system')) {
    const block = css.match(new RegExp(`\\[data-theme="${name}"\\][^{]*\\{([^}]+)\\}`))[1];
    const color = key => block.match(new RegExp(`--${key}:\\s*(#[\\da-fA-F]{6})`))[1];
    for (const [a, b, min] of [['ink', 'paper', 7], ['ink-soft', 'paper', 4.5], ['stamp', 'paper', 4.5], ['on-stamp', 'stamp-fill', 4.5]]) assert.ok(ratio(color(a), color(b)) >= min, `${name}: ${a}/${b} ${ratio(color(a), color(b))}`);
  }
});
test('migra los temas anteriores', () => {
  const state = store.load();
  for (const [old, expected] of [['dark', 'tinta'], ['light', 'papel']]) {
    state.settings.theme = old;
    assert.equal(store.importJSON(state).settings.theme, expected);
  }
});
test('tema navidad registrado y con contraste (incluido el dorado)', () => {
  assert.ok(store.THEMES.includes('navidad'));
  const block = css.match(/\[data-theme="navidad"\][^{]*\{([^}]+)\}/)[1];
  const color = key => block.match(new RegExp(`--${key}:\\s*(#[\\da-fA-F]{6})`))[1];
  for (const [a, b, min] of [['ink', 'paper', 7], ['ink-soft', 'paper', 4.5], ['stamp', 'paper', 4.5], ['on-stamp', 'stamp-fill', 4.5], ['gold', 'paper', 4.5], ['ink', 'paper-2', 7]]) assert.ok(ratio(color(a), color(b)) >= min, `navidad: ${a}/${b} ${ratio(color(a), color(b))}`);
  const state = store.load();
  state.settings.theme = 'navidad';
  assert.equal(store.importJSON(state).settings.theme, 'navidad');
});
