import { useWorkflowI18n } from "../i18n";

// The captioned rectangle behind a team's variables. It says they are one
// group and is the handle that moves them together; it stands for nothing in
// the definition, so it has no handles and cannot be selected.

export function VariableFrameNode() {
  const { t } = useWorkflowI18n();
  return (
    <div className="lb-wf-variable-frame" data-testid="variable-frame">
      <span className="lb-wf-variable-frame__caption">{t.canvas.variables}</span>
    </div>
  );
}
