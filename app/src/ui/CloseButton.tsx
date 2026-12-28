import { Icon } from "./Icon";

/** The × of a panel, a note or a row, always in the same place and size. */
export function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="closebtn" aria-label={label} onClick={onClick}>
      <Icon name="close" />
    </button>
  );
}
