// The app is built by Vite, so it can hand the chat a hashed URL for the
// bundled pdf.js worker. The published chat package no longer does this itself:
// `?url` is a Vite convention other host bundlers cannot build.
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { setPdfWorkerSrc } from "../chat";

setPdfWorkerSrc(pdfWorkerUrl);
