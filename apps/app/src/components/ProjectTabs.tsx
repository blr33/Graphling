import { useEffect, useRef } from "react";
import { isUnsaved, type Doc } from "../store";
import { Icon } from "./Icons";

/** One tab per open project, along the top of the window. */
export function ProjectTabs(props: { docs: Doc[]; activeId: string; onActivate: (id: string) => void; onClose: (id: string) => void; onNew: () => void }) {
  const front = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In braces because newer browsers return a promise here, which React would take for a cleanup function.
    front.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [props.activeId, props.docs.length]);
  return (
    <div className="project-tabs" role="group" aria-label="Open projects">
      {props.docs.map((d) => {
        const on = d.id === props.activeId;
        const unsaved = isUnsaved(d);
        return (
          <div
            key={d.id}
            ref={on ? front : undefined}
            className={`project-tab ${on ? "on" : ""} ${unsaved ? "unsaved" : ""}`}
            // The middle mouse button closes a tab, as in a browser.
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && props.onClose(d.id)}
          >
            <button className="project-name" aria-current={on || undefined} title={unsaved ? `${d.name} (unsaved changes)` : d.name} onClick={() => props.onActivate(d.id)}>
              {d.name}
            </button>
            <button className="project-close" aria-label={`Close ${d.name}`} title={unsaved ? "Close (unsaved changes)" : "Close"} onClick={() => props.onClose(d.id)} />
          </div>
        );
      })}
      <button className="tool-btn" title="New or existing project" aria-label="New or existing project" onClick={props.onNew}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
