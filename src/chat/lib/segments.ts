import type { ImageMediaType, PromptContent, PromptSegment, RunInputContent } from "@loomcycle/client";
import type { StagedAttachment } from "./attachments";
import { parseInboxRef } from "./inboxFiles";

// A chat turn from the operator. The operator is the authenticated, first-party
// caller, so their typed message is trusted-text (same trust level as a steer
// message), not an untrusted block.
function trustedText(text: string): RunInputContent {
  return { type: "trusted-text", text };
}

// Extracted file text is attacker-influenceable, so it rides as an
// untrusted-block which the loop fences (<untrusted>…</untrusted>) against
// prompt injection. "untrusted" is the generic allowed kind; the filename goes
// in the body.
function fileBlock(name: string, text: string): RunInputContent {
  return { type: "untrusted-block", kind: "untrusted", text: `File: ${name}\n\n${text}` };
}

function imageBlock(mediaType: ImageMediaType, data: string): PromptContent {
  return { type: "image", media_type: mediaType, data };
}

/** The simple text-only turn (no attachments). */
export function userSegment(text: string): PromptSegment {
  return { role: "user", content: [trustedText(text)] };
}

/** Build the user segment(s) for a turn with attachments: each ready image as
 *  an image block, each ready text file as a fenced untrusted-block, then the
 *  user's typed message. Returns [] if there's nothing to send. */
export function buildUserSegments(
  text: string,
  attachments: StagedAttachment[],
): PromptSegment[] {
  const content: PromptContent[] = [];
  for (const a of attachments) {
    if (a.status !== "ready") continue;
    if (a.kind === "image" && a.data && a.mediaType) {
      content.push(imageBlock(a.mediaType, a.data));
    } else if (a.kind === "text" && a.text) {
      content.push(fileBlock(a.name, a.text));
    }
  }
  const trimmed = text.trim();
  if (trimmed) content.push(trustedText(trimmed));
  return content.length ? [{ role: "user", content }] : [];
}

/** The turn as input for a run that is still live (`sendRunInput`): the text
 *  alone, or the same blocks a new run would get when files ride with it. A
 *  file whose original was put into the run's inbox (`inboxRefs`, by
 *  attachment id) is followed by a line naming it there, so the agent can read
 *  what its text lost (pictures, layout) with the File tool. Null when it
 *  carries an image, which run input refuses: only a new run takes one.
 *  Assumes a runtime with RFC HE content blocks (1.17x on); an older one
 *  refuses the blocks with a 422, which the caller reports. */
export function runInputOf(
  text: string,
  attachments: StagedAttachment[],
  inboxRefs: Readonly<Record<string, string>> = {},
): string | RunInputContent[] | null {
  const ready = attachments.filter((a) => a.status === "ready");
  if (ready.length === 0) return text.trim();
  if (ready.some((a) => a.kind === "image")) return null;
  const blocks: RunInputContent[] = [];
  for (const a of ready) {
    if (!a.text) continue;
    blocks.push(fileBlock(a.name, a.text));
    // Trusted text, so it names the file only by the runtime's own reference,
    // and only one of the strict inbox shape: the file's name came from
    // outside and stays inside the fenced block above.
    const ref = inboxRefs[a.id];
    if (ref && parseInboxRef(ref)) {
      blocks.push(trustedText(`The original of the file above is in your run inbox as ${ref}; read it with the File tool.`));
    }
  }
  const trimmed = text.trim();
  if (trimmed) blocks.push(trustedText(trimmed));
  return blocks.length ? blocks : null;
}
