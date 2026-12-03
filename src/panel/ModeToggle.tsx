import { ShieldCheck, Zap } from "lucide-react";
import type { ActionMode } from "../state/extMode";
import { useAppI18n } from "../i18n";

interface Props {
  mode: ActionMode;
  onChange: (m: ActionMode) => void;
}

// Switch between confirm (approve each action) and autonomous (act immediately,
// sensitive fields excepted). Compact segmented control for the panel toolbar.
export default function ModeToggle({ mode, onChange }: Props) {
  const { t } = useAppI18n();
  return (
    <div className="mode-toggle" role="group" aria-label={t.ext.actionMode}>
      <button
        className={mode === "confirm" ? "mode-opt active" : "mode-opt"}
        onClick={() => onChange("confirm")}
        title={t.ext.confirmTitle}
      >
        <ShieldCheck size={13} /> {t.ext.confirm}
      </button>
      <button
        className={mode === "autonomous" ? "mode-opt active" : "mode-opt"}
        onClick={() => onChange("autonomous")}
        title={t.ext.autoTitle}
      >
        <Zap size={13} /> {t.ext.auto}
      </button>
    </div>
  );
}
