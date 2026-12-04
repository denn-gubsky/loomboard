import { Activity } from "lucide-react";
import type { WorkspaceStatus } from "../hooks/useWorkspaceStatus";
import { useI18n } from "../i18n";

/** Each long job's latest status, above the composer: what the program in the
 *  workspace last reported on a status channel (RFC HL). The text is the
 *  program's, so it is plain text. */
export default function WorkspaceStatusStrip({ statuses }: { statuses: WorkspaceStatus[] }) {
  const { t } = useI18n();
  if (statuses.length === 0) return null;
  return (
    <div className="ws-status" role="status" aria-label={t.workspaceStatus.label} title={t.workspaceStatus.untrusted}>
      {statuses.map((s) => (
        <div key={`${s.workspaceId}/${s.channel}`} className="ws-status-row">
          <Activity size={12} className="ws-status-glyph" />
          <span className="ws-status-name">{t.workspaceStatus.name(s.workspace, s.channel)}</span>
          {s.pct !== undefined && (
            <span
              className="ws-status-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(s.pct)}
            >
              <span className="ws-status-fill" style={{ width: `${s.pct}%` }} />
            </span>
          )}
          <span className="ws-status-text">{s.text}</span>
        </div>
      ))}
    </div>
  );
}
