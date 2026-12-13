import { useState } from 'react';
import { mdInline } from '../md';

/** How many to pick in a "choose two" item, from its prompt. */
export function pickCount(prompt: string) {
  const m = prompt.match(/choose (two|three|four|2|3|4)/i);
  const n = m ? { two: 2, three: 3, four: 4 }[m[1].toLowerCase() as 'two'] ?? Number(m[1]) : 2;
  return n;
}
export const parseIdx = (v: string | number | undefined) =>
  v === undefined || v === ''
    ? []
    : String(v)
        .split(',')
        .map((x) => Number(x.trim()));

/** "Choose two": toggle options, exactly n. Calls onChange with "0,2". */
export function MultiInput(props: {
  options: string[];
  n: number;
  value: number[];
  onChange: (v: number[]) => void;
  disabled?: boolean;
  right?: Set<string>; // after answering: the right options
}) {
  const { options, n, value, onChange, disabled, right } = props;
  const toggle = (i: number) => {
    if (disabled) return;
    if (value.includes(i)) onChange(value.filter((x) => x !== i));
    else if (value.length < n) onChange([...value, i].sort((a, b) => a - b));
    else onChange([...value.slice(1), i].sort((a, b) => a - b)); // replace the oldest pick
  };
  return (
    <div className="pc-options multi" role="group" aria-label={`Choose ${n}`}>
      {options.map((o, i) => {
        const on = value.includes(i);
        const isRight = right?.has(o);
        return (
          <button
            key={i}
            role="checkbox"
            aria-checked={on}
            className={`pc-option ${on ? 'picked' : ''} ${right ? (isRight ? 'right' : on ? 'wrong' : '') : ''}`}
            disabled={disabled}
            onClick={() => toggle(i)}
          >
            <span className="opt-key">{on ? '☑' : '☐'}</span>
            <span>{mdInline(o)}</span>
          </button>
        );
      })}
      <div className="muted small">
        {value.length}/{n} chosen
      </div>
    </div>
  );
}

/**
 * Matching: drag a chip from the right column onto a row, or pick it from the row's list (keyboard).
 * value[k] = option index for left k, -1 when empty.
 */
export function MatchInput(props: {
  lefts: string[];
  options: string[];
  value: number[];
  onChange: (v: number[]) => void;
  disabled?: boolean;
  expected?: string[]; // after answering: the right option text per left
}) {
  const { lefts, options, value, onChange, disabled, expected } = props;
  const [drag, setDrag] = useState<number | null>(null);
  const set = (k: number, opt: number) => {
    if (disabled) return;
    const next = value.map((v) => (v === opt ? -1 : v)); // each option once
    next[k] = opt;
    onChange(next);
  };
  const used = new Set(value.filter((v) => v >= 0));
  return (
    <div className="match">
      <div className="match-rows">
        {lefts.map((l, k) => {
          const v = value[k] ?? -1;
          const ok = expected ? options[v] === expected[k] : undefined;
          return (
            <div
              key={k}
              className={`match-row ${drag !== null ? 'droppable' : ''} ${ok === true ? 'right' : ok === false ? 'wrong' : ''}`}
              onDragOver={(e) => drag !== null && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag !== null) set(k, drag);
                setDrag(null);
              }}
            >
              <span className="match-left">{mdInline(l)}</span>
              <select aria-label={`Match for ${l}`} value={v} disabled={disabled} onChange={(e) => set(k, Number(e.target.value))}>
                <option value={-1}>Drop or choose…</option>
                {options.map((o, i) => (
                  <option key={i} value={i}>
                    {o}
                  </option>
                ))}
              </select>
              {ok === false && <span className="match-fix">→ {expected![k]}</span>}
            </div>
          );
        })}
      </div>
      {!disabled && (
        <div className="match-chips" aria-hidden>
          {options.map((o, i) => (
            <span key={i} className={`match-chip ${used.has(i) ? 'used' : ''}`} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}>
              {o}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Ordering: move steps up and down (buttons, or drag). value = option indexes in the learner's order.
 * After answering, each row shows whether it sits in the right place.
 */
export function OrderInput(props: {
  options: string[];
  value: number[];
  onChange: (v: number[]) => void;
  disabled?: boolean;
  expected?: string[]; // after answering: the right order, as text
}) {
  const { options, value, onChange, disabled, expected } = props;
  const [drag, setDrag] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (disabled || to < 0 || to >= value.length || from === to) return;
    const next = [...value];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    onChange(next);
  };
  return (
    <ol className="order" aria-label="Put the steps in order">
      {value.map((o, k) => {
        const ok = expected ? options[o] === expected[k] : undefined;
        return (
          <li
            key={o}
            className={`order-row ${ok === true ? 'right' : ok === false ? 'wrong' : ''}`}
            draggable={!disabled}
            onDragStart={() => setDrag(k)}
            onDragOver={(e) => drag !== null && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (drag !== null) move(drag, k);
              setDrag(null);
            }}
            onDragEnd={() => setDrag(null)}
          >
            <span className="order-n">{k + 1}</span>
            <span className="order-text">{mdInline(options[o])}</span>
            {!disabled && (
              <span className="order-btns">
                <button className="btn small ghost" aria-label={`Move step ${k + 1} up`} disabled={k === 0} onClick={() => move(k, k - 1)}>
                  ↑
                </button>
                <button className="btn small ghost" aria-label={`Move step ${k + 1} down`} disabled={k === value.length - 1} onClick={() => move(k, k + 1)}>
                  ↓
                </button>
              </span>
            )}
            {ok === false && <span className="match-fix">→ {expected!.indexOf(options[o]) + 1}</span>}
          </li>
        );
      })}
    </ol>
  );
}
