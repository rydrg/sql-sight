import { Button } from "@fluentui/react-button";
import { Checkbox } from "@fluentui/react-checkbox";
import { Input } from "@fluentui/react-input";
import { Tab, TabList } from "@fluentui/react-tabs";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import type { EditorSearch } from "../editorSearch";
import { searchText } from "../logic/search";
import type { SearchOptions, SearchState, SearchTab, Step } from "../logic/search";

interface Props {
  readonly search: EditorSearch;
  readonly state: SearchState;
  readonly onState: (state: SearchState) => void;
  /** Changes when the person asks for the card again, so its first field gets the focus. */
  readonly opened: number;
  /** What the last F3 did, when it was pressed outside the card. */
  readonly message: { readonly text: string; readonly at: number };
  readonly onClose: () => void;
}

const TABS: readonly { readonly id: SearchTab; readonly label: string }[] = [
  { id: "find", label: "Find" },
  { id: "replace", label: "Replace" },
  { id: "mark", label: "Mark" },
];
const OPTIONS: readonly { readonly key: keyof SearchOptions; readonly label: string }[] = [
  { key: "matchCase", label: "Match case" },
  { key: "wholeWord", label: "Match whole word" },
  { key: "wrap", label: "Wrap around" },
];

const Cross = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
    <path d="M2 2l8 8M10 2l-8 8" />
  </svg>
);

