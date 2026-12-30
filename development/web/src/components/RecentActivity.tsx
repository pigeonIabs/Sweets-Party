import { useMemo } from "react";
import type { LogEntry } from "../game/types";

export function RecentActivity(props: { entries: LogEntry[] }) {
  const entries = useMemo(
    () => props.entries.filter((entry) => entry.title !== "Cheat").slice(0, 3),
    [props.entries],
  );

  if (!entries.length) {
    return null;
  }

  return (
    <aside className="recent-activity" aria-label="What just happened" role="log">
      <span className="visually-hidden" aria-live="polite">{entries[0]?.body}</span>
      <ol>
        {entries.map((entry, index) => (
          <li className={index === 0 ? "is-latest" : ""} key={entry.id ?? `${entry.title}-${entry.body}-${index}`}>
            <i aria-hidden="true" />
            <p title={entry.body}>{entry.summary ?? entry.body}</p>
          </li>
        ))}
      </ol>
    </aside>
  );
}
