// The legacy build: the modern one calls Math.sumPrecise, Uint8Array#toHex and
// the like unpolyfilled, which the desktop app's system WebView (any macOS
// WebKit, the distro's WebKitGTK) and older browsers may lack.
//
// pdf.js is imported lazily, on the first PDF: a host whose users never attach
// one never loads it, and a server render never evaluates it.
import mammoth from "mammoth/mammoth.browser.js";
import { isDocx, isPdf } from "./attachments";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let workerSrc: string | null = null;
let pdfjsReady: Promise<PdfJs> | null = null;

/** Tell the chat where the host serves pdf.js's worker
 *  (`pdfjs-dist/legacy/build/pdf.worker.min.mjs`, same version as the chat's
 *  pdfjs-dist), so PDF text is extracted off the main thread. Call it once at
 *  startup, before the first PDF attachment. Without it the chat still reads
 *  PDFs, with the worker code running on the main thread.
 *
 *  This replaces a Vite-only `?url` import, which other bundlers (Next.js
 *  Turbopack, webpack) cannot build. */
export function setPdfWorkerSrc(url: string): void {
  workerSrc = url;
}

function loadPdfJs(): Promise<PdfJs> {
  pdfjsReady ??= (async () => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    } else {
      // Importing the worker module sets globalThis.pdfjsWorker, which pdf.js
      // then runs in-thread. A plain module import, so every bundler builds it.
      await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
    }
    return pdfjs;
  })();
  // A failed load (a chunk the network dropped) is retried on the next PDF.
  pdfjsReady.catch(() => {
    pdfjsReady = null;
  });
  return pdfjsReady;
}

/** Extract plain text from a file: PDF (pdf.js), DOCX (mammoth), or anything
 *  else read as UTF-8 text. Throws on a corrupt/unreadable file. */
export async function extractText(file: File): Promise<string> {
  if (isPdf(file)) return extractPdf(file);
  if (isDocx(file)) return extractDocx(file);
  return (await file.text()).trim();
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await loadPdfJs();
  const data = await file.arrayBuffer();
  // pdf.js 5+ frees a document through its loading task; the document itself
  // has no destroy() any more.
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((it) => ("str" in it ? (it as { str: string }).str : ""))
          .join(" "),
      );
    }
    return pages.join("\n\n").trim();
  } finally {
    await task.destroy();
  }
}

async function extractDocx(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const { value } = await mammoth.extractRawText({ arrayBuffer });
  return value.trim();
}
