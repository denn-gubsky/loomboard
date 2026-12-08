import { describe, expect, it, vi } from "vitest";
import { LoomcycleError } from "@loomcycle/client";
import { createDocPreviewCache, excerpt, loadDocPreview, type DocumentCall } from "./docPreview";
import type { DocRef } from "./docRefs";

const DOC = "b4407b522dc11495d3de371311db17f0";
const ROOT = "9e1c3a7d2b5f4e6081a2c3d4e5f60718";
const CHUNK = "5d8e2f1a0b9c4d3e7f6a5b4c3d2e1f00";

const docRef: DocRef = { kind: "doc", id: DOC, scope: "tenant" };
const chunkRef: DocRef = { kind: "chunk", id: CHUNK, scope: "user" };

// A store with one document: its root and one section.
function store(): DocumentCall {
  return vi.fn(async ({ op, id }) => {
    if (op === "get_document" && id === DOC) {
      return { document_id: DOC, title: "Release plan", root_chunk_id: ROOT, type: "plan", tags: ["release"] };
    }
    if (op === "get_chunk" && id === ROOT) return { id: ROOT, document_id: DOC, title: "Release plan", body: "Ships in **March**." };
    if (op === "get_chunk" && id === CHUNK) {
      return { id: CHUNK, document_id: DOC, title: "Timeline", body: "Beta on 1 March.", type: "section", tags: ["dates"] };
    }
    throw new LoomcycleError("Unprocessable Entity", {
      status: 422,
      bodyText: JSON.stringify({ code: "tool_refused", error: `${op}: no such ${op === "get_chunk" ? "chunk" : "document"}: ${id}` }),
    });
  });
}

describe("excerpt", () => {
  it("keeps a short body whole", () => {
    expect(excerpt("  short body \n")).toEqual({ text: "short body", truncated: false });
  });

  it("cuts a long body back to the last whole word", () => {
    const { text, truncated } = excerpt("alpha beta gamma delta", 13);
    expect(truncated).toBe(true);
    expect(text).toBe("alpha beta");
  });
});

describe("loadDocPreview", () => {
  it("previews a document with its root chunk's body as the excerpt", async () => {
    const call = store();
    const res = await loadDocPreview(call, docRef);
    expect(res).toEqual({
      ok: true,
      preview: {
        documentId: DOC,
        scope: "tenant",
        title: "Release plan",
        type: "plan",
        tags: ["release"],
        excerpt: "Ships in **March**.",
        truncated: false,
      },
    });
    // Both reads in the link's own scope; in the tenant scope the first also
    // asks for the annotation, and with none written the root is read.
    expect(call).toHaveBeenCalledWith({ op: "get_document", id: DOC, scope: "tenant", with_summary: true });
    expect(call).toHaveBeenCalledWith({ op: "get_chunk", id: ROOT, scope: "tenant" });
  });

  it("previews a chunk with the title of the document that holds it", async () => {
    const res = await loadDocPreview(store(), chunkRef);
    expect(res).toEqual({
      ok: true,
      preview: {
        documentId: DOC,
        chunkId: CHUNK,
        scope: "user",
        title: "Timeline",
        documentTitle: "Release plan",
        type: "section",
        tags: ["dates"],
        excerpt: "Beta on 1 March.",
        truncated: false,
      },
    });
  });

  it("leaves out the document's title when the chunk is that document's root", async () => {
    const res = await loadDocPreview(store(), { kind: "chunk", id: ROOT, scope: "user" });
    expect(res.ok && res.preview.title).toBe("Release plan");
    expect(res.ok && res.preview.documentTitle).toBeUndefined();
  });

  it("reports an id the store does not hold as not found, with the runtime's reason", async () => {
    const res = await loadDocPreview(store(), { kind: "chunk", id: DOC, scope: "user" });
    expect(res).toEqual({ ok: false, notFound: true, reason: `get_chunk: no such chunk: ${DOC}` });
  });

  it("reports an access refusal as unavailable but not as missing", async () => {
    const call: DocumentCall = async () => {
      throw new LoomcycleError("Forbidden", { status: 403, code: "acl_denied", bodyText: JSON.stringify({ code: "acl_denied", action: "read", resource: "document" }) });
    };
    const res = await loadDocPreview(call, docRef);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.notFound).toBe(false);
      expect(res.reason).toMatch(/^Access denied/);
    }
  });

  it("still previews a document whose root chunk cannot be read", async () => {
    const call: DocumentCall = async ({ op }) => {
      if (op === "get_document") return { document_id: DOC, title: "Release plan", root_chunk_id: ROOT };
      throw new Error("boom");
    };
    const res = await loadDocPreview(call, docRef);
    expect(res.ok && res.preview.title).toBe("Release plan");
    expect(res.ok && res.preview.excerpt).toBe("");
  });
});

