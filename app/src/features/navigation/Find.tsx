import { useEffect, useRef, useState } from "react";
import { displayName, envName, kindInfo, search, type Index } from "../../domain";
import { Icon } from "../../ui/Icon";
import { KindMark } from "../../ui/KindMark";

/** "Find a resource" box. Press / anywhere to focus it. */
export function Find({ ix, env, drawn, onPick }: { ix: Index; env: string | null; drawn: (id: string) => boolean; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = search(ix, q, 8, env);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The panel it opens takes the focus, and gives it back here when it closes.
  const pick = (id: string) => {
    onPick(id);
    setQ("");
  };

  return (
    <div className="find">
      <Icon name="find" />
      {/* The shortcut, where there is a keyboard to press it. */}
      {!q && <kbd className="find__key" aria-hidden="true">/</kbd>}
      <input
        ref={input}
        value={q}
        placeholder="Find a resource"
        aria-keyshortcuts="/"
        aria-label="Find a resource"
        spellCheck={false}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          // Closing what Find opened gives it the focus back: its shortcut asks for it again, it isn't text.
          if (e.key === "/" && !q) return e.preventDefault();
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, results.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter" && results[active]) pick(results[active].id);
          else if (e.key === "Escape") setQ("");
          else return;
          e.preventDefault();
        }}
      />
      {q && (
        <ul className="find__list" role="listbox" aria-label="Matching resources">
          {results.length === 0 && <li className="find__empty">No resource matches “{q}”.</li>}
          {results.map((n, i) => (
            <li key={n.id} role="option" aria-selected={i === active}>
              <button className={`find__item${i === active ? " is-active" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(n.id)}>
                <KindMark of={n} />
                <span className="find__name">{displayName(n)}</span>
                <span className="find__what muted">
                  {kindInfo(n).label}
                  {n.app ? ` in ${n.app.value}` : ""}
                  {n.env ? ` · ${envName(n.env.value)}` : ""}
                  {/* Another environment's says which; only what isn't drawn anywhere it could be says so. */}
                  {!drawn(n.id) && !(n.env && env && envName(n.env.value) !== env) ? " · not on the diagram" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
