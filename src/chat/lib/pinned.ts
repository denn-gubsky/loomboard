// The agent and settings a host pins on a chat. They win over the conversation
// record for as long as the host passes them, and they are never written back
// into the record: the record keeps what the user chose, so a host that stops
// pinning hands the chat back to the user's own settings.
import { isSet, type ChatConversation, type ConversationOverrides } from "../types";

export interface Pins {
  /** The agent to run. "" or undefined = not pinned. */
  agent?: string;
  /** Override keys the host fixes. A key with no set value ("" or undefined) is not pinned. */
  overrides?: ConversationOverrides;
}

/** The keys the host actually pins. */
export function pinnedKeys(overrides: ConversationOverrides | undefined): string[] {
  return overrides ? Object.keys(overrides).filter((k) => isSet(overrides[k])) : [];
}

/** The conversation the chat runs: the record with the host's pins over it. */
export function pinConversation(conversation: ChatConversation, pins: Pins): ChatConversation {
  const keys = pinnedKeys(pins.overrides);
  if (!pins.agent && keys.length === 0) return conversation;
  const config: ConversationOverrides = { ...conversation.config };
  for (const k of keys) config[k] = pins.overrides![k];
  return { ...conversation, baseAgent: pins.agent || conversation.baseAgent, config };
}

/** What a settings edit writes to the record. The panel edits the pinned view,
 *  so its result carries the host's values for the pinned keys; those go back
 *  to whatever the record held, and only the user's own keys change. */
export function unpinConfig(
  next: ConversationOverrides,
  record: ConversationOverrides,
  overrides: ConversationOverrides | undefined,
): ConversationOverrides {
  const out: ConversationOverrides = { ...next };
  for (const k of pinnedKeys(overrides)) {
    if (k in record) out[k] = record[k];
    else delete out[k];
  }
  return out;
}
