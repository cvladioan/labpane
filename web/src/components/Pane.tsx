import type { Concept, PaneState, TopoView } from '../types';
import { TopologyView } from './TopologyView';
import { DiagramsView } from './DiagramsView';
import { ProgressView } from './ProgressView';
import { PlanStrip } from './PlanStrip';
import { QuestionCard } from './QuestionCard';
import { LabView } from './LabView';

const TABS: { id: PaneState['activeTab']; label: string }[] = [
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
}) {
  const { sessionId, onLabNode, pane, concepts, due, busy, onTab, onDiagram, onHop, onView, onPick, onPredict, onReview, onHint, onAsk } = props;
  const tab = TABS.some((t) => t.id === pane.activeTab) ? pane.activeTab : 'topology';
  return (
    <div className="pane">
      <PlanStrip plan={pane.plan} />
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => onTab(t.id)}>
            {t.label}
            {t.id === 'diagrams' && pane.diagrams.length > 0 && <span className="count">{pane.diagrams.length}</span>}
            {t.id === 'lab' && pane.lab && <span className="count live">live</span>}
            {t.id === 'progress' && due > 0 && <span className="count due">{due} due</span>}
          </button>
        ))}
      </div>
      <div className="pane-body">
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
        {tab === 'lab' && <LabView sessionId={sessionId} pane={pane} onNode={onLabNode} onMap={() => onTab('topology')} />}
        {tab === 'progress' && <ProgressView concepts={concepts} due={due} onReview={onReview} busy={busy} />}
      </div>
      {pane.question && <QuestionCard key={pane.question.id} q={pane.question} onPick={onPick} onHint={onHint} />}
    </div>
  );
}
