import { useState } from "react";
import { Minimize2, Loader2 } from "lucide-react";
import type { CompactRunResult } from "@loomcycle/client";
import { describeError } from "../lib/errors";
import { describeCompactResult } from "../lib/compactResult";
import { useI18n } from "../i18n";

interface Props {
  /** Only enabled while the run is parked — compactRun 409s mid-turn. */
  enabled: boolean;
  onCompact: () => Promise<CompactRunResult | undefined>;
}

// Summarizes the parked run's context to free tokens. A successful compaction
// posts its before→after result into the transcript and refreshes the context
// gauge; the inline note only covers the no-op and error cases — and it names
// WHICH no-op, because "nothing to compact" beside a nearly-full window reads as
// reassurance when the server meant "the list I rebuilt was too short".
export default function CompactButton({ enabled, onCompact }: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setNote(null);
    try {
      const r = await onCompact();
      if (r && !r.compacted) setNote(describeCompactResult(r, t));
    } catch (e) {
      setNote(describeError(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="compact">
      <button
        className="config-toggle"
        onClick={run}
        disabled={!enabled || busy}
        title={
          enabled ? t.compact.title : t.compact.titleBusy
        }
      >
        {busy ? <Loader2 size={15} className="spin" /> : <Minimize2 size={15} />}
        {t.compact.button}
      </button>
      {note && <span className="compact-note">{note}</span>}
    </div>
  );
}
