/** The name with its mark: a route across a survey sheet, as on the app's icon. */
export function Wordmark() {
  return (
    <span className="wordmark">
      <svg className="wordmark__mark" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
        <rect width="32" height="32" rx="8" />
        <path d="M7 22 14 10l5 8 6-10" />
      </svg>
      <span className="wordmark__name">sprawlr</span>
    </span>
  );
}
