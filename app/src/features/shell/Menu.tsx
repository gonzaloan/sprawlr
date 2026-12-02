import { useEffect, useRef, type ReactNode, type RefObject } from "react";

interface Props {
  label: ReactNode;
  className?: string;
  /** Which edge of the button the menu lines up with. */
  align?: "left" | "right";
  children: ReactNode;
  /** Lets another control open it. */
  handle?: RefObject<HTMLDetailsElement | null>;
}

/** A button that opens a small panel; Escape or a click outside closes it. */
export function Menu({ label, className, align = "left", children, handle }: Props) {
  const own = useRef<HTMLDetailsElement>(null);
  const ref = handle ?? own;
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) {
        d.open = false;
        if (e instanceof KeyboardEvent) e.stopPropagation();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close, true);
    };
  }, []);
  return (
    <details ref={ref} className={`menu${className ? ` ${className}` : ""}`}>
      <summary className="menu__btn">{label}</summary>
      <div className={`menu__panel menu__panel--${align}`}>{children}</div>
    </details>
  );
}
