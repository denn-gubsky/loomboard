import { describe, expect, it, vi } from "vitest";
import type { StagedAttachment } from "./attachments";
import { inboxPutApiOf, keepOriginals, type InboxPutApi } from "./inboxUpload";

const pdf = (over: Partial<StagedAttachment> = {}): StagedAttachment => ({
  id: "a1",
  name: "report.pdf",
  size: 4,
  kind: "text",
  status: "ready",
  estTokens: 1,
  text: "page one",
  original: new Blob(["%PDF"], { type: "application/pdf" }),
  ...over,
});

describe("keepOriginals", () => {
  it("puts each original into the run's inbox and names it by attachment", async () => {
    const put = vi.fn(async (_run: string, name: string) => ({ ref: `volume:inbox:documents/${name}` }));
    const refs = await keepOriginals({ putInboxFile: put }, "r1", [pdf(), pdf({ id: "a2", name: "notes.txt", original: undefined })]);
    expect(refs).toEqual({ a1: "volume:inbox:documents/report.pdf" });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("r1", "report.pdf", expect.any(Blob), { contentType: "application/pdf" });
  });

  it("leaves out a file the runtime refuses, so its text still goes", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const api: InboxPutApi = { putInboxFile: async () => Promise.reject(Object.assign(new Error("too large"), { status: 413 })) };
    expect(await keepOriginals(api, "r1", [pdf()])).toEqual({});
    warn.mockRestore();
  });

  it("puts nothing with a client that cannot", async () => {
    expect(await keepOriginals(inboxPutApiOf({}), "r1", [pdf()])).toEqual({});
    expect(inboxPutApiOf({ putInboxFile: () => {} })).not.toBeNull();
  });
});
