// Public API of @loomboard/chat. Keep this surface small and intentional — it's
// the contract consumers depend on.
//
// Styles ship separately: `import "@loomboard/chat/styles.css"`.

export { default as Chat } from "./Chat";
export type { ChatProps } from "./Chat";
export { setPdfWorkerSrc } from "./lib/extract";

export type {
  ChatConversation,
  ConversationOverrides,
  /** @deprecated alias of ConversationOverrides */
  ConversationConfig,
} from "./types";
export { configIsCustom, sameConfig } from "./types";

// What `onOpenDocument` receives when the user opens a document an agent linked.
export type { DocumentOpenTarget } from "./hooks/useDocLinks";
export type { DocRefScope } from "./lib/docRefs";

export { createLoomcycleClient } from "./lib/createClient";
export type { Connection } from "./lib/createClient";

// The message view model + a transcript→messages fold, so a host can render a
// read-only transcript (e.g. a compact preview tile) over the exact same shapes
// <Chat> uses, without mounting a full chat or duplicating the reducer.
export { foldTranscript } from "./lib/eventReducer";
export type {
  ChatMessage,
  UserMessage,
  AssistantMessage,
  MessagePart,
  ToolCall,
  SurfaceItem,
} from "./lib/eventReducer";
