import type { Conversation } from "../state/conversations";
import type { HistoryChat, HistoryChatStatus } from "./historyTypes";
import { en, type AppMessages } from "../i18n/en";

// The titles a chat carries until it gets its own. They are stored as written
// here, in English, because the chat compares "New chat" to know when to name
// a conversation from its first message; only the display translates them.
const PLACEHOLDER_TITLES = { "New chat": "newChat", Chat: "chat", "Untitled chat": "untitled" } as const;

/** A chat's title as shown: a placeholder title in the app's language, any
 *  other title as it is. */
export function displayTitle(title: string, t: AppMessages = en): string {
  const key = PLACEHOLDER_TITLES[title as keyof typeof PLACEHOLDER_TITLES];
  return key ? t.chats[key] : title;
}

// Merge the server-side History chat list with the local conversation store into
// one display list for the left panel. Rules:
//  - a server session is the authority for a SENT chat (title/summary/status);
//    a matching local conversation (by sessionId) supplies the agent/config used
//    to CONTINUE it.
//  - a local conversation with no sessionId is an unsent DRAFT → its own row.
//  - a local SENT chat missing from the loaded server page (just created, or
//    beyond the page) is still shown from local data, so the active chat never
//    vanishes while History is loading.
// Pure → unit-tested.

export interface DisplayChat {
  /** Stable React key. sessionId when sent, else the local draft id. */
  key: string;
  sessionId?: string;
  /** Local Conversation id, when we have one (for select + config on continue). */
  localId?: string;
  title: string;
  /** Agent name — drives identity (icon/color) and the fallback label. */
  agent: string;
  summary?: string;
  status?: HistoryChatStatus;
  pinned: boolean;
  /** Soft-hidden on the server. Shown only in the Archived view; restorable. */
  archived: boolean;
  runCount: number;
  /** ms since epoch, for sort. */
  lastActivity: number;
  source: "server" | "draft";
}

function ms(iso: string | undefined, fallback: number): number {
  if (!iso) return fallback;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? fallback : t;
}

// loomcycle's own service agents create sessions that are runtime bookkeeping,
// not conversations — memory extraction/consolidation, sandbox exec. The server
// History list hides `internal: true` agents by default, but sessions from
// before an agent was marked internal (or an instance that didn't) leak through,
// so we also guard here. Keep this to the exact known service agents so a user's
// legitimately-named chat is never hidden.
const INTERNAL_AGENTS = new Set([
  "memory/extractor",
  "memory/consolidator",
  "dev/exec",
]);

export function isInternalAgent(agent: string): boolean {
  return INTERNAL_AGENTS.has(agent);
}

// Conversational agents live under the `chat/*` path — loomcycle's chat bundle
// ships chat/medium, chat/local, chat/local-small — and a per-conversation fork
// keeps the prefix (`chat/medium__lb-1a2b`). Every OTHER agent that gets a
// session (team members, board-spawned agents, tool runners) is real work, but
// it isn't a chat the user started here, so the list shows only `chat/*` unless
// "All agents" is ticked.
// An empty agent is a fresh local draft that hasn't picked one yet: keep it
// visible, or a just-created New Chat row would disappear as you look at it.
export function isChatAgent(agent: string): boolean {
  return agent === "" || agent.startsWith("chat/");
}

export function mergeChats(
  sessions: HistoryChat[],
  locals: Conversation[],
): DisplayChat[] {
  const localBySession = new Map<string, Conversation>();
  for (const c of locals) if (c.sessionId) localBySession.set(c.sessionId, c);
  // Every session id the server told us about — so a local record can't emit a
  // duplicate row for a chat the server already listed (incl. an archived one).
  const known = new Set(sessions.map((s) => s.session_id));

  const out: DisplayChat[] = [];

  // Archived rows are kept (flagged) so the Archived view can list + restore
  // them; the default view filters them out at the call site. The server only
  // returns archived rows when asked (include_archived), so normally there are
  // none here anyway.
  for (const s of sessions) {
    if (isInternalAgent(s.agent)) continue; // runtime bookkeeping, not a chat
    const local = localBySession.get(s.session_id);
    out.push({
      key: s.session_id,
      sessionId: s.session_id,
      localId: local?.id,
      title: s.title || local?.title || "Untitled chat",
      agent: local?.baseAgent || s.agent || "",
      summary: s.summary,
      status: s.status,
      pinned: Boolean(s.pinned),
      archived: Boolean(s.archived),
      runCount: s.run_count,
      lastActivity: ms(s.last_activity, ms(s.created_at, 0)),
      source: "server",
    });
  }

  for (const c of locals) {
    if (c.sessionId && known.has(c.sessionId)) continue; // already emitted
    out.push({
      key: c.sessionId ?? c.id,
      sessionId: c.sessionId,
      localId: c.id,
      title: c.title || "New chat",
      agent: c.baseAgent || "",
      pinned: false,
      archived: false,
      runCount: 0,
      lastActivity: c.updatedAt,
      source: c.sessionId ? "server" : "draft",
    });
  }

  out.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.lastActivity - a.lastActivity;
  });
  return out;
}
