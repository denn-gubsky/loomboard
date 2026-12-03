import { describe, expect, it } from "vitest";
import type { AuthzDecision, WhoamiResponse } from "@loomcycle/client";
import { ru } from "./ru";
import { uk } from "./uk";
import { connectionFacts, modeNote, outcomeNote } from "../lib/myAccess";
import { appRow } from "../lib/appClients";
import { agentSetupNotice } from "../bridge/ensureAgent";
import { bridgeBlockedBy } from "../bridge/status";

// The pure libs the views call word their text in the language they are
// given, and keep English when given none (their other callers and tests).

const me = { subject: "ann", tenant_id: "acme", restrictions: { rate: { per_minute: 5, burst: 2 } } } as unknown as WhoamiResponse;

describe("the views' pure libs in a language", () => {
  it("label the connection's facts", () => {
    const facts = connectionFacts(me, true, ru);
    expect(facts[0]).toEqual({ label: "Субъект", value: "ann" });
    expect(facts.find((f) => f.label === "Запуски")?.value).toBe("не больше 5 в минуту, 2 одновременно");
    expect(connectionFacts(me, true)[0].label).toBe("Subject");
  });

  it("say what the rule mode and an outcome mean", () => {
    expect(modeNote("enforce", uk)).toMatch(/^Правила доступу вирішують/);
    const noMatch = { outcome: "no_match", mode: "shadow" } as AuthzDecision;
    expect(outcomeNote(noMatch, ru)).toContain("в режиме shadow");
  });

  it("say whom an app signs in", () => {
    const entry = { source: "config", name: "web", redirect_uris: [], all_tenants: true } as unknown as Parameters<typeof appRow>[0];
    expect(appRow(entry, uk).serves).toBe("усіх орендарів");
    expect(appRow(entry).serves).toBe("every tenant");
  });

  it("word the side panel's notices", () => {
    expect(agentSetupNotice({ kind: "refused", code: "acl_denied" } as Parameters<typeof agentSetupNotice>[0], ru)).toContain(
      "ваши правила доступа",
    );
    expect(bridgeBlockedBy("strict", uk)).toMatch(/^інструменти браузера вимкнено/);
    expect(bridgeBlockedBy("permissive", uk)).toBeNull();
  });
});
