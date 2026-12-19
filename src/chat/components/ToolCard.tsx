import { useMemo, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Wrench,
  CheckCircle2,
  XCircle,
  Loader2,
} from "lucide-react";
import type { ToolCall } from "../lib/eventReducer";
import { refsInToolResult } from "../lib/docRefs";
import DocRef from "./DocRef";
import { useI18n } from "../i18n";

function formatInput(input: unknown): string {
  if (input == null) return "";
  if (typeof input === "string") return input;
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return String(input);
  }
}

// A Document tool result with each document and chunk id it names given the
// same preview / open controls as an agent's link. The text itself is
// unchanged: the controls sit after the ids.
function ResultText({ call, result }: { call: ToolCall; result: string }) {
  const refs = useMemo(
    () => (call.isError ? [] : refsInToolResult(call.name, call.input, result)),
    [call.isError, call.name, call.input, result],
  );
  if (refs.length === 0) return <>{result}</>;
  const out: ReactNode[] = [];
  let at = 0;
  refs.forEach((r, i) => {
    out.push(result.slice(at, r.start));
    out.push(
      <DocRef key={i} target={r.ref}>
        {result.slice(r.start, r.end)}
      </DocRef>,
    );
    at = r.end;
  });
  out.push(result.slice(at));
  return <>{out}</>;
}

// Collapsible tool invocation: name + status badge in the header, input and
// result revealed on expand. Pending while the result hasn't arrived.
export default function ToolCard({
  call,
  onToggle,
}: {
  call: ToolCall;
  /** Told the new state when the reader opens or closes the card. */
  onToggle?: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const result = call.result ?? (call.stopped ? t.notices.stopped : undefined);
  const pending = result === undefined;
  const failed = call.isError || call.stopped;
  const input = formatInput(call.input);

  return (
    <div className={failed ? "tool err" : "tool"}>
      <button
        className="tool-head"
        onClick={() => {
          setOpen(!open);
          onToggle?.(!open);
        }}
        type="button"
        aria-expanded={open}
      >
        <ChevronRight size={14} className="caret" />
        <Wrench size={14} />
        <span className="tool-name">{call.name}</span>
        {pending ? (
          <Loader2 size={14} className="spin status" />
        ) : failed ? (
          <XCircle size={14} className="status x" />
        ) : (
          <CheckCircle2 size={14} className="status ok" />
        )}
      </button>
      {open && (
        <div className="tool-body">
          {input && (
            <>
              <div className="tool-label">{t.tool.input}</div>
              <pre className="tool-pre">{input}</pre>
            </>
          )}
          {!pending && (
            <>
              <div className="tool-label">{t.tool.result}</div>
              <pre className={failed ? "tool-pre error" : "tool-pre"}>
                <ResultText call={call} result={result} />
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