/** The floating card for Find, Replace and Mark, at the top right of the editor. It does not block the editor. */
export function SearchCard({ search, state, onState, opened, message, onClose }: Props) {
  const id = useId();
  const card = useRef<HTMLDivElement>(null);
  const findField = useRef<HTMLInputElement>(null);
  const { tab, find, replaceWith, options, place } = state;
  const [status, setStatus] = useState("");
  const [position, setPosition] = useState<{ readonly at: number | null; readonly total: number }>({ at: null, total: 0 });
  const refresh = useCallback(() => {
    setPosition(search.position());
  }, [search]);

  useEffect(() => {
    findField.current?.focus();
    findField.current?.select();
    setStatus("");
  }, [opened]);
  useEffect(() => {
    if (message.at > 0) setStatus(message.text);
  }, [message]);
  // Show the matches while the card is open, and keep the numbers correct while the text changes.
  useEffect(() => {
    search.highlight(find, options);
    refresh();
  }, [search, find, options, refresh]);
  useEffect(() => {
    const stop = search.onChange(refresh);
    return () => {
      stop();
      search.highlight("", options);
    };
  }, [search, refresh]);

  const change = (part: Partial<SearchState>): void => {
    onState({ ...state, ...part });
  };
  const say = (text: string): void => {
    setStatus(text);
    refresh();
  };
  const sayStep = (step: Step): void => {
    say(searchText.step(step));
  };
  const next = (backwards = false): void => {
    if (find !== "") sayStep(search.step(find, options, backwards));
  };
  const markAll = (): void => {
    if (find !== "") say(searchText.marked(search.mark(find, options)));
  };
  const replace = (): void => {
    if (find === "") return;
    const done = search.replace(find, replaceWith, options);
    say(done.replaced ? searchText.replaced(1) : searchText.step(done.step));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "text" && !event.ctrlKey) {
      event.preventDefault();
      if (tab === "mark") markAll();
      else next(event.shiftKey);
    }
  };

  // The card moves by its top row, and stays in the editor.
  const drag = useRef<{ readonly dx: number; readonly dy: number } | null>(null);
  const inside = useCallback((x: number, y: number): { readonly x: number; readonly y: number } => {
    const box = card.current;
    const area = box?.offsetParent;
    if (box === null || area == null) return { x, y };
    return { x: Math.round(Math.max(0, Math.min(x, area.clientWidth - box.offsetWidth))), y: Math.round(Math.max(0, Math.min(y, area.clientHeight - box.offsetHeight))) };
  }, []);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    // A press on a tab or on the close button is not a drag.
    if (card.current === null || event.button !== 0 || (event.target instanceof Element && event.target.closest("button") !== null)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { dx: event.clientX - card.current.offsetLeft, dy: event.clientY - card.current.offsetTop };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current !== null) change({ place: inside(event.clientX - drag.current.dx, event.clientY - drag.current.dy) });
  };
  const endDrag = (): void => {
    drag.current = null;
  };
  // The editor became smaller: bring the card back into it.
  const latest = useRef({ state, onState });
  latest.current = { state, onState };
  useLayoutEffect(() => {
    const area = card.current?.offsetParent;
    if (area == null) return;
    const observer = new ResizeObserver(() => {
      const now = latest.current.state;
      if (now.place === null) return;
      const moved = inside(now.place.x, now.place.y);
      if (moved.x !== now.place.x || moved.y !== now.place.y) latest.current.onState({ ...now, place: moved });
    });
    observer.observe(area);
    return () => {
      observer.disconnect();
    };
  }, [inside]);

  const button = (label: string, action: () => void, primary = false, needsText = true): ReactNode => (
    <Button size="small" appearance={primary ? "primary" : "secondary"} disabled={needsText && find === ""} onClick={action}>
      {label}
    </Button>
  );
  const clearMarks = (): void => {
    search.clearMarks();
    say("All marks cleared.");
  };

  return (
    <div ref={card} className="search-card" role="dialog" aria-label="Find, replace and mark" onKeyDown={onKeyDown} style={place === null ? undefined : { left: place.x, top: place.y, right: "auto" }}>
      <div className="search-head" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <TabList size="small" selectedValue={tab} onTabSelect={(_event, data) => { setStatus(""); change({ tab: TABS.find((t) => t.id === data.value)?.id ?? "find" }); }}>
          {TABS.map((t) => (
            <Tab key={t.id} value={t.id}>
              {t.label}
            </Tab>
          ))}
        </TabList>
        <Button className="search-close" size="small" appearance="subtle" icon={<Cross />} aria-label="Close" title="Close (Escape)" onClick={onClose} />
      </div>
      <div className="search-fields">
        <label htmlFor={`${id}-find`}>Find:</label>
        <Input
          id={`${id}-find`}
          size="small"
          input={{ ref: findField }}
          value={find}
          spellCheck={false}
          autoComplete="off"
          onChange={(_event, data) => { setStatus(""); change({ find: data.value }); }}
          contentAfter={
            find === "" ? null : (
              <>
                <span className="search-badge">{searchText.badge(position.at, position.total)}</span>
                <Button size="small" appearance="transparent" className="search-clear" icon={<Cross />} aria-label="Clear the text to find" onClick={() => { change({ find: "" }); findField.current?.focus(); }} />
              </>
            )
          }
        />
        {tab === "replace" ? (
          <>
            <label htmlFor={`${id}-replace`}>Replace with:</label>
            <Input id={`${id}-replace`} size="small" value={replaceWith} spellCheck={false} autoComplete="off" onChange={(_event, data) => { change({ replaceWith: data.value }); }} />
          </>
        ) : null}
      </div>
      <div className="search-options">
        {OPTIONS.map(({ key, label }) => (
          <Checkbox key={key} label={label} checked={options[key]} onChange={(_event, data) => { change({ options: { ...options, [key]: data.checked === true } }); }} />
        ))}
      </div>
      <div className="search-actions">
        {tab === "find" ? (
          <>
            {button("Find Next", () => { next(); }, true)}
            {button("Count", () => { say(searchText.count(position.total)); })}
          </>
        ) : null}
        {tab === "replace" ? (
          <>
            {button("Find Next", () => { next(); })}
            {button("Replace", replace, true)}
            {button("Replace All", () => { say(searchText.replaced(search.replaceAll(find, replaceWith, options))); })}
          </>
        ) : null}
        {tab === "mark" ? (
          <>
            {button("Mark All", markAll, true)}
            {button("Clear All Marks", clearMarks, false, false)}
          </>
        ) : null}
        {button("Close", onClose, false, false)}
      </div>
      <p className="search-status" role="status">
        {status}
      </p>
    </div>
  );
}
