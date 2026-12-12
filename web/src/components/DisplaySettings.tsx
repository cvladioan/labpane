import { useCallback, useRef, useState } from 'react';
import { useDismiss } from '../useDismiss';
import { loadDisplay, saveDisplay, SIZES, type DisplayPrefs, type ThemePref } from '../display';

const THEMES: { id: ThemePref; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'Match system' },
];

/** Header button for text size and colour theme. Kept per browser. */
export function DisplaySettingsButton() {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<DisplayPrefs>(loadDisplay);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(
    open,
    useCallback(() => setOpen(false), []),
    box,
  );
  const change = (next: Partial<DisplayPrefs>) => {
    const v = { ...p, ...next };
    setP(v);
    saveDisplay(v);
  };
  return (
    <div className="display-settings" ref={box}>
      <button className="btn small ghost" onClick={() => setOpen(!open)} title="Text size and theme" aria-label="Text size and theme" aria-expanded={open}>
        Aa
      </button>
      {open && (
        <div className="tutor-settings-menu display-menu" role="dialog" aria-label="Display">
          <div className="ts-head">Text size</div>
          <div className="ts-efforts" role="radiogroup" aria-label="Text size">
            {SIZES.map((s) => (
              <button
                key={s.pct}
                role="radio"
                aria-checked={p.size === s.pct}
                className={`ts-chip ${p.size === s.pct ? 'on' : ''}`}
                onClick={() => change({ size: s.pct })}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="ts-head">Theme</div>
          <div className="ts-efforts" role="radiogroup" aria-label="Theme">
            {THEMES.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={p.theme === t.id}
                className={`ts-chip ${p.theme === t.id ? 'on' : ''}`}
                onClick={() => change({ theme: t.id })}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="ts-head">Accessibility</div>
          <label className={`ts-opt ${p.reader ? 'on' : ''}`}>
            <input type="checkbox" checked={p.reader} onChange={(e) => change({ reader: e.target.checked })} />
            <span className="ts-label">Screen reader mode</span>
            <span className="ts-note">Lab consoles are read out line by line, and maps open as a text list of devices and links</span>
          </label>
          <div className="ts-foot">Saved in this browser. Ctrl + and Ctrl − still zoom too.</div>
        </div>
      )}
    </div>
  );
}
