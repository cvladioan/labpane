import { useCallback, useEffect, useRef, useState } from 'react';
import { useDismiss } from '../useDismiss';
import { api, type TutorSettingsInfo } from '../api';

const EFFORT_NOTE: Record<string, string> = {
  '': 'Claude Code default',
  low: 'Quick answers, least thinking',
  medium: 'Balanced',
  high: 'Thinks more before answering',
  xhigh: 'Thinks a lot: slower replies',
  max: 'Deepest thinking: slowest, uses the most of your plan',
};

/** Header chip that shows and changes the tutor's model and effort. Applies from the next message. */
export function TutorSettingsButton() {
  const [info, setInfo] = useState<TutorSettingsInfo>();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, useCallback(() => setOpen(false), []), box);
  useEffect(() => {
    api.tutorSettings().then(setInfo).catch(() => {});
  }, []);
  if (!info) return null;
  const label = info.models.find((m) => m.id === info.model)?.label ?? info.model;
  const save = async (body: { model?: string; effort?: string; classmate?: boolean }) => {
    const r = await api.saveTutorSettings(body);
    setInfo({ ...info, ...r });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <div className="tutor-settings" ref={box}>
      <button className="btn small ghost" onClick={() => setOpen(!open)} title="Tutor model and effort">
        Tutor: {label}
        {info.effort ? ` · ${info.effort}` : ''}
      </button>
      {open && (
        <div className="tutor-settings-menu">
          <div className="ts-head">Model</div>
          {info.models.map((m) => (
            <label key={m.id || 'default'} className={`ts-opt ${info.model === m.id ? 'on' : ''}`}>
              <input type="radio" name="ts-model" checked={info.model === m.id} onChange={() => save({ model: m.id })} />
              <span className="ts-label">{m.label}</span>
              <span className="ts-note">{m.note}</span>
            </label>
          ))}
          <div className="ts-head">Effort</div>
          <div className="ts-efforts">
            {info.efforts.map((e) => (
              <button key={e || 'default'} className={`ts-chip ${info.effort === e ? 'on' : ''}`} title={EFFORT_NOTE[e]} onClick={() => save({ effort: e })}>
                {e || 'default'}
              </button>
            ))}
          </div>
          <div className="ts-head">Classmate</div>
          <label className={`ts-opt ${info.classmate ? 'on' : ''}`}>
            <input type="checkbox" checked={info.classmate} onChange={(e) => save({ classmate: e.target.checked })} />
            <span className="ts-label">Sam</span>
            <span className="ts-note">AI classmate in discussions: asks beginner questions and makes typical mistakes for you to correct</span>
          </label>
          <div className="ts-foot">{saved ? 'Saved. Applies from your next message.' : EFFORT_NOTE[info.effort] ?? ''}</div>
        </div>
      )}
    </div>
  );
}
