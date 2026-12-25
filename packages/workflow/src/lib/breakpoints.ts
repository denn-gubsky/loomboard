import type { CanvasModel, CanvasNode } from "./model";
import type { PauseAnswer, PauseCap, PausePrompt, WalkPause } from "../types";

// Stops: where a person wants a walk to wait for them (RFC CZ C6).
//
// A stop is an argument of one WALK, never part of the team: debugging a team
// must not change what the team is. So nothing here touches the model. The
// canvas keeps the armed set in the session, sends it with a start, and
// replaces it on a live walk.
//
// The rules mirror loomcycle's (internal/teamrun/breakpoint.go), so a toggle
// is offered only where the runtime would accept it.
//
// Pure: no React, no network, no SDK.

/** `before_dispatch`: the walk waits before the state starts its wave.
 *  `review`: each run the state starts is held, once it has an answer, for a
 *  person's verdict. */
export type BreakPhase = "before_dispatch" | "review";

const isPhase = (s: string): s is BreakPhase => s === "before_dispatch" || s === "review";

/** Always with the phase, as the runtime echoes it: the bare form is accepted
 *  on the wire, but two spellings of one stop would not compare equal. */
export function breakSpec(state: string, phase: BreakPhase): string {
  return `${state}:${phase}`;
}

/** The phase is what follows the LAST colon, because a state id may contain
 *  colons. No colon at all is the pause. */
export function parseBreakSpec(spec: string): { state: string; phase: BreakPhase } | null {
  const at = spec.lastIndexOf(":");
  const state = at < 0 ? spec : spec.slice(0, at);
  const phase = at < 0 ? "before_dispatch" : spec.slice(at + 1);
  return state.trim() && isPhase(phase) ? { state, phase } : null;
}

/** Which stops a node can carry. A walk can wait before a starter's wave and,
 *  since loomcycle 1.192, before an agent or parallel state starts its members
 *  (an older runtime refuses that stop, and the canvas shows its refusal). A
 *  consolidator judges the work and starts none, and its answer is the walk's
 *  verdict, not work to review; the other kinds start no run. */
export function armablePhases(node: CanvasNode): BreakPhase[] {
  if (node.opaque || !node.id.trim()) return [];
  return node.kind === "starter" || node.kind === "agent" || node.kind === "parallel" ? ["before_dispatch", "review"] : [];
}

function canonical(armed: readonly string[]): string[] {
  const specs = armed.flatMap((s) => {
    const p = parseBreakSpec(s);
    return p ? [breakSpec(p.state, p.phase)] : [];
  });
  return [...new Set(specs)].sort();
}

export function isArmed(armed: readonly string[], state: string, phase: BreakPhase): boolean {
  return canonical(armed).includes(breakSpec(state, phase));
}

/** The whole next set, because that is what the runtime takes. */
export function toggleArmed(armed: readonly string[], state: string, phase: BreakPhase): string[] {
  const spec = breakSpec(state, phase);
  const now = canonical(armed);
  return now.includes(spec) ? now.filter((s) => s !== spec) : canonical([...now, spec]);
}

/** Without the stops this graph cannot carry. The runtime refuses a WHOLE
 *  start for one stop on a state that is gone, and a state can be deleted,
 *  renamed or change its kind after it was armed. */
export function pruneArmed(armed: readonly string[], model: CanvasModel): string[] {
  const able = new Set(model.nodes.flatMap((n) => armablePhases(n).map((p) => breakSpec(n.id, p))));
  return canonical(armed).filter((s) => able.has(s));
}

// ---- the pause, as data (loomcycle 1.192) ----

/** `walk_pause` of an interrupt, as far as a breakpoint uses it. Structural,
 *  so the package needs no SDK: a host passes the interrupt's field as it is. */
export interface WalkPauseData {
  type: string;
  state: string;
  wave_id?: string;
  wave_size?: number;
  pending?: number;
  prompts?: { index: number; agent: string; message?: string; truncated?: boolean }[];
  /** A used-up limit: the refused entry or take, the limit, the transition. */
  count?: number;
  max_iterations?: number;
  max_takes?: number;
  transition?: string;
  to?: string;
  reroute_to?: readonly string[];
  answers?: readonly string[];
}

const isAction = (a: string): a is PauseAnswer["action"] => a === "continue" || a === "release" || a === "reroute" || a === "abort";

function capOf(data: WalkPauseData): PauseCap | undefined {
  const kind = data.type === "iteration_cap" ? "iteration" : data.type === "transition_cap" ? "transition" : undefined;
  if (!kind) return undefined;
  const limit = kind === "iteration" ? data.max_iterations : data.max_takes;
  return {
    kind,
    ...(data.count === undefined ? {} : { count: data.count }),
    ...(limit === undefined ? {} : { limit }),
    ...(kind === "transition" && data.transition ? { on: data.transition } : {}),
    ...(kind === "transition" && data.to ? { to: data.to } : {}),
    rerouteTo: [...(data.reroute_to ?? [])],
  };
}

