import { configure } from "@testing-library/react";
// jsdom shims for @xyflow/react.
//
// The library measures its viewport and transforms node positions, so it
// reaches for three browser APIs jsdom does not implement. Without these it
// throws on mount and every render test fails for a reason that has nothing
// to do with the component under test.
//
// These are deliberately minimal — enough to let the component tree mount and
// render, not enough to simulate real geometry. A test that depends on actual
// measured sizes would be testing jsdom, not us.

// setupFiles runs for EVERY test file, including the node-environment ones
// where none of these globals exist. Bail out rather than throwing on
// HTMLElement.
const hasDOM = typeof globalThis.HTMLElement !== "undefined";

// The canvas is a heavy tree, and the suite runs its files side by side. On a
// loaded machine a render that an awaited query waits for takes longer than
// Testing Library's 1 s, and the test fails on nothing it asserts. Give every
// `findBy…` and `waitFor` room; a query that is met returns at once. Under
// the 5 s a test gets, so a query that is never met still says what it missed.
if (hasDOM) configure({ asyncUtilTimeout: 4000 });

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (hasDOM) {
  globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

  globalThis.DOMMatrixReadOnly ??= class {
    m22 = 1;
    constructor(_transform?: string) {}
  } as unknown as typeof DOMMatrixReadOnly;

  // xyflow reads offsetWidth/offsetHeight to size the pane; jsdom reports 0
  // for everything, which makes it bail out of rendering entirely.
  for (const prop of ["offsetWidth", "offsetHeight"] as const) {
    if (!Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop)?.get) {
      Object.defineProperty(HTMLElement.prototype, prop, {
        configurable: true,
        value: prop === "offsetWidth" ? 800 : 600,
      });
    }
  }

  globalThis.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof globalThis.matchMedia;
}

// CodeMirror (the JSON view, RFC DX) measures text through Range geometry,
// which jsdom does not implement either. Empty geometry is enough for it to
// mount and edit; nothing here asserts on layout.
if (hasDOM && typeof Range !== "undefined") {
  const empty = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getClientRects ??= empty;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(0, 0, 0, 0);
}
