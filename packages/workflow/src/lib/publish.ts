// The publish composer's pre-flight. RFC CZ decision C7.
//
// WHY this is more than "type JSON and hit send": publishing to a channel is
// how an SDLC run actually starts, and every way it can silently fail to start
// one is invisible at the moment of sending. The message is accepted, a msg_id
// comes back, and nothing happens. Each check below is one of those.
//
// The failure shapes, in the order they bite:
//
//   the team's own    `./name` (RFC DV) can be written only from inside the
//                     team: by a walk, its own agents, schedules and webhooks.
//                     A publish from here is refused, and it is in no channel
//                     listing — so "not declared" would be the wrong thing to say.
//   not declared      the runtime refuses a channel with no declaration, so the
//                     publish itself errors — better to say so first.
//   scope=agent       a walk resolves a channel at the CHANNEL's declared
//                     scope, and refuses agent scope outright: "a starter reads
//                     on the WALK's behalf, not as one agent". The publish
//                     succeeds and the Starter never sees it.
//   hold              ChannelDef.Hold stores publishes and delivers none until
//                     released. Accepted, queued, inert.
//   hooks             the channel's own channel_publish hooks (RFC DK D6) see
//                     every message first: it is stored invisible and
//                     delivered only if they release it — possibly rewritten,
//                     possibly dropped, possibly held for a person.
//   a backlog         a per-message Starter fans out over what is ALREADY on
//                     the channel, not just the message being sent. Publishing
//                     one message to a channel holding forty starts a wave of
//                     forty-one, bounded only by fanout.max.
//   editing ≠ promoted  a publish reaches the PROMOTED version through its armed
//                     subscription. The graph on screen may not be it.
//
// Pure: no React, no network.

import type { ChannelInfo, PublishOutcome } from "../types";
import { localRef } from "./teamLocal";
import { en, type WorkflowMessages } from "../i18n/en";

export type IssueLevel = "block" | "warn";

export interface PublishIssue {
  level: IssueLevel;
  message: string;
}

export interface PreflightInput {
  channel: string;
  /** The channel's declaration, if the host could list it. */
  info?: ChannelInfo;
  /** True once the channel list has loaded — an absent `info` means "not
   *  declared" only when we actually looked. */
  channelsLoaded: boolean;
  /** The def_id the canvas has open. */
  loadedDefId?: string;
  /** The team's promoted pointer. */
  activeDefId?: string;
  payloadText: string;
}

export interface Preflight {
  issues: PublishIssue[];
  /** Parsed payload, present only when it parsed. */
  payload?: unknown;
  /** The scope to publish at, from the channel's own declaration. */
  scope?: string;
  canPublish: boolean;
}

/** Scopes a team workflow can actually read. Mirrors teamChannelIO.resolve. */
const WALK_READABLE = ["global", "tenant", "user"];

export function publishPreflight(input: PreflightInput, t: WorkflowMessages = en): Preflight {
  const m = t.publish;
  const issues: PublishIssue[] = [];
  const block = (message: string) => issues.push({ level: "block", message });
  const warn = (message: string) => issues.push({ level: "warn", message });

  if (!input.channel.trim()) {
    block(m.noChannel);
    return { issues, canPublish: false };
  }

  if (localRef(input.channel) !== undefined) {
    block(m.ownChannel(input.channel));
    return { issues, canPublish: false };
  }

  // ---- payload ----
  let payload: unknown;
  const text = input.payloadText.trim();
  if (!text) {
    block(m.enterPayload);
  } else {
    try {
      payload = JSON.parse(text);
    } catch (e) {
      block(m.invalidJson(e instanceof Error ? e.message : String(e)));
    }
  }

  // ---- the channel itself ----
  const info = input.info;
  if (input.channelsLoaded && !info) {
    block(m.undeclared(input.channel));
  }

  const scope = info?.scope;
  if (info) {
    if (scope && !WALK_READABLE.includes(scope)) {
      block(m.unreadableScope(input.channel, scope));
    } else if (!scope) {
      warn(m.noScope);
    }

    if (info.hold) {
      warn(m.held);
    }

    const hooks = info.hooks ?? [];
    if (hooks.length) {
      warn(m.hooked(hooks.length, hooks.join(", ")));
    }

    // message_count counts EVERYTHING stored, including messages a reader
    // cannot see yet (held, or awaiting the channel's hooks). The wave widens
    // over what a Starter can actually read, so only those count here.
    const hidden = (info.held_count ?? 0) + (info.awaiting_hooks_count ?? 0);
    const backlog = Math.max(0, (info.message_count ?? 0) - hidden);
    if (backlog > 0) {
      warn(m.backlog(backlog));
    }
  }

  // ---- which version will actually run ----
  if (input.loadedDefId && input.activeDefId && input.loadedDefId !== input.activeDefId) {
    warn(m.notPromoted(input.loadedDefId, input.activeDefId));
  }

  return {
    issues,
    payload,
    scope,
    canPublish: !issues.some((i) => i.level === "block"),
  };
}

/** What to tell the operator once a publish returns. "Published" is only true
 *  when the message is visible to readers now; a hold or a hooked channel
 *  STORES it without delivering it, and saying "published" there is the
 *  silent-failure shape this module exists to prevent. */
export function publishOutcomeMessage(outcome: PublishOutcome | void, t: WorkflowMessages = en): string {
  const m = t.publish;
  const r = outcome ?? {};
  const parts: string[] = [];
  if (r.awaiting_hooks) {
    parts.push(m.awaitingHooks);
  }
  if (r.held) parts.push(m.storedHeld);
  if (!parts.length) parts.push(m.published);
  const dropped = r.dropped_oldest ?? 0;
  if (dropped > 0) {
    parts.push(m.trimmed(dropped));
  }
  return parts.join(" ");
}
