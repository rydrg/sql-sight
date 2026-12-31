import { leftoverText } from "../logic/notices";

interface Props {
  readonly problems: readonly string[];
  readonly onDismiss: (text: string) => void;
  /** How many autosave copies have no tab. 0 hides the offer. */
  readonly leftovers: number;
  readonly onOpenLeftovers: () => void;
  readonly onDismissLeftovers: () => void;
}

/** Messages above every view. They stay until the person closes them, so a failed Save is not missed. */
export function Notices({ problems, onDismiss, leftovers, onOpenLeftovers, onDismissLeftovers }: Props) {
  if (problems.length === 0 && leftovers === 0) return null;
  return (
    <div className="notices">
      {problems.map((text) => (
        <div key={text} className="notice notice-error" role="alert">
          <span>{text}</span>
          <span className="dialog-spacer" />
          <button
            type="button"
            className="btn"
            onClick={() => {
              onDismiss(text);
            }}
          >
            Close
          </button>
        </div>
      ))}
      {leftovers > 0 && (
        <div className="notice" role="status">
          <span>{leftoverText(leftovers)}</span>
          <span className="dialog-spacer" />
          <button type="button" className="btn" onClick={onOpenLeftovers}>
            Open the text
          </button>
          <button type="button" className="btn" onClick={onDismissLeftovers}>
            Not now
          </button>
        </div>
      )}
    </div>
  );
}
