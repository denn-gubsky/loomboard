import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";

export interface ToolButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "children"> {
  icon: LucideIcon;
  /** The button's name: read out, and the first line of what shows under it. */
  label: string;
  /** What it does, as the second line. */
  hint?: string;
}

/** A toolbar button drawn as an icon. Its name is its own hidden text, and
 *  shows under it, with the hint, on hover and on keyboard focus. */
export function ToolButton({ icon: Icon, label, hint, className, type = "button", ...rest }: ToolButtonProps) {
  return (
    <button
      type={type}
      className={`lb-wf-btn lb-wf-btn--icon lb-wf-tip${className ? ` ${className}` : ""}`}
      data-tip={hint && hint !== label ? `${label}\n${hint}` : label}
      data-tip-side="bottom"
      {...rest}
    >
      <Icon size={16} aria-hidden="true" />
      <span className="lb-wf-sr">{label}</span>
    </button>
  );
}
