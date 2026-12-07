import { Download, FileDown } from "lucide-react";
import { formatSize, type InboxFile } from "../lib/inboxFiles";
import { useInboxDownload, type InboxDownloadState } from "../hooks/useInboxDownload";
import { useI18n } from "../i18n";

function StateLine({ state }: { state: InboxDownloadState }) {
  const { t } = useI18n();
  if (state === "gone") return <div className="inbox-file__note" role="status">{t.inbox.gone}</div>;
  if (state === "failed") return <div className="inbox-file__note" role="status">{t.inbox.failed}</div>;
  return null;
}

/** A file a tool kept in the run's inbox (`file_captured`): its name, type and
 *  size, and a download with the caller's own credential. */
export default function InboxFileCard({ file }: { file: InboxFile }) {
  const { t } = useI18n();
  const { available, state, download } = useInboxDownload(file.path, file.runId);
  const name = file.path.split("/").pop() || file.path;
  const facts = [file.mediaType, file.size !== undefined ? formatSize(file.size) : undefined].filter(Boolean).join(" · ");
  return (
    <div className="inbox-file" data-path={file.path}>
      <FileDown size={16} aria-hidden />
      <div className="inbox-file__main">
        <span className="inbox-file__name">{name}</span>
        {facts && <span className="inbox-file__facts">{facts}</span>}
        <StateLine state={state} />
      </div>
      {available && (
        <button type="button" className="inbox-file__btn" disabled={state === "busy"} onClick={() => void download()}>
          <Download size={14} aria-hidden /> {state === "busy" ? t.inbox.downloading : t.inbox.download}
        </button>
      )}
    </div>
  );
}