describe("loadDocPreview — a link that names the wrong scope", () => {
  // The store holds the document and its section in the tenant scope only,
  // as after a move from the user scope (a move keeps every id).
  function tenantStore(): DocumentCall {
    const inner = store();
    return vi.fn(async (input) => {
      if (input.scope !== "tenant") {
        throw new LoomcycleError("Unprocessable Entity", {
          status: 422,
          bodyText: JSON.stringify({ code: "tool_refused", error: `${input.op}: no such document: ${input.id}` }),
        });
      }
      return inner(input);
    });
  }

  it("finds a document the link places in the user scope in the tenant's, and says so", async () => {
    const res = await loadDocPreview(tenantStore(), { kind: "doc", id: DOC, scope: "user" });
    expect(res.ok && res.preview).toMatchObject({ documentId: DOC, scope: "tenant", title: "Release plan" });
  });

  it("finds a section the same way, with its document from the scope it was found in", async () => {
    const res = await loadDocPreview(tenantStore(), chunkRef);
    expect(res.ok && res.preview).toMatchObject({ documentId: DOC, chunkId: CHUNK, scope: "tenant", documentTitle: "Release plan" });
  });

  it("reports the link's own scope's answer when the target is in neither", async () => {
    const call = tenantStore();
    const res = await loadDocPreview(call, { kind: "doc", id: "missing", scope: "user" });
    expect(res).toEqual({ ok: false, notFound: true, reason: "get_document: no such document: missing" });
    // Never the agent scope: that is the agent's own, not the reader's.
    expect(call).not.toHaveBeenCalledWith(expect.objectContaining({ scope: "agent" }));
  });

  it("does not look elsewhere when the runtime refuses rather than finds nothing", async () => {
    const call = vi.fn<DocumentCall>(async () => {
      throw new LoomcycleError("Forbidden", { status: 403, code: "acl_denied", bodyText: JSON.stringify({ code: "acl_denied" }) });
    });
    await loadDocPreview(call, { kind: "doc", id: DOC, scope: "user" });
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("loadDocPreview — annotations", () => {
  // A tenant store where the document and the section carry annotations.
  function annotated(over: { docSummary?: unknown; chunkSummary?: unknown; documentSummary?: unknown } = {}): DocumentCall {
    return vi.fn(async ({ op, id }) => {
      if (op === "get_document" && id === DOC) {
        return {
          document_id: DOC,
          title: "Release plan",
          root_chunk_id: ROOT,
          ...("docSummary" in over
            ? { summary: over.docSummary }
            : { summary: { level: "document", brief: "When and how the release ships.", abstract: "The plan sets a March beta." } }),
        };
      }
      if (op === "get_chunk" && id === ROOT) return { id: ROOT, document_id: DOC, title: "Release plan", body: "Ships in **March**." };
      if (op === "get_chunk" && id === CHUNK) {
        return {
          id: CHUNK,
          document_id: DOC,
          title: "Timeline",
          body: "Beta on 1 March.",
          ...("chunkSummary" in over
            ? { summary: over.chunkSummary }
            : { summary: { level: "branch", brief: "The beta and GA dates.", abstract: "Beta opens on 1 March." } }),
          ...("documentSummary" in over
            ? { document_summary: over.documentSummary }
            : { document_summary: { brief: "When and how the release ships.", stale: true } }),
        };
      }
      throw new Error(`${op}: no such chunk: ${id}`);
    });
  }

  it("falls back to the plain read on a server that does not know with_summary", async () => {
    const inner = store();
    const call: DocumentCall = vi.fn(async (input) => {
      if (input.with_summary) {
        throw new LoomcycleError("Unprocessable Entity", {
          status: 422,
          bodyText: JSON.stringify({ code: "tool_refused", error: 'Document: unknown argument "with_summary" — nothing was done.' }),
        });
      }
      return inner(input);
    });
    const res = await loadDocPreview(call, docRef);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.preview.excerpt).toBe("Ships in **March**.");
      expect(res.preview.brief).toBeUndefined();
    }
  });

  it("reads a missing tenant document once there, without the plain retry", async () => {
    const call = store();
    const res = await loadDocPreview(call, { kind: "doc", id: "missing", scope: "tenant" });
    expect(res).toMatchObject({ ok: false, notFound: true });
    expect(call).toHaveBeenCalledWith({ op: "get_document", id: "missing", scope: "tenant", with_summary: true });
    expect(call).not.toHaveBeenCalledWith({ op: "get_document", id: "missing", scope: "tenant" });
  });

  it("asks for the annotation in the tenant scope only", async () => {
    const call = annotated();
    await loadDocPreview(call, docRef);
    expect(call).toHaveBeenCalledWith({ op: "get_document", id: DOC, scope: "tenant", with_summary: true });
    const userCall = store();
    await loadDocPreview(userCall, { kind: "doc", id: DOC, scope: "user" });
    expect(userCall).toHaveBeenCalledWith({ op: "get_document", id: DOC, scope: "user" });
  });

  it("leads a document with its brief and shows the abstract in place of the excerpt, with no second read", async () => {
    const call = annotated();
    const res = await loadDocPreview(call, docRef);
    expect(res.ok && res.preview).toMatchObject({
      brief: "When and how the release ships.",
      abstract: "The plan sets a March beta.",
      excerpt: "",
    });
    expect(res.ok && res.preview.stale).toBeUndefined();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("falls back to the excerpt when no annotation has been written", async () => {
    const res = await loadDocPreview(annotated({ docSummary: undefined }), docRef);
    expect(res.ok && res.preview.excerpt).toBe("Ships in **March**.");
    expect(res.ok && res.preview.brief).toBeUndefined();
    expect(res.ok && res.preview.abstract).toBeUndefined();
  });

  it("keeps a stale annotation, marked", async () => {
    const res = await loadDocPreview(
      annotated({ docSummary: { level: "document", brief: "Old brief.", abstract: "Old abstract.", stale: true } }),
      docRef,
    );
    expect(res.ok && res.preview).toMatchObject({ brief: "Old brief.", abstract: "Old abstract.", stale: true });
  });

  it("shows a chunk's own annotation, then its document's brief", async () => {
    const res = await loadDocPreview(annotated(), { kind: "chunk", id: CHUNK, scope: "tenant" });
    expect(res.ok && res.preview).toMatchObject({
      brief: "The beta and GA dates.",
      abstract: "Beta opens on 1 March.",
      excerpt: "Beta on 1 March.",
      documentBrief: "When and how the release ships.",
      documentBriefStale: true,
    });
  });

  it("does not show an ancestor's annotation as the chunk's own", async () => {
    const res = await loadDocPreview(
      annotated({ chunkSummary: { level: "branch", brief: "The whole schedule.", chunk_id: ROOT } }),
      { kind: "chunk", id: CHUNK, scope: "tenant" },
    );
    expect(res.ok && res.preview.brief).toBeUndefined();
    expect(res.ok && res.preview.excerpt).toBe("Beta on 1 March.");
    expect(res.ok && res.preview.documentBrief).toBe("When and how the release ships.");
  });

  it("ignores a summary with no brief", async () => {
    const res = await loadDocPreview(annotated({ docSummary: { level: "document", abstract: "x" } }), docRef);
    expect(res.ok && res.preview.abstract).toBeUndefined();
    expect(res.ok && res.preview.excerpt).toBe("Ships in **March**.");
  });
});

describe("createDocPreviewCache", () => {
  it("shares one fetch between concurrent loads of the same link", async () => {
    const call = store();
    const cache = createDocPreviewCache(call);
    const [a, b] = await Promise.all([cache.load(chunkRef), cache.load(chunkRef)]);
    expect(a).toBe(b);
    expect(call).toHaveBeenCalledTimes(2); // get_chunk + get_document, once
    expect(cache.peek(chunkRef)).toBe(a);
  });

  it("keeps a not-found answer but retries a transient failure", async () => {
    let up = false;
    const call: DocumentCall = async ({ op, id }) => {
      if (!up) throw new TypeError("Failed to fetch");
      if (op === "get_document" && id === DOC) return { document_id: DOC, title: "Release plan" };
      throw new Error(`${op}: no such chunk: ${id}`);
    };
    const cache = createDocPreviewCache(call);
    expect((await cache.load(docRef)).ok).toBe(false);
    expect(cache.peek(docRef)).toBeUndefined();
    up = true;
    expect((await cache.load(docRef)).ok).toBe(true);
    const missing = await cache.load(chunkRef);
    expect(missing).toMatchObject({ ok: false, notFound: true });
    expect(cache.peek(chunkRef)).toBe(missing);
  });
});
