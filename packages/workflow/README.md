# @loomboard/workflow

A React canvas for [loomcycle](https://github.com/denn-gubsky/loomcycle) agent teams (TeamDefs): author a team as a graph or as JSON, check it against the runtime, run it, and watch it work.

It is the canvas of the [loomboard](https://github.com/denn-gubsky/loomboard) app, packaged so another host can embed it.

- **Edit** a team's states and transitions on a graph, with an inspector for each state.
- **JSON view** of the same team, kept in sync with the graph (Canvas, JSON or Split).
- **Check** asks the runtime what a save would meet, without saving.
- **Run** a team and follow the walk: which state is active, each run's prompt and result, the sub-agents a run started, and the output.
- **Run trace:** when each run of the walk worked and for how long, on one time axis under the graph.
- **Stops:** pause a walk before a wave and see what each run would be sent, or hold answers for review and rule on them.
- **Decision nodes:** a state that asks a decision model typed questions and routes on the answer, with a questions editor, a lab to try the questions against a model, and the model's answer with its probabilities once a walk has passed through.
- **Held channels:** release held messages from a channel's panel, for any channel and for a team's own.
- **A team's own definitions:** its agents, skills, channels, schedules and webhooks, edited with the team.
- **Build by hand:** a new team from a template, save as a new team, import, copy and download.

The component is presentational. It has no HTTP client of its own: the host hands it a small `WorkflowDataLayer`, so it works with `@loomcycle/client` or with any other way of reaching the runtime.

## Install

```sh
npm install @loomboard/workflow @loomcycle/def-fields react react-dom
```

`react` (18 or 19), `react-dom` and `@loomcycle/def-fields` (0.4) are peer dependencies.

The JSON view's editor is [`@loomcycle/code-editor`](https://www.npmjs.com/package/@loomcycle/code-editor), installed with the canvas. Import its stylesheet before the canvas's own, as below: the canvas sets its colours to match the canvas theme, but its layout and syntax colouring come from that stylesheet.

## Use

```tsx
import { WorkflowCanvas, type WorkflowDataLayer } from "@loomboard/workflow";
import "@loomcycle/code-editor/styles.css";
import "@loomboard/workflow/styles.css";

export function TeamEditor({ dataLayer, team }: { dataLayer: WorkflowDataLayer; team: string }) {
  return (
    <div style={{ height: "100vh" }}>
      <WorkflowCanvas
        // Remount per team: the canvas holds the loaded team and its save baseline.
        key={team}
        dataLayer={dataLayer}
        teamName={team}
        onSaved={(saved) => console.log(`saved ${saved.name} v${saved.version}`)}
      />
    </div>
  );
}
```

- **Give the canvas a height.** It fills its parent.
- **Import the stylesheet once.** It also pulls in the styles of `@xyflow/react` and `@loomcycle/def-fields`.
- **Keep `dataLayer` stable** between renders (`useMemo`). A new object reloads the team.
- The JSON editor (CodeMirror 6) is loaded on first use of the JSON view, as dynamic imports, so a bundler can split it out.

### Props

| Prop | What |
|---|---|
| `dataLayer` | How the canvas reaches the runtime. Required. |
| `teamName` | The team to open, at its active version. |
| `defId` | Or one specific version. |
| `template` | With neither of the above: the definition a new team starts from. See `TEAM_TEMPLATES`. It is created on its first save, under a name the operator gives. Must be a stable reference. |
| `runId` | A walk to show: one started elsewhere or earlier. The canvas follows it as if it had started it, and turns to another when the value changes. Pass `defId` with it to see the version it runs. |
| `mode` | `"edit"` (default) or `"readonly"`. A read-only canvas given a `runId` only watches: it stops no walk, arms no stops and answers no pause. |
| `onSaved` | Called after a save, and after a save under a new name, with `{def_id, name, version}`. |
| `theme` | `"dark"` or `"light"`. Defaults to the nearest ancestor's `data-theme`. |
| `renderRunChat` | The host's chat for one run, shown in Run mode beside the graph. Without it the canvas still has its own small chat with a member, when the data layer can read and write one (`watchRunChat`, `sendRunMessage`). |
| `locale`, `messages` | The canvas's language as a BCP 47 tag (English, Russian and Ukrainian ship with the package), and strings over the language's own. |
| `onOpenDocument` | Opens a document in the host, offered on a result that is a document chunk. |

## The data layer

Five methods are required. Each of the others turns on one part of the canvas, and the canvas hides that part when the method is absent.

| Method | Needed for |
|---|---|
| `listTeams`, `getActiveTeamDef`, `getTeamDef`, `createTeam`, `forkTeam` | Opening and saving a team. **Required.** |
| `promoteTeam` | Making a saved version the team's active one. See below. |
| `verifyTeam` | The Check button (loomcycle 1.105 or later). |
| `listAgents` | Agent pickers. |
| `runTeamDetached`, `watchWalk`, `cancelWalk` | Run mode: start a walk, follow it, stop it. |
| `setBreakpoints`, `getBreakpoints` | Stops: pause before a Starter's wave, or hold a node's answers for review. Without `setBreakpoints` the canvas shows no stop controls. |
| `readPause`, `answerPause` | Answering a paused walk: continue, release some, abort; on a used-up loop limit, once more or another state. Without both, a paused walk can only be aborted. |
| `reviewRun`, `readHeldAnswer` | Ruling on a run held for review: approve, send back, reject. With `readHeldAnswer` the held answer is shown with the verdict, and the verdict names its round (loomcycle 1.192 or later). |
| `holdRun` | Stopping one member at the end of its turn, and letting it go (loomcycle 1.192 or later). |
| `watchRunChat`, `sendRunMessage` | The canvas's own chat with a member. Both, or no Chat button. |
| `readWalkCounts` | Which round a walk is on, and what it has used of a limited transition (loomcycle 1.192 or later). |
| `listWalks`, `readWalkTeam` | The picker of a team's walks in the toolbar, and the note that a walk runs another version than the graph on screen. |
| `readRun`, `readRunPrompt`, `watchRunLines` | A run's result, its prompt, and its last lines on the node. The run trace also reads each finished run once, for its tokens. |
| `watchWalkDecisions` | What a walk's Decision nodes answered (loomcycle 1.110 or later). Without it a Decision node says only which way the walk went. |
| `listDecisionModels`, `decide` | The Decision lab, and the decision model names shown for a team's own agents (loomcycle 1.107 or later). |
| `listChannels`, `peekChannel`, `publishChannel` | Channel backlog, the Output panel, the publish composer. |
| `listTeamChannels`, `peekTeamChannel` | A team's own channels (loomcycle 1.108 or later). |
| `releaseChannel`, `releaseTeamChannel` | Releasing held messages from a channel's panel. |
| `listDocuments`, `listChunks`, `readChunk` | Document pickers in the start form, and a result shown as a chunk. |

What the canvas relies on:

- **Save means "the team now runs this".** loomcycle's fork leaves a new version inactive, so after `forkTeam` the canvas calls `promoteTeam(defId)` with the version it saved. Leave `promoteTeam` out only if your `forkTeam` already makes the new version active.
- **`getActiveTeamDef(name)` returns the team's active version.** A save first checks that it is still the one the canvas last saw, and refuses if someone else moved it.
- **`createTeam` under a name that already exists is not refused by loomcycle**; it becomes that team's next active version. The canvas checks `listTeams` first and refuses a taken name itself.
- **`runTeamDetached` is given an `idempotencyKey`**, one per press of Start and the same one on a retry of that press. Pass it to the runtime (loomcycle 1.109 or later), so a start whose answer was lost does not start a second walk.
- **Stops are an argument of one walk.** They never reach the definition, its JSON or a save. A start carries them as `breakpoints` on `runTeamDetached`: pass it on. On a live walk `setBreakpoints` is given the whole set and must resolve with the set the runtime then holds; let a refusal reject. Turning review off releases the answers held at that moment as approved.
- **A pause is read as data where the runtime gives it** (loomcycle 1.192: `walk_pause` on the walk's question), and answered with a typed action. `readPauseData` and `pauseAction` do both. An older runtime asks the pause as text: `readPauseQuestion` reads it and `pauseReply` words the answer. Send a typed action only for a pause that was read as data: an older runtime ignores the action and aborts the walk.
- **Loop limits for one walk** ride on `runTeamDetached` as `limits`: pass them on. Only the numbers a person changed are sent.
- **A verdict names the round it read.** `reviewRun` is given `round` when the canvas read the held answer; pass it on, and reject with `StaleReviewError` when the runtime refuses it as `round_mismatch`. The canvas then reads the answer held now.
- **That a member is stopped is read from its row** (`awaited: "input"`), never assumed from the press. `holdRun(runId, false)` lets it go; nothing is cancelled either way.
- **A message shows in the canvas's chat when the run's own conversation carries it.** `watchRunChat` hands over the whole conversation, uncut, each time it grows.
- **`watchWalk` hands over every run of the walk as a row**, sub-agents included. A row's `parentRunId` is what tells them apart: a member's is the walk's own run, a sub-agent's is the run that started it. The canvas lists a sub-agent under its run and does not count it towards its state.
- **`decide` is a real call.** The Decision lab says so before the operator presses Ask: the runtime charges it to the caller.

### Binding to @loomcycle/client

`@loomboard/workflow/loomcycle` is a complete data layer over [`@loomcycle/client`](https://www.npmjs.com/package/@loomcycle/client) (1.192 or later), the one the loomboard app uses:

```tsx
import { useMemo } from "react";
import { runChatFolder, runLineFolder } from "@loomboard/chat";
import { workflowDataLayer } from "@loomboard/workflow/loomcycle";

const dataLayer = useMemo(
  () => workflowDataLayer(client, { lineFolder: runLineFolder, chatFolder: runChatFolder }),
  [client],
);
```

| Option | What |
|---|---|
| `lineFolder` | Folds a run's events into the last lines shown on its node. Without it the layer has no `watchRunLines`. |
| `chatFolder` | Folds a run's events into its whole conversation. Without it the layer has neither `watchRunChat` nor `sendRunMessage`, and the canvas has no chat of its own. |
| `messages` | Your wording of the errors the binding raises itself: `teamNotFound(name)`, `teamNoActive(name)`, `feedbackNeeded`. English by default. |

The two folders come from [`@loomboard/chat`](https://www.npmjs.com/package/@loomboard/chat) (0.19.0 or later), so a node reads a run exactly as the chat does. This package does not depend on it: any function that returns a `RunLineFolder` will do. To word the folders' own short lines ("thinking…") yourself, wrap them: `lineFolder: (max) => runLineFolder(max, messages)`.

`@loomcycle/client` is an optional peer dependency, imported only from this subpath. A host that writes its own `WorkflowDataLayer` does not need it.

The subpath also exports the parts it is made of: `watchWalk` with the row helpers `rowFromAgent`, `rowFromEvent` and `belongsToWalk`, and the document reads `getChunk`, `queryChunks` and `queryDocuments`.

## The run trace

While a walk runs, and after it has ended, the canvas shows its trace under the graph: a lane per state in the order they started, and a bar per run. A held run's bar is striped and a waiting one's is dashed. Clicking a bar selects its state and opens that run; the strip above the trace closes it, and the choice is remembered per browser.

- A run's start is the `startedAt` of its row, or the first instant the canvas saw the run when no row names one. A bar never moves to the right as rows arrive.
- A run whose times cannot be read is listed in its lane as "time unknown".
- The token total covers the runs the walk started, not their sub-agents, and says "so far" until every one of them is known.

`RunTrace` draws the same thing anywhere else, for example on a task card:

```tsx
import { emptyWalk, foldWalk, RunTrace, WorkflowLocaleProvider } from "@loomboard/workflow";

const view = foldWalk(emptyWalk(walkRunId), rows); // the rows watchWalk hands over

<WorkflowLocaleProvider locale="en">
  <RunTrace view={view} compact onSelect={(state, runId) => openRun(runId)} />
</WorkflowLocaleProvider>;
```

It redraws itself every second while the walk is live, unless given `now`. `compact` leaves the lanes alone, without the summary and the axis. `usage` adds tokens by run id, `selectedState` highlights a lane, and `theme` works as on the canvas. It needs the package's stylesheet. `traceOf(view, now)` returns the same trace as data.

## Without the canvas

The model behind the canvas is exported as pure functions, for a host that needs to read or check a definition without drawing one:

```ts
import { fromDefinition, validateModel, canSave } from "@loomboard/workflow";

const findings = validateModel(fromDefinition(definition));
if (!canSave(findings)) console.log(findings.filter((f) => f.level === "error"));
```

`validateModel` mirrors loomcycle's own graph validation. `testdata/validate-cases.json` is the set of cases both are run against.

## Security

- **Model and agent output is rendered as plain text**, never as markup.
- **An imported definition is treated as someone else's text.** Before it replaces the draft, the canvas lists what it carries beyond the graph (hooks, the team's own definitions, channel grants) and asks for a second confirmation. A hook's URL and headers are never shown in that list.
- The canvas holds no token and makes no request of its own. Authentication belongs to the host's data layer.

## Compatibility

Built against loomcycle 1.192. Saving needs 1.104 or later (a team's own definitions and variables). On an older runtime the calls below fail, or the feature is absent, and the canvas says why.

| Feature | loomcycle |
|---|---|
| Check | 1.105 |
| The Decision lab | 1.107 |
| A team's own channels: reading and releasing | 1.108 |
| The Decision node; a Start that is safe to retry | 1.109 |
| A Decision node's answer after a walk | 1.110 |
| A run's sub-agents as rows | 1.111 |
| Stops before an agent or parallel state; a pause read as data; `cancelled` transitions | 1.192 |
| Loop limits on states and transitions, and for one walk; a walk's counts | 1.192 |
| The held answer with its round | 1.192 |
| Stopping one member of a walk | 1.192 |

## Changes

### 0.8.0

- With a host's own chat (`renderRunChat`), every Chat control opens it: the button on a working member's card and the one in the runs list open the host's chat in the column beside the graph, on that run. The canvas's own text-only conversation is left for a host that gives none.
- Stop now in that column's bar, beside stop at the end of the turn and let it go.
- The chat column takes the width its splitter gives it.

### 0.7.0

- A Layout menu that arranges a team's states as a line, a snake, top to bottom, a circle, a triangle or a rectangle. The positions are saved in the definition's `layout.nodes`, as before.
- A team's variables drawn as one block beside the graph, joined to the states that read them by curved lines; a toggle hides the block and its lines without changing the definition.
- A working member on its node's card: icon buttons to open its chat, stop it at the end of its turn, and let it go. A host gets them with `holdRun` and the chat methods it already supplies.
- Stop now: cut off the turn a stopped member is in the middle of. New optional data-layer method `stopRunTurn`, which the loomcycle binding answers with `cancelTurn`; new exports `HoldAskedContext` and `HoldAsked`, so that every `HoldBar` of one run shows the same state.

### 0.6.0

- `@loomboard/workflow/loomcycle`: `workflowDataLayer(client, options)`, a complete data layer over `@loomcycle/client`, which is now an optional peer dependency. The main entry still imports no SDK.

### 0.5.0

- The run trace: a timeline of the walk under the graph, and `RunTrace`, `traceOf` and `formatDuration` for a host that draws it elsewhere. `foldWalk` now keeps a run's earliest known start, the walk's own included; `WalkRunRow` gains `firstSeenAt`, which `foldWalk` fills.
- Stops: arm a pause before a Starter, agent or parallel state, or hold a node's answers for review, before a start or on a live walk. A paused walk is answered above the graph, and a held run is ruled on in its row and above its conversation. New optional data-layer methods: `getBreakpoints`, `setBreakpoints`, `readPause`, `answerPause`, `reviewRun`; `runTeamDetached` may be given `breakpoints`.
- A pause read as data and answered with a typed action (`readPauseData`, `pauseAction`), on loomcycle 1.192.
- Loop limits: `max_iterations` and `on_exhausted` on a state, `max_takes` and `on_exhausted` on a transition, edited in the Inspector, checked as the runtime checks them, and drawn as routes. A pause on a used-up limit offers once more, another state, or abort.
- Loop limits for one walk in the Start dialog, and on a live walk the round it is on and what it has used of a limited transition. New: `readWalkCounts`; `runTeamDetached` may be given `limits`.
- The held answer shown with its verdict, and the verdict ruled by round. New: `readHeldAnswer`, `StaleReviewError`; `ReviewVerdict` gains `round`.
- Stop one member of a walk at the end of its turn, and let it go. New: `holdRun`, `HoldBar`.
- The canvas's own chat with a member. New: `watchRunChat`, `sendRunMessage`, `MemberChat`.
- Open a walk by its run id (`runId`), and pick among a team's walks. New: `listWalks`, `readWalkTeam`, `WalkPicker`. A read-only canvas given a walk only watches it.
- Transitions on `cancelled`, drawn apart from the others.
- Russian and Ukrainian throughout (`locale`, `messages`).
- An icon rail for the palette, an icon toolbar, and side and bottom panels that resize and fold. A run header that says how the walk is going.
- Routes that fit between nodes; a short forward transition shows only its route.
- `@loomcycle/i18n` is a new dependency; `@xyflow/react` is now 13.1.

### 0.3.0 to 0.4.1

- The JSON view runs on `@loomcycle/code-editor`: long lines wrap (a Wrap toggle, remembered per browser), and keys and values are coloured in light and dark. Hosts add `import "@loomcycle/code-editor/styles.css"`.
- `codemirror` and `@codemirror/*` are no longer direct dependencies.

### 0.2.0

- The Decision node: a state that asks a decision model and routes on its answer, with a questions editor, the Decision lab, and the recorded answer in Run mode.
- Release held messages from a channel's panel.
- A run's sub-agents listed under it, each with its own answer and prompt.
- Decision models for a team's own agents: the `Decision` tool and the agent's own narrowing of the models.
- Start sends an idempotency key, so a retried start does not begin a second walk.
- Run mode colours only the transition a walk took out of a Decision node.
- `@loomcycle/def-fields` peer dependency is now 0.4.
- New optional data-layer methods: `watchWalkDecisions`, `listDecisionModels`, `decide`, `releaseChannel`, `releaseTeamChannel`. `WalkRunRow` gains `parentRunId` and `startedAt`; `WalkView` gains `children`.

### 0.1.0

The first release: the graph and JSON views, Check, Run mode, a team's own definitions and variables, and building a team by hand.

## License

Apache-2.0
