import type { PaneState } from '../types';
import { Mermaid } from './Mermaid';

export function DiagramsView({ pane, onSelect, onHop }: { pane: PaneState; onSelect: (id: string) => void; onHop: (hop: number) => void }) {
  if (!pane.diagrams.length)
    return (
      <div className="empty">
        <p>No diagrams yet.</p>
        <p className="muted">The tutor puts sequence diagrams (ARP, DHCP, OSPF) and state machines here.</p>
      </div>
    );
  const active = pane.diagrams.find((d) => d.id === pane.activeDiagram) ?? pane.diagrams[pane.diagrams.length - 1];
  const linked = !!active.messageHops?.some((h) => h > 0) && !!pane.trace;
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
        {linked && <p className="muted small">Click an arrow to see that hop on the map.</p>}
        <Mermaid source={active.mermaid} messageHops={linked ? active.messageHops : undefined} onMessage={onHop} />
      </div>
    </div>
  );
}
