import { useEffect, useId, useRef, useState } from "react";
import { AppDialog } from "./AppDialog";

interface Props {
  readonly providerName: string;
  /** True when the question goes into the web address. Otherwise it is copied, for the person to paste. */
  readonly inAddress: boolean;
  /** True until the person has used Ask AI once with this provider: then what the question holds is explained too. */
  readonly firstTime: boolean;
  /** The question the app built. The person can change it. */
  readonly question: string;
  readonly onSend: (question: string) => void;
  readonly onChangeProvider: () => void;
  readonly onCancel: () => void;
}

/** Shows the exact question before the browser opens, so nothing leaves the app that the person has not seen. */
export function AskAiDialog({ providerName, inAddress, firstTime, question, onSend, onChangeProvider, onCancel }: Props) {
  const id = useId();
  const [text, setText] = useState(question);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Start at the top of the question, not at its end.
    field.current?.setSelectionRange(0, 0);
  }, []);

  return (
    <AppDialog title={`Ask ${providerName}`} describedBy={`${id}-body`} initialFocus={field} onClose={onCancel}>
      <div id={`${id}-body`}>
        {firstTime ? <p>The question contains your query, the code of the last error, and the column names of the tables in your query. SQL Sight does not add results, passwords, tenant addresses, user names or environment names.</p> : null}
        <p>
          Read the question before you continue. Remove names and numbers that you do not want to send.{" "}
          {inAddress ? `The question stays in the web address and in your browser history.` : `SQL Sight copies the question. Paste it in ${providerName}.`}
        </p>
      </div>
      <label htmlFor={`${id}-question`}>Question</label>
      <textarea
        id={`${id}-question`}
        ref={field}
        className="input ask-question"
        value={text}
        rows={14}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onChangeProvider}>
          Choose another provider
        </button>
        <span className="dialog-spacer" />
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={text.trim() === ""}
          onClick={() => {
            onSend(text);
          }}
        >
          {inAddress ? `Open ${providerName}` : `Copy and open ${providerName}`}
        </button>
      </div>
    </AppDialog>
  );
}
