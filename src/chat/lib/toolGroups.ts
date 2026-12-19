import type { MessagePart, ToolCall } from "./eventReducer";

/** One thing the reply renders: a part as it is, or a run of calls to the same
 *  tool. `index` is the (first) part's position, a stable key while the reply
 *  streams: a run only ever grows at its end. */
export type RenderItem =
  | { type: "part"; index: number; part: Exclude<MessagePart, { type: "tool" }> }
  | { type: "tools"; index: number; calls: ToolCall[] };

/** Fold each run of consecutive calls to one tool into a single item. Only
 *  blank text may stand between them (some models emit a line break between
 *  calls); anything the reader can see ends the run, so order is kept. */
export function groupToolCalls(parts: readonly MessagePart[]): RenderItem[] {
  const items: RenderItem[] = [];
  let run: { name: string; calls: ToolCall[] } | undefined;
  parts.forEach((part, index) => {
    if (part.type === "tool") {
      if (run?.name === part.call.name) {
        run.calls.push(part.call);
        return;
      }
      run = { name: part.call.name, calls: [part.call] };
      items.push({ type: "tools", index, calls: run.calls });
      return;
    }
    if (part.type === "text" && !part.text.trim()) return;
    run = undefined;
    items.push({ type: "part", index, part });
  });
  return items;
}

export interface ToolCounts {
  running: number;
  succeeded: number;
  failed: number;
}

export function countByStatus(calls: readonly ToolCall[]): ToolCounts {
  const counts: ToolCounts = { running: 0, succeeded: 0, failed: 0 };
  for (const call of calls) {
    if (call.isError || call.stopped) counts.failed++;
    else if (call.result === undefined) counts.running++;
    else counts.succeeded++;
  }
  return counts;
}
