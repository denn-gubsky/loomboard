import { describe, it, expect } from "vitest";
import type { Conversation } from "../state/conversations";
import type { HistoryChat } from "./historyTypes";
import { isChatAgent, mergeChats } from "./chatIndex";

function chat(p: Partial<HistoryChat> & { session_id: string }): HistoryChat {
  return {
    agent: "assistant",
    created_at: "2026-07-14T00:00:00Z",
    last_activity: "2026-07-14T00:00:00Z",
    run_count: 1,
    input_tokens: 0,
    output_tokens: 0,
    cost: 0,
    ...p,
  };
}
function local(p: Partial<Conversation> & { id: string }): Conversation {
  return {
    title: "New chat",
    baseAgent: "",
    config: {},
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}

describe("mergeChats", () => {
  it("uses the server session as the authority and joins the local agent/config by sessionId", () => {
    const s = chat({ session_id: "s1", title: "Server title", summary: "sum", status: "completed" });
    const l = local({ id: "l1", sessionId: "s1", baseAgent: "researcher", title: "stale local" });
    const [row] = mergeChats([s], [l]);
    expect(row).toMatchObject({
      key: "s1",
      sessionId: "s1",
      localId: "l1",
      title: "Server title", // server wins over local
      agent: "researcher", // agent/identity from local
      summary: "sum",
      status: "completed",
      source: "server",
    });
  });

  it("shows a server-only chat (started elsewhere) with no localId", () => {
    const [row] = mergeChats([chat({ session_id: "s1", title: "Elsewhere", agent: "planner" })], []);
    expect(row).toMatchObject({ sessionId: "s1", localId: undefined, agent: "planner", source: "server" });
  });

  it("shows an unsent local draft as its own row", () => {
    const [row] = mergeChats([], [local({ id: "d1", title: "Draft", baseAgent: "coder" })]);
    expect(row).toMatchObject({ key: "d1", localId: "d1", sessionId: undefined, source: "draft", title: "Draft" });
  });

  it("keeps a local sent chat that isn't in the loaded server page", () => {
    const l = local({ id: "l1", sessionId: "s9", title: "Just created", updatedAt: 5 });
    const [row] = mergeChats([], [l]);
    expect(row).toMatchObject({ sessionId: "s9", localId: "l1", source: "server", title: "Just created" });
  });

  it("keeps an archived session flagged (for the Archived view) without duplicating it from a local record", () => {
    const s = chat({ session_id: "s1", archived: true, title: "Archived" });
    const l = local({ id: "l1", sessionId: "s1", title: "archived-local" });
    const rows = mergeChats([s], [l]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sessionId: "s1", archived: true, localId: "l1" });
  });

  it("sorts pinned first, then most-recent", () => {
    const rows = mergeChats(
      [
        chat({ session_id: "old", last_activity: "2026-07-10T00:00:00Z" }),
        chat({ session_id: "new", last_activity: "2026-07-14T00:00:00Z" }),
        chat({ session_id: "pin", last_activity: "2026-07-01T00:00:00Z", pinned: true }),
      ],
      [],
    );
    expect(rows.map((r) => r.key)).toEqual(["pin", "new", "old"]);
  });

  it("hides sessions served by loomcycle's internal service agents", () => {
    const rows = mergeChats(
      [
        chat({ session_id: "real", agent: "chat/medium" }),
        chat({ session_id: "svc1", agent: "memory/extractor" }),
        chat({ session_id: "svc2", agent: "memory/consolidator" }),
        chat({ session_id: "svc3", agent: "dev/exec" }),
      ],
      [],
    );
    expect(rows.map((r) => r.key)).toEqual(["real"]);
  });
});

describe("isChatAgent", () => {
  it("accepts a chat/* agent, a per-conversation fork of one, and an unpicked draft", () => {
    expect(isChatAgent("chat/medium")).toBe(true);
    expect(isChatAgent("chat/local-small")).toBe(true);
    expect(isChatAgent("chat/medium__lb-1a2b3c4d")).toBe(true);
    expect(isChatAgent("")).toBe(true); // fresh draft, no agent picked yet
  });

  it("rejects an agent outside the chat/ namespace", () => {
    expect(isChatAgent("researcher")).toBe(false);
    expect(isChatAgent("team/orchestrator")).toBe(false);
    expect(isChatAgent("dev/exec")).toBe(false);
    expect(isChatAgent("mychat/thing")).toBe(false); // the prefix must be the path root
  });
});

describe("displayTitle", () => {
  it("shows a placeholder title in the app's language and keeps a real one", async () => {
    const { displayTitle } = await import("./chatIndex");
    const { ru } = await import("../i18n/ru");
    expect(displayTitle("New chat", ru)).toBe("Новый чат");
    expect(displayTitle("Untitled chat", ru)).toBe("Чат без названия");
    expect(displayTitle("Quarterly plan", ru)).toBe("Quarterly plan");
    expect(displayTitle("New chat")).toBe("New chat");
  });
});
