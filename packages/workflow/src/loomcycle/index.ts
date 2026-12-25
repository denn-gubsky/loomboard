// @loomboard/workflow/loomcycle — the canvas's data layer bound to
// @loomcycle/client.
//
// The only entry of this package that imports the SDK, which is why the SDK is
// an OPTIONAL peer dependency: a host that binds WorkflowDataLayer itself
// never loads this file. The main entry must not import from this folder
// (see sdkFree.test.ts).

export { workflowDataLayer } from "./dataLayer";
export type { RunLineFolder, WorkflowDataLayerOptions, WorkflowDataMessages } from "./dataLayer";

// Following a walk without a canvas, and the SDK's run shapes as its rows.
export { watchWalk } from "./walkWatch";
export type { WatchTiming } from "./walkWatch";
export { belongsToWalk, rowFromAgent, rowFromEvent } from "./walkRows";

// The Document tool's reads behind the pickers.
export { getChunk, queryChunks, queryDocuments } from "./documents";
export type { BoardScope, ChunkDetail, ChunkRow, DocRow } from "./documents";
