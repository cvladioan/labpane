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
import { buildit } from '../api';

const TABS: { id: PaneState['activeTab']; label: string }[] = [
  { id: 'read', label: 'Read' },
  { id: 'board', label: 'Board' },
  { id: 'practice', label: 'Practice' },
  { id: 'build', label: 'Build it' },
  { id: 'topology', label: 'Topology' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'lab', label: 'Lab' },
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
  const showLab = !pane.practice || !!pane.lab || !!pane.practice.lab || pane.practice.item?.type === 'lab';
  const tabs = TABS.filter(
    (t) =>
      (t.id !== 'practice' || pane.practice) &&
      (t.id !== 'build' || drillCount > 0) &&
      (t.id !== 'read' || pane.practice?.reading) &&
      (t.id !== 'board' || pane.board || pane.practice?.reading || pane.activeTab === 'board') &&
      (t.id !== 'diagrams' || pane.diagrams.length > 0 || pane.activeTab === 'diagrams') &&
      (t.id !== 'lab' || showLab),
  );
  const tab = tabs.some((t) => t.id === pane.activeTab) ? pane.activeTab : tabs[0].id;
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);
  return (
    <div className="pane">
      <PlanStrip plan={pane.plan} onDismiss={onDismissPlan} />
      <div className="tabs" ref={tabsRef} role="tablist">
        {tabs.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => onTab(t.id)}>
            {t.label}
            {t.id === 'board' && pane.board && <span className="count">{pane.board.steps.length}</span>}
            {t.id === 'diagrams' && pane.diagrams.length > 0 && <span className="count">{pane.diagrams.length}</span>}
            {t.id === 'lab' && pane.lab && <span className="count live">live</span>}
            {t.id === 'practice' && pane.practice?.stats && (
              <span className="count">
                {Math.min(pane.practice.stats.done, pane.practice.stats.target)}/{pane.practice.stats.target}
              </span>
            )}
            {t.id === 'progress' && due > 0 && <span className="count due">{due} due</span>}
          </button>
        ))}
      </div>
      <div className="pane-body">
        {tab === 'read' && <ReadView pane={pane} busy={busy} onAsk={onAsk} onTab={onTab} />}
        {tab === 'board' && <BoardView pane={pane} busy={busy} onAsk={onAsk} />}
        {tab === 'practice' && <PracticeView sessionId={sessionId} pane={pane} busy={busy} onAsk={onAsk} onTab={onTab} />}
        {tab === 'build' && module && <BuildItView module={module} />}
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
        {tab === 'progress' && <ProgressView concepts={concepts} due={due} onReview={onReview} busy={busy} />}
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
