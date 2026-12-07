import { describe, expect, it } from "vitest";
import {
  fetchInboxFile,
  formatSize,
  inboxApiOf,
  inboxFileFrom,
  parseInboxRef,
  runForInboxPath,
  saveName,
  type InboxApi,
} from "./inboxFiles";

describe("parseInboxRef", () => {
  it("reads the path of an inbox reference, folders included", () => {
    expect(parseInboxRef("volume:inbox:rendered/SCHOOL-REPORT.pdf")).toBe("rendered/SCHOOL-REPORT.pdf");
    expect(parseInboxRef("volume:inbox:web/example.com/logo.png")).toBe("web/example.com/logo.png");
    expect(parseInboxRef("volume:inbox:a.txt")).toBe("a.txt");
  });

  it("refuses every other address, and any path that could leave the inbox", () => {
    for (const ref of [
      "volume:default:report.pdf",
      "volume:inbox:",
      "volume:inbox:../secret",
      "volume:inbox:a/../b",
      "volume:inbox:a/./b",
      "volume:inbox:/abs",
      "volume:inbox:a//b",
      "volume:inbox:a/",
      "volume:inbox:.hidden",
      "volume:inbox:with space.pdf",
      "volume:inbox:a?b=1",
      "javascript:alert(1)",
      "https://example.com/volume:inbox:a.pdf",
    ]) {
      expect(parseInboxRef(ref), ref).toBeNull();
    }
  });
});

describe("inboxFileFrom", () => {
  it("reads a capture of the inbox, with what it reports", () => {
    expect(
      inboxFileFrom({ ref: "volume:inbox:rendered/a.pdf", media_type: "application/pdf", size: 38013, origin: "render", run_id: "r1" }),
    ).toEqual({ path: "rendered/a.pdf", runId: "r1", mediaType: "application/pdf", size: 38013, origin: "render" });
  });

  it("leaves out a capture that is not in the inbox, or has no reference", () => {
    expect(inboxFileFrom({ ref: "volume:default:a.pdf" })).toBeNull();
    expect(inboxFileFrom({})).toBeNull();
    expect(inboxFileFrom(undefined)).toBeNull();
  });
});

describe("runForInboxPath", () => {
  const files = [
    { path: "rendered/a.pdf", runId: "r1" },
    { path: "rendered/b.pdf", runId: "r1" },
    { path: "rendered/a.pdf", runId: "r2" },
  ];

  it("names the run of the newest file at that path", () => {
    expect(runForInboxPath(files, "rendered/a.pdf", "r9")).toBe("r2");
    expect(runForInboxPath(files, "rendered/b.pdf", "r9")).toBe("r1");
  });

  it("falls back to the chat's run for a path no capture names", () => {
    expect(runForInboxPath(files, "other.pdf", "r9")).toBe("r9");
    expect(runForInboxPath(files, "other.pdf", undefined)).toBeUndefined();
  });
});

describe("saveName", () => {
  it("keeps the last segment, without control characters or a leading dot", () => {
    expect(saveName("report.pdf", "x")).toBe("report.pdf");
    expect(saveName("../../etc/passwd", "x")).toBe("passwd");
    expect(saveName("a\\b\\c.txt", "x")).toBe("c.txt");
    expect(saveName("bad\u0000\u001fname.pdf", "x")).toBe("badname.pdf");
    expect(saveName(".bashrc", "x")).toBe("bashrc");
  });

  it("uses the fallback when nothing usable is left", () => {
    expect(saveName("", "a.pdf")).toBe("a.pdf");
    expect(saveName(undefined, "a.pdf")).toBe("a.pdf");
    expect(saveName("dir/", "a.pdf")).toBe("a.pdf");
  });
});

describe("formatSize", () => {
  it("says a size in bytes, KB or MB", () => {
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(38013)).toBe("37 KB");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("fetchInboxFile", () => {
  const api = (impl: InboxApi["downloadRunInboxFile"]): InboxApi => ({ downloadRunInboxFile: impl });

  it("asks for the file of that run, and returns it under the server's name", async () => {
    const calls: [string, string][] = [];
    const r = await fetchInboxFile(
      api(async (run, path) => {
        calls.push([run, path]);
        return { bytes: new Uint8Array([37, 80, 68, 70]), contentType: "application/pdf", filename: "Report.pdf" };
      }),
      "r1",
      "rendered/a.pdf",
    );
    expect(calls).toEqual([["r1", "rendered/a.pdf"]]);
    expect(r.ok && r.name).toBe("Report.pdf");
    expect(r.ok && r.blob.type).toBe("application/pdf");
    expect(r.ok && r.blob.size).toBe(4);
  });

  it("falls back to the path's name when the server gives none", async () => {
    const r = await fetchInboxFile(api(async () => ({ bytes: new Uint8Array(), contentType: "", filename: "" })), "r1", "rendered/a.pdf");
    expect(r.ok && r.name).toBe("a.pdf");
    expect(r.ok && r.blob.type).toBe("application/octet-stream");
  });

  it("says a file is gone on a 404 (the run ended), and failed otherwise", async () => {
    const notFound = Object.assign(new Error("not found"), { status: 404 });
    const boom = Object.assign(new Error("boom"), { status: 500 });
    expect(await fetchInboxFile(api(async () => Promise.reject(notFound)), "r1", "a.pdf")).toEqual({ ok: false, reason: "gone" });
    expect(await fetchInboxFile(api(async () => Promise.reject(boom)), "r1", "a.pdf")).toEqual({ ok: false, reason: "failed" });
  });
});

describe("inboxApiOf", () => {
  it("finds the download call, and nothing on a client without it", () => {
    expect(inboxApiOf({ downloadRunInboxFile: () => {} })).not.toBeNull();
    expect(inboxApiOf({})).toBeNull();
    expect(inboxApiOf(null)).toBeNull();
  });
});
