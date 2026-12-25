import type { ChatMessage, MessagePart } from "./eventReducer";

// Turn the message view model into a few compact lines for a tiny tile preview —
// "just enough to show something is happening here." Deliberately lossy: no
// Markdown/katex/mermaid (that stack is what makes tens of tiles heavy), tool /
// thinking parts collapse to a one-line chip. Pure → unit-tested.

export interface PreviewLine {
  role: "user" | "assistant";
  kind: "text" | "tool" | "thinking" | "notice";
  text: string;
}

/** The words the lines use for parts that carry none of their own. */
export interface PreviewMessages {
  thinking: string;
  page: (title: string) => string;
  untitledPage: string;
}

const english: PreviewMessages = {
  thinking: "thinking…",
  page: (title) => `page: ${title}`,
  untitledPage: "untitled",
};

function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function partToLine(p: MessagePart, maxChars: number, t: PreviewMessages): Omit<PreviewLine, "role"> | null {
  switch (p.type) {
    case "text": {
      const t = collapse(p.text);
      return t ? { kind: "text", text: truncate(t, maxChars) } : null;
    }
    case "thinking":
      return { kind: "thinking", text: t.thinking };
    case "tool":
      return { kind: "tool", text: p.call.name };
    case "notice":
      return { kind: "notice", text: truncate(collapse(p.text), maxChars) };
    case "surface":
      return { kind: "tool", text: truncate(t.page(p.surface.title || t.untitledPage), maxChars) };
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
  t: PreviewMessages = english,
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

/** The whole transcript as lines (oldest→newest), for a plain-text chat: text
 *  is kept as written, line breaks included, and nothing is cut. Tool, thinking
 *  and file parts are one short line each, as in the preview. */
export function linesFromMessages(messages: ChatMessage[], t: PreviewMessages = english): PreviewLine[] {
  const all: PreviewLine[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      const text = m.text.trim();
      if (text) all.push({ role: "user", kind: "text", text });
    } else if (m.role === "channel") {
      const last = m.deliveries[m.deliveries.length - 1];
      if (last) all.push({ role: "assistant", kind: "tool", text: last.channel });
    } else {
      for (const p of m.parts) {
        if (p.type === "text") {
          const text = p.text.trim();
          if (text) all.push({ role: "assistant", kind: "text", text });
          continue;
        }
        const line = partToLine(p, Number.MAX_SAFE_INTEGER, t);
        if (line) all.push({ role: "assistant", ...line });
      }
    }
  }
  return all;
}
