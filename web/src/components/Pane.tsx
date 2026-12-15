import { getTrack } from '../tracks';
import { useEffect, useRef, useState } from 'react';
import type { Concept, PaneState, TopoView } from '../types';
import { TopologyView } from './TopologyView';
import { DiagramsView } from './DiagramsView';
import { ProgressView } from './ProgressView';
import { PlanStrip } from './PlanStrip';
import { QuestionCard } from './QuestionCard';
import { LabView } from './LabView';
import { PracticeView } from './PracticeView';
import { ReadView } from './ReadView';
import { BuildItView } from './BuildItView';
import { BoardView } from './BoardView';
import { api, buildit } from '../api';
import { IncidentsList } from './IncidentsView';
import { ProveView } from './ProveView';

const TABS: { id: PaneState['activeTab']; label: string }[] = [
  { id: 'read', label: 'Read' },
  { id: 'practice', label: 'Practice' },
  { id: 'lab', label: 'Lab' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'topology', label: 'Topology' },
  { id: 'board', label: 'Whiteboard' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'progress', label: 'Progress' },
];

export function Pane(props: {
  sessionId: string;
  onLabNode: (node: string) => void;
  pane: PaneState;
  concepts: Concept[];
  due: number;
  busy: boolean;
  onTab: (t: PaneState['activeTab']) => void;
  onDiagram: (id: string) => void;
  onHop: (hop: number, jump?: boolean) => void;
  onView: (v: TopoView) => void;
  onPick: (text: string) => void;
  onPredict: (hop: number, guesses: Record<string, string>, reasoning: string) => Promise<void>;
  onReview: () => void;
  onHint: (opened: number) => void;
  onAsk: (text: string) => void;
  onDismissQuestion: () => void;
  onDismissPlan: () => void;
}) {
  const { sessionId, onLabNode, pane, concepts, due, busy, onTab, onDiagram, onHop, onView, onPick, onPredict, onReview, onHint, onAsk, onDismissQuestion, onDismissPlan } = props;
  const module = pane.practice?.module;
  const [drillCount, setDrillCount] = useState(0);
  useEffect(() => {
    setDrillCount(0);
    if (module) buildit.list(module).then((r) => setDrillCount(r.drills.length), () => {});
  }, [module]);
  const [incCount, setIncCount] = useState<{ total: number; solved: number } | null>(null);
  useEffect(() => {
    if (!module) return setIncCount(null);
    api.incidentSummary().then((r) => setIncCount(r[module] ?? null), () => setIncCount(null));
  }, [module, pane.incident?.result?.stars, pane.incident?.id]);
  // Same tabs in every module: Read, Practice (questions and Build it), Lab, Topology, Progress.
  // The whiteboard and diagrams appear once the tutor made one. In a module the whiteboard sits inside Read,
  // so the tab row stays at five.
  const readHost = !!pane.practice?.reading;
  const tabs = TABS.filter(
    (t) =>
      (t.id !== 'practice' || pane.practice) &&
      (t.id !== 'incidents' || (module && (incCount?.total ?? 0) > 0) || pane.incident) &&
      (t.id !== 'read' || pane.practice?.reading) &&
      (t.id !== 'topology' || getTrack() !== 'cka') &&
      (t.id !== 'board' || (!readHost && (pane.board || pane.activeTab === 'board'))) &&
      (t.id !== 'diagrams' || pane.diagrams.length > 0 || pane.activeTab === 'diagrams'),
  );
  // Build it lives inside Practice; old sessions saved on the 'build' tab land there.
  const sub = pane.activeTab === 'build' && module && drillCount > 0 ? 'build' : 'questions';
  const readSub = readHost && pane.activeTab === 'board' && pane.board ? 'board' : 'lesson';
  const active = pane.activeTab === 'build' ? 'practice' : pane.activeTab === 'prove' ? 'progress' : readHost && pane.activeTab === 'board' ? 'read' : pane.activeTab;
  const progSub = pane.activeTab === 'prove' && module ? 'prove' : 'overview';
  const tab = tabs.some((t) => t.id === active) ? active : tabs[0].id;
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);
  return (
    <div className="pane" id="main" tabIndex={-1} aria-label="Lesson pane">
      <PlanStrip plan={pane.plan} onDismiss={onDismissPlan} />
      <div className="tabs" ref={tabsRef} role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => onTab(t.id)}>
            {t.label}
            {t.id === 'board' && pane.board && <span className="count">{pane.board.steps.length}</span>}
            {t.id === 'read' && readHost && pane.board && <span className="count" title="Whiteboard walk inside Read">✎</span>}
            {t.id === 'diagrams' && pane.diagrams.length > 0 && <span className="count">{pane.diagrams.length}</span>}
            {t.id === 'lab' && pane.lab && <span className="count live">live</span>}
            {t.id === 'practice' && pane.practice?.stats && sub === 'questions' && (
              <span className="count">
                {Math.min(pane.practice.stats.done, pane.practice.stats.target)}/{pane.practice.stats.target}
              </span>
            )}
            {t.id === 'incidents' && incCount && (
              <span className="count">
                {incCount.solved}/{incCount.total}
              </span>
            )}
            {t.id === 'incidents' && pane.incident && !pane.incident.result && <span className="count live">live</span>}
            {t.id === 'progress' && due > 0 && <span className="count due">{due} due</span>}
          </button>
        ))}
      </div>
      <div className="pane-body">
        {tab === 'read' && (
          <div className="practice-wrap">
            {readHost && pane.board && (
              <div className="subtabs" role="tablist" aria-label="Read">
                <button role="tab" aria-selected={readSub === 'lesson'} className={readSub === 'lesson' ? 'on' : ''} onClick={() => onTab('read')}>
                  Lesson
                </button>
                <button role="tab" aria-selected={readSub === 'board'} className={readSub === 'board' ? 'on' : ''} onClick={() => onTab('board')}>
                  Whiteboard <span className="count">{pane.board.steps.length}</span>
                </button>
              </div>
            )}
            <div className="practice-sub">
              {readSub === 'board' ? <BoardView pane={pane} busy={busy} onAsk={onAsk} /> : <ReadView pane={pane} busy={busy} onAsk={onAsk} onTab={onTab} />}
            </div>
          </div>
        )}
        {tab === 'board' && <BoardView pane={pane} busy={busy} onAsk={onAsk} />}
        {tab === 'practice' && (
          <div className="practice-wrap">
            {drillCount > 0 && (
              <div className="subtabs" role="tablist" aria-label="Practice">
                <button role="tab" aria-selected={sub === 'questions'} className={sub === 'questions' ? 'on' : ''} onClick={() => onTab('practice')}>
                  Questions
                  {pane.practice?.stats && (
                    <span className="count">
                      {Math.min(pane.practice.stats.done, pane.practice.stats.target)}/{pane.practice.stats.target}
                    </span>
                  )}
                </button>
                <button role="tab" aria-selected={sub === 'build'} className={sub === 'build' ? 'on' : ''} onClick={() => onTab('build')} title="Type whole configs from memory">
                  Build it <span className="count">{drillCount}</span>
                </button>
              </div>
            )}
            <div className="practice-sub">
              {sub === 'build' && module ? <BuildItView module={module} /> : <PracticeView sessionId={sessionId} pane={pane} busy={busy} onAsk={onAsk} onTab={onTab} />}
            </div>
          </div>
        )}
        {tab === 'topology' && (
          <TopologyView
            pane={pane}
            hop={pane.hop ?? 0}
            onHop={(h) => onHop(h)}
            onView={onView}
            onPredict={onPredict}
            onGuessFault={(where) => onPick(`My guess: the fault is at ${where}, because `)}
            onAsk={onAsk}
            busy={busy}
          />
        )}
        {tab === 'diagrams' && <DiagramsView pane={pane} onSelect={onDiagram} onHop={(h) => onHop(h, true)} />}
        {tab === 'lab' && <LabView sessionId={sessionId} pane={pane} onNode={onLabNode} onMap={() => onTab('topology')} onTab={onTab} />}
        {tab === 'incidents' && <IncidentsList sessionId={sessionId} pane={pane} onTab={onTab} />}
        {tab === 'progress' && (
          <div className="practice-wrap">
            {module && (
              <div className="subtabs" role="tablist" aria-label="Progress">
                <button role="tab" aria-selected={progSub === 'overview'} className={progSub === 'overview' ? 'on' : ''} onClick={() => onTab('progress')}>
                  Overview
                </button>
                <button role="tab" aria-selected={progSub === 'prove'} className={progSub === 'prove' ? 'on' : ''} onClick={() => onTab('prove')} title="The final check: unseen questions, explain why, incidents">
                  Prove it
                </button>
              </div>
            )}
            <div className="practice-sub">
              {progSub === 'prove' && module ? (
                <ProveView module={module} onTab={onTab} />
              ) : (
                <ProgressView
                  concepts={concepts}
                  due={due}
                  onReview={onReview}
                  busy={busy}
                  sessionId={sessionId}
                  module={module}
                  refreshKey={`${pane.practice?.stats?.attempts ?? 0}:${pane.practice?.result?.itemId ?? ''}`}
                  onTab={onTab}
                />
              )}
            </div>
          </div>
        )}
      </div>
      {pane.question && (
        <QuestionCard
          key={`${pane.question.id}:${tab === 'lab' ? 'lab' : ''}`}
          q={pane.question}
          onPick={onPick}
          onHint={onHint}
          onDismiss={onDismissQuestion}
          // In the lab the console needs the room: the card starts folded.
          startCollapsed={tab === 'lab' || tab === 'build'}
        />
      )}
    </div>
  );
}
