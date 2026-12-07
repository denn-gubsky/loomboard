// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InboxFileCard from "./InboxFileCard";
import { InboxHostContext, type InboxHost } from "../hooks/useInboxDownload";
import type { InboxFile } from "../lib/inboxFiles";

const pdf: InboxFile = { path: "rendered/Report.pdf", runId: "r1", mediaType: "application/pdf", size: 38013, origin: "render" };

function fakeClient(impl?: (run: string, path: string) => Promise<unknown>) {
  const download = vi.fn(
    impl ??
      (async () => ({ bytes: new Uint8Array([1, 2, 3]), contentType: "application/pdf", filename: "Report.pdf" })),
  );
  return { client: { downloadRunInboxFile: download }, download };
}

function withHost(host: InboxHost, node: ReactNode) {
  return render(<InboxHostContext.Provider value={host}>{node}</InboxHostContext.Provider>);
}

let saved: { href: string; download: string }[];
beforeEach(() => {
  saved = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ href: this.getAttribute("href") ?? "", download: this.download });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const click = (el: HTMLElement) =>
  act(async () => {
    fireEvent.click(el);
  });

describe("InboxFileCard", () => {
  it("names the file with its type and size, and downloads it from its own run", async () => {
    const { client, download } = fakeClient();
    withHost({ client, files: [pdf] }, <InboxFileCard file={pdf} />);
    expect(screen.getByText("Report.pdf")).toBeTruthy();
    expect(screen.getByText("application/pdf · 37 KB")).toBeTruthy();
    await click(screen.getByRole("button", { name: /Download/ }));
    expect(download).toHaveBeenCalledWith("r1", "rendered/Report.pdf");
    expect(saved).toEqual([{ href: "blob:x", download: "Report.pdf" }]);
  });

  it("says the file is gone once its run has ended", async () => {
    const { client } = fakeClient(() => Promise.reject(Object.assign(new Error("nf"), { status: 404 })));
    withHost({ client, files: [pdf] }, <InboxFileCard file={pdf} />);
    await click(screen.getByRole("button", { name: /Download/ }));
    expect(screen.getByRole("status").textContent).toMatch(/deleted when the run ends/);
    expect(saved).toEqual([]);
  });

  it("offers no download outside a chat, or with a client that cannot", () => {
    render(<InboxFileCard file={pdf} />);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    withHost({ client: {}, files: [pdf] }, <InboxFileCard file={pdf} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
