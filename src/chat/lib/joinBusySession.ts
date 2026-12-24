import {
  SessionBusyError,
  type AgentEvent,
  type ContinueOptions,
  type LoomcycleClient,
  type RunInputContent,
  type RunOverrideOptions,
  type TranscriptEvent,
} from "@loomcycle/client";
import { lastSeqForRun } from "./events";

/** The run of the newest event in a session transcript: the run that holds the
 *  session when a new one is refused as busy. Null for an empty transcript. Pure. */
export function latestRunOf(events: TranscriptEvent[]): string | null {
  let best: TranscriptEvent | null = null;
  for (const e of events) {
    if (e.run_id && (!best || e.seq > best.seq)) best = e;
  }
  return best?.run_id ?? null;
}

/** A text turn to hand to the run that already holds the session. */
export interface JoinTurn {
  /** The turn for the run that holds the session: the text, or text and
   *  files as content blocks. Built once that run is known, since a file's
   *  original goes into its inbox. */
  input: (runId: string) => Promise<string | RunInputContent[]>;
  /** Re-asserted on that run, since this tab did not start it. */
  overrides?: RunOverrideOptions;
  /** Ask that run for no suggested next message at its next park (RFC IS). */
  skipSuggestion?: boolean;
}

type JoinClient = Pick<
  LoomcycleClient,
  "continueSession" | "getTranscript" | "sendRunInput" | "streamRunByID"
>;

/** `continueSession`, except that a refusal because the session already has a
 *  run in flight (409 session_busy) joins that run: the turn goes to it as
 *  input, and the stream follows it from where the transcript ends.
 *
 *  A session holds one run at a time, and a chat can lose track of its own:
 *  the tab reloaded onto a run that had since ended, while another send (this
 *  tab's, or another tab's) started the next one. Without a `turn` (an image
 *  cannot go as run input) the refusal is thrown as it was.
 *
 *  Assumes the newest transcript event belongs to the busy run: a run writes
 *  its prompt to the transcript as it starts. Text the run streamed before the
 *  join and has not yet stored is not shown; its next events are. */
export async function* continueOrJoin(
  client: JoinClient,
  start: ContinueOptions,
  turn: JoinTurn | null,
): AsyncGenerator<AgentEvent> {
  let started = false;
  let busy: SessionBusyError;
  try {
    for await (const ev of client.continueSession(start)) {
      started = true;
      yield ev;
    }
    return;
  } catch (e) {
    if (started || !turn || !(e instanceof SessionBusyError)) throw e;
    busy = e;
  }

  const { signal, sessionId } = start;
  const transcript = await client.getTranscript(sessionId, { signal });
  const runId = latestRunOf(transcript.events);
  if (!runId) throw busy;
  const overrides = turn.overrides && Object.keys(turn.overrides).length > 0 ? turn.overrides : undefined;
  await client.sendRunInput(runId, await turn.input(runId), {
    signal,
    ...(overrides && { overrides }),
    ...(turn.skipSuggestion && { skipSuggestion: true }),
  });
  // Names the joined run to the reducer, the way a started run's first frame does.
  yield { type: "agent", run_id: runId, session_id: sessionId } as AgentEvent;
  yield* client.streamRunByID(runId, { fromSeq: lastSeqForRun(transcript.events, runId), signal });
}
