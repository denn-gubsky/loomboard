import { useState } from "react";
import { CheckCircle2, ChevronRight, Loader2, Wrench, XCircle } from "lucide-react";
import type { ToolCall } from "../lib/eventReducer";
import { countByStatus } from "../lib/toolGroups";
import ToolCard from "./ToolCard";
import { useI18n } from "../i18n";

// Consecutive calls to one tool as a single line, "Document (6)", with an icon
// for each status some call has. It unfolds to the usual card per call. A lone
// call is just its card.
export default function ToolGroup({ calls }: { calls: ToolCall[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const grouped = calls.length > 1;
  const { running, succeeded, failed } = countByStatus(calls);

  return (
    <div className={grouped ? "tool tool-group" : undefined}>
      {grouped && (
        <button className="tool-head" onClick={() => setOpen((o) => !o)} type="button" aria-expanded={open}>
          <ChevronRight size={14} className="caret" />
          <Wrench size={14} />
          <span className="tool-name">
            {calls[0].name} ({calls.length})
          </span>
          {running > 0 && (
            <span className="status" role="img" aria-label={t.tool.running(running)} title={t.tool.running(running)}>
              <Loader2 size={14} className="spin" />
            </span>
          )}
          {succeeded > 0 && (
            <span className="status ok" role="img" aria-label={t.tool.succeeded(succeeded)} title={t.tool.succeeded(succeeded)}>
              <CheckCircle2 size={14} />
            </span>
          )}
          {failed > 0 && (
            <span className="status x" role="img" aria-label={t.tool.failed(failed)} title={t.tool.failed(failed)}>
              <XCircle size={14} />
            </span>
          )}
        </button>
      )}
      {(!grouped || open) && (
        <div className={grouped ? "tool-group-body" : undefined}>
          {calls.map((call, i) => (
            // A lone card the reader opened stays open when a second call turns
            // it into a group: the group takes over its open state.
            <ToolCard key={i} call={call} onToggle={grouped ? undefined : setOpen} />
          ))}
        </div>
      )}
    </div>
  );
}
