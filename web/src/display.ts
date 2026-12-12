import { useEffect, useState } from 'react';
// Display preferences kept in this browser: text size and colour theme.
export type ThemePref = 'dark' | 'light' | 'system';
export interface DisplayPrefs {
  size: number; // percent: 90, 100, 115, 130
  theme: ThemePref;
  reader: boolean; // screen reader mode: terminal output is read out, maps open as text lists
}
export const SIZES = [
  { pct: 90, label: 'Small' },
  { pct: 100, label: 'Normal' },
  { pct: 115, label: 'Large' },
  { pct: 130, label: 'Larger' },
];
const KEY = 'labpane.display';

export function loadDisplay(): DisplayPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      size: SIZES.some((s) => s.pct === p.size) ? p.size : 100,
      reader: p.reader === true,
      theme: ['dark', 'light', 'system'].includes(p.theme) ? p.theme : 'dark',
    };
  } catch {
    return { size: 100, theme: 'dark', reader: false };
  }
}

export const effectiveTheme = (p: DisplayPrefs): 'dark' | 'light' =>
  p.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : p.theme;

export function applyDisplay(p: DisplayPrefs) {
  const root = document.documentElement;
  const theme = effectiveTheme(p);
  const changed = root.dataset.theme !== theme;
  root.dataset.theme = theme;
  // CSS zoom scales every px size at once (the stylesheet is written in px).
  root.style.setProperty('zoom', p.size === 100 ? '' : String(p.size / 100));
  if (changed) window.dispatchEvent(new Event('labpane:theme'));
  window.dispatchEvent(new Event('labpane:display'));
}

export function saveDisplay(p: DisplayPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
  applyDisplay(p);
  window.dispatchEvent(new Event('resize')); // terminals and maps re-measure
}

applyDisplay(loadDisplay());
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyDisplay(loadDisplay()));

/** The theme in force now ('dark' or 'light'), re-rendering when it changes. */
export function useTheme(): 'dark' | 'light' {
  const [t, setT] = useState<'dark' | 'light'>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));
  useEffect(() => {
    const on = () => setT(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    window.addEventListener('labpane:theme', on);
    return () => window.removeEventListener('labpane:theme', on);
  }, []);
  return t;
}
