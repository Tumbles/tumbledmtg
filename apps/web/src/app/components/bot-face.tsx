/** TumbleBot's face (the same drawing as the TumbleBot button in the game), in the current text colour. */
export function BotFace({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} viewBox="560 490 690 690" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={44} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="652" y="664" width="510" height="496" rx="34" />
      <circle cx="903" cy="556" r="34" />
      <path d="M905 590v74M608 880h44M1162 878h44M742 798l84-4 2 88-86-4zM990 796l82-2 4 88-86 2zM740 1020l340-4M808 1030v58M906 1030v60M1004 1030v58" />
    </svg>
  );
}

/** The symbol for a deck on TumbleBot's Choice list; its hover text is the same wherever it is shown. */
export function BotPickIcon() {
  return <span className="bot-pick-icon" role="img" title="On TumbleBot's Choice list" aria-label="TumbleBot's Choice"><BotFace /></span>;
}
