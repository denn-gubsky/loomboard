import type { ChatMessage, MessagePart } from "../chat";
import { en, type AppMessages } from "../i18n/en";

// Turn the message view model into a few compact lines for a tiny tile preview —
// "just enough to show something is happening here." Deliberately lossy: no
// Markdown/katex/mermaid (that stack is what makes tens of tiles heavy), tool /
// thinking parts collapse to a one-line chip. Pure → unit-tested.

export interface PreviewLine {
  role: "user" | "assistant";
  kind: "text" | "tool" | "thinking" | "notice";
  text: string;
}

function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function partToLine(p: MessagePart, maxChars: number, t: AppMessages): Omit<PreviewLine, "role"> | null {
  switch (p.type) {
    case "text": {
      const t = collapse(p.text);
      return t ? { kind: "text", text: truncate(t, maxChars) } : null;
    }
    case "thinking":
      return { kind: "thinking", text: t.tiles.thinking };
    case "tool":
      return { kind: "tool", text: p.call.name };
    case "notice":
      return { kind: "notice", text: truncate(collapse(p.text), maxChars) };
    case "surface":
      return { kind: "tool", text: truncate(t.tiles.page(p.surface.title || t.tiles.untitledPage), maxChars) };
    case "file":
      return { kind: "tool", text: truncate(p.file.path.split("/").pop() || p.file.path, maxChars) };
  }
}

/** The last `maxLines` meaningful lines across the transcript (oldest→newest),
 *  each truncated to `maxChars`. User turns are one line; each assistant part is
 *  its own line so an in-progress "…thinking → tool → text" reads in order. */
export function previewFromMessages(
  messages: ChatMessage[],
  maxLines = 3,
  maxChars = 140,
  t: AppMessages = en,
): PreviewLine[] {
  const all: PreviewLine[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      const t = collapse(m.text);
      if (t) all.push({ role: "user", kind: "text", text: truncate(t, maxChars) });
    } else if (m.role === "channel") {
      // One muted line per row, naming the channel as a tool line names the tool.
      const last = m.deliveries[m.deliveries.length - 1];
      if (last) all.push({ role: "assistant", kind: "tool", text: truncate(last.channel, maxChars) });
    } else {
      for (const p of m.parts) {
        const line = partToLine(p, maxChars, t);
        if (line) all.push({ role: "assistant", ...line });
      }
    }
  }
  return all.slice(-maxLines);
}
