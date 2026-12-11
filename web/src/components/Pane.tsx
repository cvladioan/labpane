import type { Concept, PaneState } from '../types';
import { TopologyView } from './TopologyView';
import { DiagramsView } from './DiagramsView';
import { ProgressView } from './ProgressView';
import { PlanStrip } from './PlanStrip';
import { QuestionCard } from './QuestionCard';

const TABS: { id: PaneState['activeTab']; label: string }[] = [
  { id: 'topology', label: 'Topology' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'progress', label: 'Progress' },
];

export function Pane(props: {
  pane: PaneState;
  concepts: Concept[];
  onTab: (t: PaneState['activeTab']) => void;
  onDiagram: (id: string) => void;
  onPick: (text: string) => void;
}) {
  const { pane, concepts, onTab, onDiagram, onPick } = props;
  const tab = TABS.some((t) => t.id === pane.activeTab) ? pane.activeTab : 'topology';
  return (
    <div className="pane">
      <PlanStrip plan={pane.plan} />
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => onTab(t.id)}>
            {t.label}
            {t.id === 'diagrams' && pane.diagrams.length > 0 && <span className="count">{pane.diagrams.length}</span>}
          </button>
        ))}
      </div>
      <div className="pane-body">
        {tab === 'topology' && <TopologyView pane={pane} />}
        {tab === 'diagrams' && <DiagramsView pane={pane} onSelect={onDiagram} />}
        {tab === 'progress' && <ProgressView concepts={concepts} />}
      </div>
      {pane.question && <QuestionCard key={pane.question.id} q={pane.question} onPick={onPick} />}
    </div>
  );
}
