// pdfjs-dist ships no types for the worker module; the chat imports it only for
// its side effect (it sets globalThis.pdfjsWorker).
declare module "pdfjs-dist/legacy/build/pdf.worker.min.mjs";
