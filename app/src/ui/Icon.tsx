import { UI_ICONS, type UiIcon } from "./icons";

/** One of the app's icons, in the colour of the text around it. Always beside words, so never announced. */
export function Icon({ name, size = 16 }: { name: UiIcon; size?: number }) {
  return <Drawn d={UI_ICONS[name]} size={size} />;
}

/** A path on the icons' grid. */
export function Drawn({ d, size }: { d: string; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
