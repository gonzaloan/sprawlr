import { doesHere, kindInfo, madeOf, purposeOf, urgencyRank, type ArchNode, type CanvasGroup, type Flag, type Index } from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { Member } from "../../ui/Member";

interface Props {
  ix: Index;
  group: CanvasGroup;
  /** The components of the flow shown, if any: the ones here go first. */
  inFlow: ReadonlySet<string>;
  /** What the diagram flags each component for: those go first of all. */
  flags: ReadonlyMap<string, Flag>;
  /** A component's name, as the diagram gives it. */
  called: (n: ArchNode) => string;
  onOpen: (id: string) => void;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
}

/** The components one tile of the diagram stands for, each a click from its own panel. */
export function GroupPanel({ ix, group, inFlow, flags, called, onOpen, onClose }: Props) {
  const mixed = new Set(group.members.map((m) => m.kind.type)).size > 1;
  const rank = (n: ArchNode) => 2 * urgencyRank(flags.get(n.id)) + (inFlow.has(n.id) ? 0 : 1);
  const members = [...group.members].sort((a, b) => rank(a) - rank(b) || called(a).localeCompare(called(b)));
  // Of what nothing connects, what each one is says more than that nothing talks to it.
  const does = new Map(members.map((n) => [n.id, group.loose ? null : (doesHere(ix, n.id, called) ?? purposeOf(n))]));
  // What is true of all of them is said once, over the list.
  const shared = members.length > 1 && new Set(does.values()).size === 1 ? does.get(members[0].id) : null;
  return (
    <aside className="panel group" aria-label={group.label}>
      <header className="panel__head">
        <div>
          <h2>{group.label}</h2>
          <p className="muted">{group.loose ? `${madeOf(group.members)}. The scan shows nothing that talks to them.` : (shared ?? "Drawn as one, because there are many of the same kind here.")}</p>
        </div>
        {onClose && <CloseButton label="Close" onClick={onClose} />}
      </header>
      <ul className="members">
        {members.map((n) => {
          const says = [mixed ? kindInfo(n).label : null, shared ? null : does.get(n.id)].filter(Boolean).join(". ");
          return (
            <Member key={n.id} node={n} name={called(n)} says={says} flag={flags.get(n.id)} onOpen={() => onOpen(n.id)}>
              {inFlow.has(n.id) && <span className="chip">In this flow</span>}
            </Member>
          );
        })}
      </ul>
    </aside>
  );
}
