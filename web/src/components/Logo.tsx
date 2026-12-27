/** Two text cursors side by side: two people in one document. */
export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path d="M7 5v16" stroke="var(--person-1)" strokeWidth="2.5" />
        <path d="M7 2h7v5H7z" fill="var(--person-1)" />
        <path d="M15 11v10" stroke="var(--person-2)" strokeWidth="2.5" />
        <path d="M15 8.5h7v5h-7z" fill="var(--person-2)" />
      </svg>
      Collab Editor
    </span>
  );
}
