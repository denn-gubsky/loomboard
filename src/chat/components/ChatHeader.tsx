import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { ResolvedHeader } from "../lib/header";
import { useI18n } from "../i18n";

interface Props {
  options: ResolvedHeader;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  /** Left side: the controls (agent picker, Config). Already filtered by the host's options. */
  start: ReactNode;
  /** Right side: model, metrics, Compact. Already filtered by the host's options. */
  end: ReactNode;
}

// The chat's top bar. Collapsed, it is a thin strip holding only the control
// that expands it again, so a host that lets the user fold the bar away never
// leaves them without a way back.
export default function ChatHeader({ options, collapsed, onCollapsedChange, start, end }: Props) {
  const { t } = useI18n();
  if (options.collapsible && collapsed) {
    return (
      <header className="chat-header collapsed">
        <button
          type="button"
          className="header-fold"
          onClick={() => onCollapsedChange(false)}
          title={t.header.expand}
          aria-label={t.header.expand}
          aria-expanded={false}
        >
          <ChevronDown size={14} />
        </button>
      </header>
    );
  }
  return (
    <header className="chat-header">
      {start}
      <div className="header-spacer" />
      {end}
      {options.collapsible && (
        <button
          type="button"
          className="header-fold"
          onClick={() => onCollapsedChange(true)}
          title={t.header.collapse}
          aria-label={t.header.collapse}
          aria-expanded={true}
        >
          <ChevronUp size={14} />
        </button>
      )}
    </header>
  );
}
