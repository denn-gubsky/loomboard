import { describe, expect, it } from "vitest";
import { pinConversation, pinnedKeys, unpinConfig } from "./pinned";
import type { ChatConversation } from "../types";

const record: ChatConversation = {
  id: "c1",
  title: "New chat",
  baseAgent: "chat/medium",
  config: { model: "user-pick", effort: "high" },
};

describe("pinConversation", () => {
  it("returns the record itself when the host pins nothing", () => {
    expect(pinConversation(record, {})).toBe(record);
    expect(pinConversation(record, { agent: "", overrides: { model: "" } })).toBe(record);
  });

  it("runs the host's agent over the record's", () => {
    expect(pinConversation(record, { agent: "support/bot" }).baseAgent).toBe("support/bot");
  });

  it("puts the host's keys over the user's and keeps the user's other keys", () => {
    const c = pinConversation(record, { overrides: { model: "host-model", tier: "fast" } });
    expect(c.config).toEqual({ model: "host-model", tier: "fast", effort: "high" });
  });

  it("keeps a meaningful zero the host pins", () => {
    const c = pinConversation(record, { overrides: { retry_attempts: 0 } });
    expect(c.config.retry_attempts).toBe(0);
  });

  it("leaves the record untouched", () => {
    pinConversation(record, { agent: "support/bot", overrides: { model: "host-model" } });
    expect(record.baseAgent).toBe("chat/medium");
    expect(record.config).toEqual({ model: "user-pick", effort: "high" });
  });
});

describe("pinnedKeys", () => {
  it("counts only keys with a set value", () => {
    expect(pinnedKeys({ model: "m", tier: "", effort: undefined, retry_attempts: 0 })).toEqual(["model", "retry_attempts"]);
  });
});

describe("unpinConfig", () => {
  it("writes the user's own edit and none of the host's values", () => {
    // The panel shows the pinned view; the user changed effort.
    const next = { model: "host-model", effort: "low" };
    expect(unpinConfig(next, record.config, { model: "host-model" })).toEqual({ model: "user-pick", effort: "low" });
  });

  it("drops a pinned key the record never had", () => {
    expect(unpinConfig({ tier: "fast", effort: "low" }, {}, { tier: "fast" })).toEqual({ effort: "low" });
  });
});
