// Public API of @loomboard/chat. Keep this surface small and intentional — it's
// the contract consumers depend on.
//
// Styles ship separately: `import "@loomboard/chat/styles.css"`.

export { default as Chat } from "./Chat";
export type { ChatProps } from "./Chat";
export type { ChatHeaderOptions } from "./lib/header";

// Language: the shipped packs, their shape for a host that brings its own, and
// the provider for chat components used outside a <Chat>.
export { en, ru, uk, ChatLocaleProvider } from "./i18n";
export type { ChatMessages, ChatMessagesOverride } from "./i18n";
export { plural, type PluralForms } from "./i18n/plural";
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
  ChannelMessage,
} from "./lib/eventReducer";
export type { ChannelDelivery } from "./lib/channelDelivery";

// A run's live event stream folded into plain-text lines, read exactly as the
// chat reads it: the last few for a node or tile, or the whole conversation.
// What @loomboard/workflow/loomcycle takes as `lineFolder` and `chatFolder`.
export { runChatFolder, runLineFolder } from "./lib/runLines";
export type { RunLineFolder } from "./lib/runLines";
export type { PreviewLine, PreviewMessages } from "./lib/tilePreview";

// Workspace pages outside a chat (an app panel beside it). The frame holds the
// page's lease while mounted; `holdSurfaceLease` keeps a page leased without a
// frame (a pin). Both share one lease per page with every <Chat> on the page.
export { default as SurfaceFrame } from "./components/SurfaceFrame";
export type { SurfaceHost } from "./hooks/useSurfaceFrame";
export { canFrame } from "./hooks/useSurfaceFrame";
export { holdSurfaceLease } from "./lib/surfaceLeases";
export type { LeaseState, LeaseStatus } from "./lib/surfaceLeases";
