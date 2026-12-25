import { describe, expect, it, vi } from "vitest";
import type { LoomcycleClient } from "@loomcycle/client";
import { workflowDataLayer } from "@loomboard/workflow/loomcycle";
import { runChatFolder, runLineFolder } from "../../chat";

// The canvas package's binding with the chat package's folders, as CanvasArea
// puts them together: neither package can test the pair, since neither depends
// on the other.
describe("the canvas's data layer with the chat's folders", () => {
  it("reads a member run as the chat does: cut for its node, whole for its chat", async () => {
    const text = "one\ntwo " + "y".repeat(200);
    const streamRunByID = vi.fn(async function* () {
      yield { type: "agent", run_id: "m1", session_id: "s1" };
      yield { type: "text", text: text.slice(0, 5) };
      yield { type: "text", text: text.slice(5) };
    });
    const layer = workflowDataLayer({ streamRunByID } as unknown as LoomcycleClient, {
      lineFolder: runLineFolder,
      chatFolder: runChatFolder,
    });
    const node: unknown[] = [];
    const chat: unknown[] = [];
    layer.watchRunLines!("m1", (lines) => node.push(lines));
    layer.watchRunChat!("m1", (lines) => chat.push(lines));
    await vi.waitFor(() => expect(node.length && chat.length).toBeGreaterThan(0));
    expect(node).toEqual([[{ role: "assistant", kind: "text", text: `one two ${"y".repeat(131)}…` }]]);
    expect(chat).toEqual([[{ role: "assistant", kind: "text", text }]]);
  });
});
