import { useCallback, useEffect, useState } from "react";
import type { WalkSummary } from "./types";
import { useWorkflowI18n } from "./i18n";

// The walks of the team on the canvas, for turning the canvas to another of
// them: one team often walks several times at once, each on its own task.
//
// Picking one stops nothing. The canvas only starts following that walk.

export interface WalkPickerProps {
  /** The walks, newest first. Called again on `reloadKey` and on request. */
  list: () => Promise<WalkSummary[]>;
  /** The walk the canvas follows now. */
  current?: string;
  onPick: (runId: string) => void;
  /** Changing it reads the list again: a walk started or ended. */
  reloadKey?: unknown;
}

/** A walk's start as a short local time; the date too when it is not today. */
function when(iso: string | undefined, now: Date): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString([], { day: "2-digit", month: "2-digit" })} ${time}`;
}

export function WalkPicker({ list, current, onPick, reloadKey }: WalkPickerProps) {
  const { t } = useWorkflowI18n();
  const [walks, setWalks] = useState<WalkSummary[]>();
  const [error, setError] = useState<string>();
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let cancelled = false;
    list()
      .then((w) => {
        if (cancelled) return;
        setWalks(w);
        setError(undefined);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [list, reloadKey, again]);

  const reload = useCallback(() => setAgain((n) => n + 1), []);
  const now = new Date();
  // The followed walk is always offered, even when the list does not have it
  // (another person's walk, or one older than the list reaches).
  const shown = walks && current && !walks.some((w) => w.runId === current) ? [{ runId: current, status: "" }, ...walks] : walks;

  if (error) {
    return (
      <button type="button" className="lb-wf-btn" title={t.walks.failed(error)} onClick={reload}>
        {t.walks.refresh}
      </button>
    );
  }
  if (!shown?.length) return null;
  return (
    <select
      className="lb-wf-input lb-wf-walks"
      aria-label={t.walks.label}
      title={t.walks.title}
      value={current ?? ""}
      // Read again on the way in: the list is as old as the last look at it.
      onFocus={reload}
      onChange={(e) => e.target.value && onPick(e.target.value)}
    >
      {!current && <option value="">{t.walks.pick}</option>}
      {shown.map((w) => {
        const status = w.status === "running" && w.awaited ? t.walks.statuses.waiting : (t.walks.statuses[w.status] ?? w.status);
        return (
          <option key={w.runId} value={w.runId}>
            {t.walks.option(status, when(w.startedAt, now), w.runId)}
          </option>
        );
      })}
    </select>
  );
}
