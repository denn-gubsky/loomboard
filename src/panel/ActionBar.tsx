import { useEffect, useState } from "react";
import { Check, X, ShieldAlert } from "lucide-react";
import { approval, type PendingAction } from "../bridge/approval";
import type { BrowserCommand } from "../bridge/protocol";
import { useAppI18n } from "../i18n";
import type { AppMessages } from "../i18n/en";

// Renders the pending browser action awaiting the user's approval (confirm mode).
// Driven by the channel loop via the approval mediator.
export default function ActionBar() {
  const { t } = useAppI18n();
  const [pending, setPending] = useState<PendingAction | null>(null);
  useEffect(() => approval.subscribe(setPending), []);

  if (!pending) return null;
  const { cmd } = pending;

  return (
    <div className="action-bar" role="alertdialog" aria-label={t.ext.approveAction}>
      <div className="action-desc">
        <ShieldAlert size={15} />
        <div className="action-text">
          <strong>{actionLabel(cmd, t)}</strong>
          {cmd.reason && <span className="action-reason">{cmd.reason}</span>}
        </div>
      </div>
      <div className="action-btns">
        <button className="action-approve" onClick={pending.approve}>
          <Check size={14} /> {t.ext.approve}
        </button>
        <button className="action-reject" onClick={pending.reject}>
          <X size={14} /> {t.ext.reject}
        </button>
      </div>
    </div>
  );
}

function actionLabel(cmd: BrowserCommand, t: AppMessages): string {
  switch (cmd.op) {
    case "fill":
      return t.ext.fill((cmd.value ?? "").slice(0, 60));
    case "click":
      return t.ext.click;
    case "navigate":
      return t.ext.navigate(cmd.url ?? "?");
    default:
      return cmd.op;
  }
}