/** A pause, from the data the walk's question carries: a breakpoint, or a
 *  used-up loop limit (`cap`). undefined for a type this canvas does not know.
 *
 *  `typed` marks it as one the runtime takes an action for: a host answers it
 *  with `pauseAction`, where a refused answer leaves the walk paused. */
export function readPauseData(id: string, data: WalkPauseData, expiresAt?: string): WalkPause | undefined {
  if (!data.state) return undefined;
  const cap = capOf(data);
  if (cap) {
    return {
      id,
      state: data.state,
      pending: 0,
      cap,
      answers: (data.answers ?? []).filter(isAction),
      typed: true,
      ...(expiresAt ? { expiresAt } : {}),
    };
  }
  if (data.type !== "breakpoint") return undefined;
  const prompts = (data.prompts ?? []).map((p) => ({
    index: p.index,
    agent: p.agent,
    message: p.message ?? "",
    ...(p.truncated ? { truncated: true } : {}),
  }));
  return {
    id,
    state: data.state,
    pending: data.pending ?? prompts.length,
    ...(data.wave_size === undefined ? {} : { waveSize: data.wave_size }),
    ...(prompts.length ? { prompts } : {}),
    answers: (data.answers ?? []).filter(isAction),
    typed: true,
    ...(expiresAt ? { expiresAt } : {}),
  };
}

/** The typed answer to such a pause. A count is never below 1 or above what
 *  is pending: the runtime refuses it, and the person would have to ask again. */
export function pauseAction(
  answer: PauseAnswer,
  pending: number,
): { action: PauseAnswer["action"]; count?: number; state?: string } {
  if (answer.action === "reroute") return { action: "reroute", state: answer.state };
  if (answer.action !== "release") return { action: answer.action };
  return { action: "release", count: Math.min(Math.max(1, Math.floor(answer.count) || 1), Math.max(1, pending)) };
}

// ---- the pause, as the runtime words it (before 1.192) ----

const HEAD =
  /^Team "(?:[^"\\]|\\.)*": state ("(?:[^"\\]|\\.)*") paused BEFORE dispatching wave .* \((\d+) runs in the wave, (\d+) pending\)\.$/;
// Every character but a line feed, by class and not by `.`: a carriage return
// or U+2028 in a message must not make its own line fail to match, or a line
// the message forged could take its place and the count would still agree.
const PROMPT = /^\[(\d+)\] ([^\n]+?) ← ([^\n]*)$/;

/** A pause, read from the question the walk asks (loomcycle's
 *  formatBreakpoint). undefined for any other question, such as an iteration
 *  cap's, whose answers mean something else.
 *
 *  The question is TEXT: the runtime marks a breakpoint in no other way, and
 *  lists the pending prompts in it, each cut to about 600 bytes. A message may
 *  hold any text, a line shaped like the next prompt included. So the prompts
 *  are separated only when exactly as many are found as are pending; otherwise
 *  the list is handed over whole, as `text`, rather than split wrongly. */
export function readPauseQuestion(id: string, question: string, expiresAt?: string): WalkPause | undefined {
  const nl = question.indexOf("\n");
  const m = HEAD.exec(nl < 0 ? question : question.slice(0, nl));
  if (!m) return undefined;
  let state: string;
  try {
    // Go's %q and a JSON string agree on everything a state id is made of.
    state = JSON.parse(m[1]) as string;
  } catch {
    return undefined;
  }
  const pending = Number(m[3]);
  const end = question.lastIndexOf("\nReply `continue` to dispatch all ");
  const text = nl < 0 ? "" : question.slice(nl + 1, end > nl ? end : end === nl ? nl + 1 : undefined);
  const prompts: PausePrompt[] = [];
  // Fails closed: text before the first prompt, or indexes that do not rise
  // within the wave, are not a list the runtime wrote.
  let sound = true;
  for (const line of text.split("\n")) {
    const p = PROMPT.exec(line);
    if (p) {
      const index = Number(p[1]);
      const last = prompts.length ? prompts[prompts.length - 1].index : -1;
      if (index <= last || index >= Number(m[2])) sound = false;
      prompts.push({ index, agent: p[2], message: p[3] });
    } else if (prompts.length) prompts[prompts.length - 1].message += `\n${line}`;
    else if (line.trim()) sound = false;
  }
  return {
    id,
    state,
    pending,
    waveSize: Number(m[2]),
    ...(sound && prompts.length === pending ? { prompts } : text ? { text } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

/** The reply the runtime reads. Anything it does not recognise ABORTS the
 *  walk, `release:0` included, so a count is never sent below 1. */
export function pauseReply(answer: PauseAnswer): string {
  if (answer.action === "reroute") return `reroute:${answer.state}`;
  if (answer.action !== "release") return answer.action;
  return `release:${Math.max(1, Math.floor(answer.count) || 1)}`;
}
