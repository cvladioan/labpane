import type { PaneState } from '../types';
import { Mermaid } from './Mermaid';

export function DiagramsView({ pane, onSelect }: { pane: PaneState; onSelect: (id: string) => void }) {
  if (!pane.diagrams.length)
    return (
      <div className="empty">
        <p>No diagrams yet.</p>
        <p className="muted">The tutor puts sequence diagrams (ARP, DHCP, OSPF) and state machines here.</p>
      </div>
    );
  const active = pane.diagrams.find((d) => d.id === pane.activeDiagram) ?? pane.diagrams[pane.diagrams.length - 1];
  return (
    <div className="diagrams">
      {pane.diagrams.length > 1 && (
        <div className="diagram-list">
          {pane.diagrams.map((d) => (
            <button key={d.id} className={`chip ${d.id === active.id ? 'on' : ''}`} onClick={() => onSelect(d.id)}>
              {d.title}
            </button>
          ))}
        </div>
      )}
      <div className="diagram-stage">
        <h3>{active.title}</h3>
        <Mermaid source={active.mermaid} />
      </div>
    </div>
  );
}
