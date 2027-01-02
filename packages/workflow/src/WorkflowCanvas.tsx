import { isValidElement, useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import {
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type NodeChange,
  useReactFlow,
} from "@xyflow/react";
import { Inspector } from "./inspector/Inspector";
import { PublishComposer } from "./PublishComposer";
import { Palette } from "./Palette";
import { newStateRaw, type PaletteEntry } from "./lib/palette";
import { fieldsPatch, inputFields, placeInput, startPlan, type FormResult } from "./lib/inputForm";
import { InputDialog } from "./InputDialog";
import { walkProgress, type WalkProgress } from "./lib/progress";
import { useRunLines } from "./useRunLines";
import { useStops } from "./useStops";
import { useRunUsage } from "./useRunUsage";
import { useTraceOpen, WalkTracePanel } from "./WalkTracePanel";
import { RunHeader } from "./RunHeader";
import { ToolButton } from "./ToolButton";
import { Splitter } from "./Splitter";
import { usePanel } from "./usePanel";
import {
  Braces,
  CircleOff,
  Columns2,
  FlaskConical,
  FolderOpen,
  LayoutGrid,
  Network,
  PanelBottom,
  PanelRight,
  Pencil,
  Play,
  Save,
  Send,
  ShieldCheck,
  Spline,
  Square,
  Variable,
} from "lucide-react";
import { useWalkPause } from "./useWalkPause";
import { PauseBar } from "./PauseBar";
import { LimitsPanel } from "./inspector/LimitsPanel";
import { limitPatch, patchEdge, patchState, renameInRoutes, runLimitRows, type LoopLimit } from "./lib/limits";
import { useWalkCounts } from "./useWalkCounts";
import { armablePhases, isArmed, pruneArmed, type BreakPhase } from "./lib/breakpoints";
import { useTeamDocument } from "./useTeamDocument";
import { useJsonDraft } from "./useJsonDraft";
import { TeamJsonView, type TeamJsonViewHandle } from "./TeamJsonView";
import { LOCAL_KINDS, localKind, localNames, localRef, teamOwnEntries, teamVars, type LocalKind } from "./lib/teamLocal";
import { addLocal, localNameError, removeLocal, renameLocal, setLocal } from "./lib/localEdit";
import { MemberChat } from "./MemberChat";
import { HoldAskedContext, type HoldAsked } from "./HoldBar";
import { WalkPicker } from "./WalkPicker";
import { RunChatColumn } from "./RunChatColumn";
import { InputFieldsPanel } from "./inspector/InputFieldsPanel";
import { ResultPanel } from "./inspector/ResultPanel";
import { autoLayout, needsAutoLayout, withLayout } from "./lib/layout";
import { rearrange, type ArrangeOptions, type LayoutPattern } from "./lib/layouts";
import { viewDefinition } from "./lib/jsonDraft";
import { exportFileName } from "./lib/newTeam";
import { formatDefinition } from "./lib/teamJson";
import { ImportDialog, SaveAsDialog } from "./TeamFileDialogs";
import {
  edgeId,
  mergeMeasured,
  minimapClass,
  toAgentFlowNodes,
  toBindingEdges,
  toBindingFlowNodes,
  VARIABLE_FRAME_ID,
  toVariableEdges,
  toVariableFlowNodes,
  toVariableFrameNode,
  toChannelFlowNodes,
  toDataEdges,
  markTaken,
  clearLabels,
  toFlowEdges,
  toLimitEdges,
  markTakes,
  type FlowEdge,
  toFlowNodes,
  visibleEdges,
} from "./lib/flow";
import { bindingNodeId, bindingNodes } from "./lib/bindings";
import {
  emptyWalk,
  childRows,
  liveRunByState,
  withDescendants,
  foldWalk,
  isTerminal,
  pulseLabel,
  rowsForState,
  steerableRow,
  statePulses,
  walkSignal,
  type WalkRunRow,
  type WalkView,
} from "./lib/runs";
import { outputChannels, walkResult, type ResultItem } from "./lib/output";
import { OutputPanel } from "./OutputPanel";
import { RunsPanel } from "./inspector/RunsPanel";
import { BindingNode } from "./nodes/BindingNode";
import { VariableFrameNode } from "./nodes/VariableFrameNode";
import { VariableNode } from "./nodes/VariableNode";
import { ClearLabelEdge } from "./edges/ClearLabelEdge";
import { SideLoopEdge } from "./edges/SideLoopEdge";
import { applyDataWire, bindingRefError, dataConnection, losesHandoff, placeBinding, planDataWire, removeBinding } from "./lib/dataWiring";
import {
  declareVariable,
  moveVariable,
  moveVariables,
  nextVariableName,
  setVariableDefault,
  undeclareVariable,
  variableNodeId,
  variableFrame,
  variableNodes,
} from "./lib/variables";
import { channelNodes, type ChannelNodeView } from "./lib/channelNodes";
import { agentNodes, agentOwner, dispatchesAgent } from "./lib/agentNodes";
import { AgentNode } from "./nodes/AgentNode";
import { channelsInUse, withGrant, type ChannelSide } from "./lib/channels";
import { applyWire, connectionKind, placeChannel, planWire, removeChannel, transitionSource } from "./lib/channelWiring";
import { ChannelNode } from "./nodes/ChannelNode";
import { fromDefinition, patchHandler, teamChannels, walkHooks, type Json, type JsonObject, type TeamChannels } from "./lib/model";
import { canSave, isInputStarter, type Finding } from "./lib/validate";
import {
  INITIAL as SESSION_INITIAL,
  abortAvailability,
  canEditGraph,
  canReturnToEdit,
  canStart,
  isLive,
  reduce as reduceSession,
} from "./lib/session";
import { StateNode } from "./nodes/StateNode";
import { contentKey, handlerChannels, handlerOf } from "./lib/model";
import { decisionTaken, nextDecisionEdge, routeEdge } from "./lib/decision";
import { answerRows } from "./lib/decisionAnswer";
import { decisionFace, decisionsOf, foldDecision } from "./lib/walkDecisions";
import { DecisionQuestionsEditor } from "./inspector/DecisionQuestionsEditor";
import { AnswerView, DecisionLab, type DecisionLabSeed } from "./DecisionLab";
import { newStartKey, startAttempt, startPrint, type StartAttempt } from "./lib/startKey";
import { checkSummary, unlistedIssues } from "./lib/check";
import type { ChannelInfo, DecisionModelInfo, ReleaseOutcome, RunLimits, TeamCheck, WalkDecision, WalkTeam, WorkflowCanvasProps } from "./types";
import { WorkflowLocaleProvider, useWorkflowI18n } from "./i18n";
import { rich } from "./i18n/rich";

/** No decisions, as one stable value: a fresh [] would rebuild every node. */
const NO_DECISIONS: readonly WalkDecision[] = [];
const MINIMAP_SIZE = { width: 168, height: 116 };
/** The side column, in px: its limits, and its own width for each content. */
const SIDE_LIMITS = { min: 240, max: 760, side: 320, chat: 440 };
const TRACE_LIMITS = { min: 72, max: 560 };
/** The Layout menu, in its order; `name` is the entry in the i18n pack. */
const ARRANGEMENTS = [
  { name: "line", pattern: "line" },
  { name: "snake", pattern: "snake" },
  { name: "topDown", pattern: "topDown" },
  { name: "circle", pattern: "circle" },
  { name: "triangle", pattern: "polygon", options: { sides: 3 } },
  { name: "rectangle", pattern: "polygon", options: { sides: 4 } },
] as const satisfies readonly { name: string; pattern: LayoutPattern; options?: ArrangeOptions }[];
const NODE_TYPES = { state: StateNode, channel: ChannelNode, binding: BindingNode, agent: AgentNode, variable: VariableNode, variableFrame: VariableFrameNode };
const EDGE_TYPES = { sideLoop: SideLoopEdge, clearLabel: ClearLabelEdge };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function WorkflowCanvasInner({
  dataLayer,
  teamName,
  defId,
  runId: openRunId,
  template,
  mode = "edit",
  onSaved,
  theme,
  className,
  renderRunChat,
  onOpenDocument,
}: WorkflowCanvasProps) {
  const { t } = useWorkflowI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The team being edited: loaded, checked and saved by useTeamDocument. The
  // canvas is a view over it (RFC DX).
  const doc = useTeamDocument(dataLayer, { teamName, defId, template }, () => setSelectedId(null));
  const { model, setModel, findings } = doc;
  const [agentNames, setAgentNames] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [busy, setBusy] = useState(false);

  const readonly = mode === "readonly";

  // The session machine (C5) owns which mode the surface is in; `readonly` is
  // the HOST's separate say in whether this embed edits at all. Both must
  // allow it, so every edit path below gates on `editable` rather than on
  // either one alone.
  const [session, dispatchSession] = useReducer(reduceSession, SESSION_INITIAL);
  // A walk the host points at: followed as if it had been started here.
  useEffect(() => {
    if (openRunId) dispatchSession({ t: "open", runId: openRunId });
  }, [openRunId]);

  // ---- the live walk (M3) ----
  // Folded from the host's watchWalk: the walk's own run plus every run it
  // started. Kept after the walk ends, so the trace stays readable in the mode
  // that produced it (C5), and dropped when the operator goes back to Edit.
  const [walk, setWalk] = useState<WalkView>();
  useEffect(() => {
    const runId = session.runId;
    if (!runId || !dataLayer.watchWalk) {
      setWalk(undefined);
      return;
    }
    setWalk(emptyWalk(runId));
    return dataLayer.watchWalk(
      runId,
      (rows) => setWalk((v) => (v && v.walkRunId === runId ? foldWalk(v, rows) : v)),
      // The watcher reconnects on its own; an error is worth a log, not a stop.
      (e) => console.warn("[canvas] walk stream error (reconnecting):", e),
    );
  }, [dataLayer, session.runId]);

  // What the walk's decision states answered (loomcycle 1.110): recorded on
  // the walk's own run, since a decision starts no member run. Read again
  // once the walk has ended — the record replays from its start, so a
  // connection lost mid-walk costs nothing.
  const [decisions, setDecisions] = useState<{ walkRunId: string; list: readonly WalkDecision[] }>();
  const walkEnded = !!walk?.walk && isTerminal(walk.walk.status);
  useEffect(() => {
    const runId = session.runId;
    if (!runId || !dataLayer.watchWalkDecisions) {
      setDecisions(undefined);
      return;
    }
    setDecisions((v) => (v?.walkRunId === runId ? v : { walkRunId: runId, list: [] }));
    return dataLayer.watchWalkDecisions(
      runId,
      (d) => setDecisions((v) => (v?.walkRunId === runId ? { walkRunId: runId, list: foldDecision(v.list, d) } : v)),
      (e) => console.warn("[canvas] reading the walk's decisions failed:", e),
    );
  }, [dataLayer, session.runId, walkEnded]);
  const decided = decisions && decisions.walkRunId === walk?.walkRunId ? decisions.list : NO_DECISIONS;

  // The walk's OWN run drives the session: it ending ends the session (so
  // Back to Edit appears — the canvas used to stay "Running" forever), and it
  // waiting on an Interruption is the before_dispatch pause. A ref holds the
  // previous row so each change is signalled once.
  const lastWalkRow = useRef<WalkRunRow | undefined>(undefined);
  useEffect(() => {
    const next = walk?.walk;
    const signal = walkSignal(lastWalkRow.current, next);
    lastWalkRow.current = next;
    if (signal) dispatchSession(signal);
  }, [walk?.walk]);

  // Another walk of this team, picked on the canvas. Nothing is stopped: the
  // canvas turns to it. What was selected belonged to the walk left behind.
  const teamOfDoc = doc.name;
  const listWalks = dataLayer.listWalks;
  const listTeamWalks = useMemo(
    () => (listWalks && teamOfDoc && !readonly ? () => listWalks(teamOfDoc) : undefined),
    [listWalks, teamOfDoc, readonly],
  );
  const openWalk = useCallback((runId: string) => {
    setSelectedId(null);
    dispatchSession({ t: "open", runId });
  }, []);
  // The graph on screen may be another version than the one the walk runs,
  // or the walk another team's: said, since states then need not match.
  const [walkTeam, setWalkTeam] = useState<{ runId: string; team: WalkTeam }>();
  useEffect(() => {
    const runId = session.runId;
    if (!runId || !dataLayer.readWalkTeam) return;
    let cancelled = false;
    dataLayer
      .readWalkTeam(runId)
      .then((team) => !cancelled && team && setWalkTeam({ runId, team }))
      .catch((e) => console.warn("[canvas] reading the walk's team failed:", e));
    return () => {
      cancelled = true;
    };
  }, [dataLayer, session.runId]);
  const ofWalk = walkTeam && walkTeam.runId === session.runId ? walkTeam.team : undefined;
  const walkNote = !ofWalk
    ? undefined
    : doc.name && ofWalk.name !== doc.name
      ? t.walks.otherTeam(ofWalk.name)
      : doc.parentDefId && ofWalk.defId !== doc.parentDefId
        ? t.walks.otherVersion(ofWalk.version === undefined ? ofWalk.defId : String(ofWalk.version))
        : undefined;

  // Stops (RFC CZ C6): armed per walk, never part of the definition, so none
  // of this goes near `setModel`.
  const onStopsError = useCallback((e: unknown) => setError(e === undefined ? undefined : t.stops.notChanged(msg(e))), [t]);
  const stops = useStops(dataLayer, session, dispatchSession, onStopsError);
  // A read-only canvas can be pointed at a walk (`runId`). It then watches:
  // it arms and clears no stops, answers no pause and stops no walk. With no
  // walk a read-only embed still shows where stops can be set, as before:
  // it cannot start a walk, so they reach none.
  const watchOnly = readonly && session.runId !== undefined;
  const canArm = !watchOnly && !!dataLayer.setBreakpoints;
  const live = isLive(session);
  // On a live walk, what the runtime holds. Otherwise only what a start would
  // send: a stop on a state since deleted is not one.
  const armed = useMemo(
    () => (!canArm ? [] : live || !model ? session.armed : pruneArmed(session.armed, model)),
    [canArm, live, model, session.armed],
  );
  const parked = useWalkPause(dataLayer, session.runId, session.phase === "parked", walk?.walk);
  const counts = useWalkCounts(dataLayer, session.runId, walk);

  // What a COMPLETED walk produced, for its End node: read from the walk's
  // own run (RFC DI — the run holds the output), once it has finished.
  const [result, setResult] = useState<{ walkRunId: string; terminal?: string; items: ResultItem[] }>();
  const walkDone = walk?.walk?.status === "completed" ? walk.walkRunId : undefined;
  useEffect(() => {
    if (!walkDone || !dataLayer.readRun) {
      setResult(undefined);
      return;
    }
    let cancelled = false;
    dataLayer
      .readRun(walkDone)
      .then((d) => !cancelled && setResult({ walkRunId: walkDone, terminal: d.terminal, items: walkResult(d.finalText) }))
      .catch((e) => console.warn("[canvas] reading the walk's result failed:", e));
    return () => {
      cancelled = true;
    };
  }, [dataLayer, walkDone]);
  // Canvas | JSON | Split (RFC DX): two views of the one team in `doc`.
  const [view, setView] = useState<"canvas" | "json" | "split">("canvas");
  // The graph's space changes with the view: fit it again, or a graph fitted
  // to the whole width stays where it was, half out of sight (or tiny).
  // The run trace under it takes from its height, so the same goes for that.
  const [traceOpen, toggleTrace] = useTraceOpen();
  // The panels beside and under the graph: their sizes, and whether the side
  // one is open (the trace keeps its own switch, above). A conversation is
  // wider than the Inspector, so each remembers its own width.
  const sidePanel = usePanel("side");
  const chatPanel = usePanel("chat");
  const tracePanel = usePanel("trace");
  const sideRef = useRef<HTMLDivElement>(null);
  const traceRef = useRef<HTMLDivElement>(null);
  // Its first runs count too: they are what gives an open trace its height.
  const trace = !walk ? "none" : !traceOpen ? "closed" : walk.members.size ? "lanes" : "empty";
  const usage = useRunUsage(dataLayer, walk, traceOpen && view !== "json");
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (view === "json") return;
    // On the second frame: the graph learns its new size (a ResizeObserver)
    // only after the first one's callbacks, and would be fitted to the old.
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => void fitView());
    });
    return () => cancelAnimationFrame(id);
  }, [view, trace, fitView]);
  // The runtime's check of the draft (RFC DX phase 5). It is about one
  // draft: `key` is that draft's content, and an edit makes the answer stale,
  // so it is no longer shown.
  const [checked, setChecked] = useState<{ key: string; check: TeamCheck }>();
  const check = checked && model && checked.key === contentKey(model) ? checked.check : undefined;
  // What the runtime found that the canvas's own list does not already say:
  // a broken graph is reported by both, and is shown once.
  const runtime = useMemo(() => (check ? unlistedIssues(check, findings) : { findings: [], alsoListed: 0 }), [check, findings]);
  const runtimeFindings = runtime.findings;
  // Both lists are marked in the JSON view; only the canvas's own gate Save
  // (the runtime's would be about a draft that may since have changed).
  const marked = useMemo(() => (runtimeFindings.length ? [...findings, ...runtimeFindings] : findings), [findings, runtimeFindings]);
  const jsonDraft = useJsonDraft(model, setModel, marked, view !== "canvas");
  const jsonHandle = useRef<TeamJsonViewHandle>(null);
  // Selection sync (RFC DX phase 6), in Split: a state selected on the canvas
  // is brought into view in the JSON, and the cursor's state is selected on
  // the canvas. States only — the other nodes are not one place in the text.
  //
  // Not when the cursor is already inside that state: a selection the cursor
  // itself caused would otherwise drag the cursor back to the state's first
  // line, away from where the operator put it.
  const { stateAt, offsetOfState } = jsonDraft;
  useEffect(() => {
    if (view !== "split" || !selectedId) return;
    const at = offsetOfState(selectedId);
    const cursor = jsonHandle.current?.cursor();
    if (at === undefined || (cursor !== undefined && stateAt(cursor) === selectedId)) return;
    jsonHandle.current?.reveal(at);
    // On a change of SELECTION or view only: the text changing under the same
    // selection must not move the cursor.
  }, [selectedId, view]);
  const onJsonCursor = useCallback(
    (offset: number) => {
      if (view !== "split") return;
      const id = stateAt(offset);
      if (id !== undefined) setSelectedId(id);
    },
    [view, stateAt],
  );
  // The session and the host decide whether the team may be edited at all;
  // while the JSON does not parse, only the JSON may be (decision 4): the
  // canvas is frozen on the last valid draft.
  const teamEditable = !readonly && canEditGraph(session);
  const editable = teamEditable && !jsonDraft.error;

  // ---- load ----
  useEffect(() => {
    let cancelled = false;
    dataLayer
      .listAgents?.()
      .then((names) => !cancelled && setAgentNames(names))
      // A missing agent list degrades the picker to free text; it must never
      // block the canvas from opening.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [dataLayer]);

  const [channels, setChannels] = useState<ChannelInfo[]>();
  const [composing, setComposing] = useState(false);
  // The Input node's Start dialog (RFC CZ "The Input node").
  const [startOpen, setStartOpen] = useState(false);
  const [startError, setStartError] = useState<string>();
  // What xyflow measured, fed back in so the MiniMap has dimensions to draw.
  // Presentation-only: it never reaches the definition.
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  // The channel the ENTRY state reads — the workflow's front door (C7). Only a
  // Starter has one; every other entry kind is run through the Run button.
  const entryChannel = useMemo(() => {
    if (!model?.entry) return "";
    const entry = model.nodes.find((n) => n.id === model.entry);
    return entry ? (handlerChannels(entry).source ?? "") : "";
  }, [model]);

  // Listed whenever the graph names ANY channel, not only for the entry's
  // front door: every channel node shows whether it is declared, held or
  // hooked, and that comes from here.
  const namesChannels = useMemo(
    // Also while editing: placing a channel offers the declared names.
    () => !!model && (editable || channelsInUse(model).length > 0),
    [model, editable],
  );

  // Bumped after a release and when a walk ends, so both channel listings are read again and the
  // counts on the nodes are what the runtime now holds.
  const [channelsRead, setChannelsRead] = useState(0);
  // And when a walk ends: what it published is what there is to release.
  useEffect(() => {
    if (walkEnded) setChannelsRead((n) => n + 1);
  }, [walkEnded]);
  useEffect(() => {
    if (!(entryChannel || namesChannels) || !dataLayer.listChannels) return;
    let cancelled = false;
    dataLayer
      .listChannels()
      .then((list) => !cancelled && setChannels(list))
      // A channel list we cannot fetch must not block publishing — the
      // pre-flight treats "not loaded" differently from "not declared".
      .catch(() => !cancelled && setChannels(undefined));
    return () => {
      cancelled = true;
    };
  }, [dataLayer, entryChannel, namesChannels, channelsRead]);

  // The team's own channels (`./name`) are listed per team, never among the
  // others (loomcycle 1.108): their counts, for the channel nodes and the
  // Output panel. Only the SAVED team has any.
  const [ownChannels, setOwnChannels] = useState<ChannelInfo[]>();
  const declaresOwnChannels = !!model && localNames(model, "channels").length > 0;
  const teamNameNow = doc.name;
  useEffect(() => {
    if (!declaresOwnChannels || !teamNameNow || !dataLayer.listTeamChannels) return;
    let cancelled = false;
    dataLayer
      .listTeamChannels(teamNameNow)
      .then((list) => !cancelled && setOwnChannels(list))
      // Counts are a nicety: without them the nodes simply show none.
      .catch(() => !cancelled && setOwnChannels(undefined));
    return () => {
      cancelled = true;
    };
    // Again after a save: the saved team may now declare another channel.
  }, [dataLayer, declaresOwnChannels, teamNameNow, doc.parentDefId, channelsRead]);

  // Deliver held messages (RFC EE item 2): a team's own channel through the
  // team, any other at its declared scope. It acts on the runtime, not on the
  // draft, so it is offered in Edit and in Run mode alike. A read-only embed
  // has no Inspector, and so no release.
  const releaseHeld = useCallback(
    async (view: ChannelNodeView, count: number) => {
      const own = localRef(view.channel);
      let call: Promise<ReleaseOutcome>;
      if (own !== undefined) {
        if (!dataLayer.releaseTeamChannel || !teamNameNow) throw new Error(t.canvas.cannotReleaseOwn);
        call = dataLayer.releaseTeamChannel(teamNameNow, own, { count });
      } else {
        const scope = view.info?.scope;
        if (!dataLayer.releaseChannel || !scope) throw new Error(t.canvas.cannotReleaseScope);
        call = dataLayer.releaseChannel(view.channel, { scope, count });
      }
      // Read the counts again whatever happened: a refusal may mean they moved.
      return call.finally(() => setChannelsRead((n) => n + 1));
    },
    [dataLayer, teamNameNow],
  );
  const canRelease = !!(dataLayer.releaseChannel || dataLayer.releaseTeamChannel);

  // The channels the graph names, as nodes its data edges route through.
  const channelViews = useMemo(() => (model ? channelNodes(model, channels, ownChannels) : []), [model, channels, ownChannels]);
  // The Documents and Memory the prompts pull in, as nodes feeding them (P3).
  const bindingViews = useMemo(() => (model ? bindingNodes(model) : []), [model]);
  const variableViews = useMemo(() => (model ? variableNodes(model) : []), [model]);
  // Variables can be switched off, as transitions can: what is hidden stays in
  // the definition. The views above are kept whole, because wiring, naming a
  // new variable and the Inspector need them whether or not they are drawn.
  const [showVariables, setShowVariables] = useState(true);
  // Each Starter's agent, as the node between it and its sink (C2 amended).
  const agentViews = useMemo(() => (model ? agentNodes(model) : []), [model]);
  // For onNodesChange, which must not re-create on every model change: an
  // agent node's selection is its Starter's.
  const agentViewsRef = useRef(agentViews);
  agentViewsRef.current = agentViews;
  const pulses = useMemo(() => (walk ? statePulses(walk) : undefined), [walk]);
  // Where a RUNNING walk is; none once it has ended (lib/progress.ts).
  const progress = useMemo(() => (model ? walkProgress(model, walk, decided) : undefined), [model, walk, decided]);
  const activeStates = useMemo(
    () => (model && progress ? model.nodes.filter((n) => progress.active.has(n.id)).map((n) => n.id) : undefined),
    [model, progress],
  );
  // The run going in each state, followed live on its node. Empty once the
  // walk has ended, which closes every follow and clears the lines.
  const liveRuns = useMemo(() => (walk ? liveRunByState(walk) : new Map<string, WalkRunRow>()), [walk]);
  const runLines = useRunLines(dataLayer.watchRunLines, liveRuns);
  // Run mode's right column: the selected state's conversation, or Details.
  const [sideTab, setSideTab] = useState<"chat" | "details">("chat");
  useEffect(() => setSideTab("chat"), [selectedId]);
  // The run picked in the trace, opened in that column. An object per click,
  // so a second click opens a row closed since; dropped with the selection.
  const [focusRun, setFocusRun] = useState<{ state: string; runId: string }>();
  // The member the canvas's own conversation is open with (MemberChat), as a
  // card over the canvas. Offered when the host can both read a run's
  // conversation and write to it.
  const [chatRunId, setChatRunId] = useState<string>();
  const ownChat = !!(dataLayer.watchRunChat && dataLayer.sendRunMessage);
  // A host with a chat of its own (`renderRunChat`) shows a member's whole
  // conversation, tool calls included, in the column beside the graph: every
  // "Chat" control opens that one, and the card is left for a host without.
  const hostChat = !!renderRunChat && !readonly;
  const canChat = hostChat || ownChat;
  // The members asked to stop and not parked yet, for every hold bar here.
  const [askedRuns, setAskedRuns] = useState<ReadonlySet<string>>(() => new Set());
  const holdAsked = useMemo<HoldAsked>(
    () => ({
      asked: askedRuns,
      mark: (runId, on) =>
        setAskedRuns((prev) => {
          if (prev.has(runId) === on) return prev;
          const next = new Set(prev);
          if (on) next.add(runId);
          else next.delete(runId);
          return next;
        }),
    }),
    [askedRuns],
  );
  const chatRow = chatRunId ? walk?.members.get(chatRunId) : undefined;
  useEffect(() => setFocusRun((f) => (f?.state === selectedId ? f : undefined)), [selectedId]);
  const onTraceSelect = useCallback((state: string, runId: string) => {
    // A run that names no state has no node to select.
    if (!state) return;
    setFocusRun({ state, runId });
    setSelectedId(state);
  }, []);
  const openChat = useCallback(
    (runId: string) => {
      const state = hostChat ? walk?.members.get(runId)?.state : undefined;
      if (!state) {
        if (ownChat) setChatRunId(runId);
        return;
      }
      setFocusRun({ state, runId });
      setSelectedId(state);
      setSideTab("chat");
      if (!sidePanel.open) sidePanel.toggle();
    },
    [hostChat, ownChat, walk, sidePanel.open, sidePanel.toggle],
  );
  // What Start does, when the team begins with an Input node.
  const plan = useMemo(() => (model ? startPlan(model) : undefined), [model]);
  // The team's declared variables, offered in the Start dialog. Start runs the
  // SAVED version and is refused while the graph differs from it, so what is
  // on screen is what it declares.
  const savedVars = useMemo(() => (model ? teamVars(model) : {}), [model]);
  const declaresVars = Object.keys(savedVars).length > 0;
  // The numbers a start may change. A team that limits a state or a transition
  // by itself gets the Start dialog for them; the team's one number alone does
  // not open it.
  const limitRows = useMemo(() => (model ? runLimitRows(model) : []), [model]);
  const ownLimits = limitRows.length > 1;
  // The team's own agents and channels are offered beside the global ones, as
  // "./name" — the only spelling that means the team's own (RFC DV).
  const agentChoices = useMemo(
    () => [...(model ? localNames(model, "agents").map((n) => `./${n}`) : []), ...(agentNames ?? [])],
    [model, agentNames],
  );
  // Which of the team's own entries the team pane opens on: set by a node's
  // "Edit ./name" link, which also clears the selection to show that pane.
  const [ownFocus, setOwnFocus] = useState<{ key: string }>();
  const editOwnAgent = useCallback((name: string) => {
    setSelectedId(null);
    setOwnFocus({ key: `agents/${name}` });
  }, []);
  // The runtime's decision models, for a team's own agents (RFC EE item 3):
  // read once a team that declares an agent is being edited.
  const [decisionModels, setDecisionModels] = useState<DecisionModelInfo[]>();
  const declaresOwnAgents = !!model && localNames(model, "agents").length > 0;
  useEffect(() => {
    if (!editable || !declaresOwnAgents || !dataLayer.listDecisionModels) return;
    let cancelled = false;
    dataLayer
      .listDecisionModels()
      .then((list) => !cancelled && setDecisionModels(list))
      // Without the listing the editor says less; nothing is blocked.
      .catch(() => !cancelled && setDecisionModels(undefined));
    return () => {
      cancelled = true;
    };
  }, [dataLayer, editable, declaresOwnAgents]);
  // Editing the team's own definitions (RFC DV). Content: each forks on save.
  const teamOwnEdit = useMemo(
    () => ({
      bodies: Object.fromEntries(LOCAL_KINDS.map((k) => [k, model ? localKind(model, k) : {}])) as Record<
        LocalKind,
        Record<string, JsonObject>
      >,
      onAdd: (kind: LocalKind, name: string) => {
        const why = model ? localNameError(model, kind, name, t) : t.canvas.noTeamLoaded;
        if (!why) setModel((m) => (m ? addLocal(m, kind, name) : m));
        return why;
      },
      onSet: (kind: LocalKind, name: string, body: JsonObject) => setModel((m) => (m ? setLocal(m, kind, name, body) : m)),
      onRemove: (kind: LocalKind, name: string) => setModel((m) => (m ? removeLocal(m, kind, name) : m)),
      onRename: (kind: LocalKind, from: string, to: string) => {
        const why = model ? localNameError(model, kind, to, t) : t.canvas.noTeamLoaded;
        if (!why) setModel((m) => (m ? renameLocal(m, kind, from, to) : m));
        return why;
      },
      focus: ownFocus,
      decisionModels,
    }),
    [model, ownFocus, decisionModels, t],
  );
  const teamOwn = useMemo(
    () => (model ? teamOwnEntries(model, doc.name ?? teamName ?? "", agentNames, t) : []),
    [model, agentNames, teamName, t],
  );
  const unsaved = doc.unsaved;
  const canRun = !readonly && !!dataLayer.runTeamDetached && canStart(session);
  // The End node the result belongs on: the one the runtime says the walk
  // reached (G14), so two endings of one team stay apart.
  const endedAt = result && result.walkRunId === walk?.walkRunId ? result.terminal : undefined;
  // Which way the walk went from a decision state, told from the states it
  // reached: the ones that started a run, and the End it finished at.
  const decisionWent = (stateId: string) => {
    if (!model || !walk) return undefined;
    const reached = new Set<string>(endedAt ? [endedAt] : []);
    for (const r of walk.members.values()) if (r.state) reached.add(r.state);
    return decisionTaken(model.edges.filter((e) => e.from === stateId), reached);
  };

  // The team's output channels (M3b). Keyed by what the panel uses, so an
  // ordinary graph edit — which rebuilds every view — does not re-peek them.
  const outputsAll = useMemo(() => outputChannels(channelViews), [channelViews]);
  const outputsKey = outputsAll.map((c) => `${c.channel}|${c.info?.scope ?? ""}|${c.declared}`).join(",");
  const outputsRef = useRef({ key: "", value: outputsAll });
  if (outputsRef.current.key !== outputsKey) outputsRef.current = { key: outputsKey, value: outputsAll };
  const outputs = outputsRef.current.value;
  // Bound to the stored team; absent until there is one, or on a host that
  // cannot read a team's own channel. Stable, so the panel does not re-peek.
  const peekOwnChannel = useMemo(() => {
    const peek = dataLayer.peekTeamChannel;
    return teamNameNow && peek ? (name: string, opts: { max?: number }) => peek(teamNameNow, name, opts) : undefined;
  }, [dataLayer, teamNameNow]);
  // New output can appear when a run settles, so that is when to re-peek.
  const outputRefresh = walk
    ? `${walk.walk?.status ?? ""}:${[...walk.members.values()].filter((r) => isTerminal(r.status)).length}`
    : "";
  const openStart = useCallback(() => {
    setStartError(undefined);
    setStartOpen(true);
  }, []);
  const variablesFrame = useMemo(
    () => (showVariables ? variableFrame(variableViews, measured) : undefined),
    [showVariables, variableViews, measured],
  );
  const flowNodes = useMemo(
    () =>
      model
        ? [
            // A Starter's runs are its agent's: counted on the agent node.
            ...toFlowNodes(model, findings, selectedId, measured, t).map((n) =>
              pulses?.has(n.id) && !dispatchesAgent(n.data.node)
                ? { ...n, data: { ...n.data, pulse: pulseLabel(pulses.get(n.id), t), held: pulses.get(n.id)!.held } }
                : n.id === endedAt && result
                  ? { ...n, data: { ...n.data, result: result.items } }
                  : plan && n.id === plan.input
                    ? { ...n, data: { ...n.data, ...(canRun ? { start: openStart } : {}) } }
                    : n,
            ).map((n) => {
              const phases = canArm ? armablePhases(n.data.node) : [];
              return phases.length
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      stops: {
                        phases: phases.map((phase) => ({ phase, armed: isArmed(armed, n.id, phase) })),
                        // `busy` too: a start in flight has already taken the set.
                        disabled: busy || stops.saving,
                        live,
                        onToggle: (phase: BreakPhase) => stops.toggle(n.id, phase),
                      },
                    },
                  }
                : n;
            }).map((n) => {
              const p = progressOf(progress, n.id);
              // A Starter's lines show on its agent node, where the run is.
              const lines = dispatchesAgent(n.data.node) ? undefined : runLines.get(n.id);
              // A Decision node's latest answer, kept after the walk ends.
              const last = n.data.node.kind === "decision" ? decisionsOf(decided, n.id)[0] : undefined;
              const routed = last ? handlerOf(n.data.node).route : undefined;
              const route = typeof routed === "string" ? routed : undefined;
              // The state's one working member: stopped, let go and written to
              // from the card. Not while looking at a finished walk's trace.
              const row = walk && live && !readonly && (dataLayer.holdRun || canChat) ? steerableRow(walk, n.id) : undefined;
              return p || lines || last || row
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      ...(row ? { member: { row, onHold: dataLayer.holdRun, onStop: dataLayer.stopRunTurn, ...(canChat ? { onChat: openChat } : {}) } } : {}),
                      ...(p ? { progress: p, current: p === "active" } : {}),
                      // Which entry of its state the walk is on, beside "now".
                      ...(p === "active" && counts?.state === n.id && counts.iteration
                        ? { round: { n: counts.iteration, ...(counts.iterationLimit ? { of: counts.iterationLimit } : {}) } }
                        : {}),
                      ...(lines ? { lines } : {}),
                      ...(last ? { decided: decisionFace(last, route, t) } : {}),
                    },
                  }
                : n;
            }),
            ...toAgentFlowNodes(agentViews, selectedId, measured).map((n) => {
              const state = n.data.view.state;
              const p = progressOf(progress, state);
              const lines = runLines.get(state);
              return pulses?.has(state) || p || lines
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      ...(pulses?.has(state) ? { pulse: pulseLabel(pulses.get(state), t), held: pulses.get(state)!.held } : {}),
                      ...(p ? { progress: p } : {}),
                      ...(lines ? { lines } : {}),
                    },
                  }
                : n;
            }),
            ...toChannelFlowNodes(channelViews, selectedId, measured),
            ...toBindingFlowNodes(bindingViews, selectedId, measured),
            ...(variablesFrame ? [toVariableFrameNode(variablesFrame, editable)] : []),
            ...(showVariables ? toVariableFlowNodes(variableViews, selectedId, measured) : []),
          ]
        : [],
    [model, findings, selectedId, measured, channelViews, bindingViews, variableViews, showVariables, variablesFrame, editable, agentViews, pulses, progress, runLines, decided, endedAt, result, plan, canRun, openStart, canArm, armed, live, busy, stops.saving, stops.toggle, counts, walk, readonly, dataLayer.holdRun, dataLayer.stopRunTurn, canChat, openChat],
  );
  // Control edges and the DERIVED data edges, in one array because xyflow takes
  // one. Data edges come second so a control edge wins the z-order where they
  // overlap: the walk's own graph is what an operator is editing, and the
  // channel wiring is context for it (decision C1).
  // Transitions can be switched off so the data row reads alone; they stay in
  // the definition either way. On by default: they are the walk's own graph.
  const [showTransitions, setShowTransitions] = useState(true);
  const flowEdges = useMemo(
    () =>
      model
        ? visibleEdges(
            [
              ...clearLabels(
                markTakes(markTaken(toFlowEdges(model, findings, measured), progress?.taken), counts?.takes),
                [...model.nodes, ...agentViews, ...channelViews, ...bindingViews, ...(showVariables ? variableViews : [])],
                measured,
              ),
              ...toLimitEdges(model),
              ...toDataEdges(channelViews, agentViews),
              ...toBindingEdges(bindingViews, model.nodes, measured),
              ...(showVariables ? toVariableEdges(variableViews, model.nodes, selectedId, measured) : []),
            ],
            showTransitions,
          ).map(withWholeStep)
        : [],
    [model, findings, measured, channelViews, bindingViews, variableViews, showVariables, selectedId, agentViews, showTransitions, progress, counts],
  );

  const selected = useMemo(
    () => model?.nodes.find((n) => n.id === selectedId) ?? null,
    [model, selectedId],
  );

  // ---- graph edits ----
  const onNodesChange = useCallback(
    (changeset: Iterable<NodeChange>) => {
      // xyflow 13 hands over a NodeChangeset (iterable), not an array. Copied
      // once: the setModel updater below reads it after this returns.
      const changes = Array.from(changeset);
      // Dimensions first, and OUTSIDE the editable gate: a read-only canvas
      // still needs a minimap, and measuring is not an edit.
      const sized: Record<string, { width: number; height: number }> = {};
      for (const c of changes) {
        if (c.type === "dimensions" && c.dimensions) sized[c.id] = c.dimensions;
      }
      if (Object.keys(sized).length) {
        // Same object back when nothing changed — see mergeMeasured; a fresh
        // object every time would loop through xyflow's re-measure.
        setMeasured((prev) => mergeMeasured(prev, sized));
      }

      // Selection too is not an edit, and a LIVE walk is exactly when the
      // operator selects a node to read its runs (M3b). It used to sit behind
      // the gate below, so nothing could be selected while a walk ran.
      for (const c of changes) {
        if (c.type === "select" && c.selected) setSelectedId(agentOwner(agentViewsRef.current, c.id) ?? c.id);
      }

      if (!editable) return;
      setModel((m) => {
        if (!m) return m;
        let dirty = m.layoutDirty;
        let nodes = m.nodes;
        let derivedPositions = m.derivedPositions;
        const states = new Set(m.nodes.map((n) => n.id));
        for (const c of changes) {
          if (c.type === "position" && c.position) {
            // Only a COMPLETED drag dirties the layout. Intermediate frames
            // would mark a definition changed the moment a pointer twitched.
            if (c.dragging === false) dirty = true;
            const pos = c.position;
            if (c.id === VARIABLE_FRAME_ID) {
              // The frame has no place of its own: its drag is the variables'.
              derivedPositions = moveVariables({ ...m, nodes, derivedPositions }, pos).derivedPositions;
            } else if (states.has(c.id)) {
              nodes = nodes.map((n) => (n.id === c.id ? { ...n, position: pos } : n));
            } else if (variableNodes(m).some((v) => v.id === c.id)) {
              derivedPositions = moveVariable({ ...m, nodes, derivedPositions }, c.id, pos).derivedPositions;
            } else {
              // A derived node (channel, agent): its position is presentation
              // too, kept beside the states' in layout.nodes under its key.
              derivedPositions = { ...(derivedPositions ?? {}), [c.id]: pos };
            }
          }
        }
        return nodes === m.nodes && dirty === m.layoutDirty && derivedPositions === m.derivedPositions
          ? m
          : { ...m, nodes, derivedPositions, layoutDirty: dirty };
      });
    },
    [editable],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!editable || !c.source || !c.target) return;
      // A data node dragged onto a state: its token goes into that state's
      // user input. Said out loud when it costs the state its hand-off.
      if (model) {
        const w = planDataWire(model, c, variableNodes(model), bindingNodes(model));
        if (w && losesHandoff(model, w)) {
          setStatus(t.canvas.ownInputNow(w.state));
        }
      }
      setModel((m) => {
        if (!m) return m;
        const vars = variableNodes(m);
        const binds = bindingNodes(m);
        const data = dataConnection(m, c, vars, binds);
        if (data === "invalid") return m;
        if (data === "data") {
          const w = planDataWire(m, c, vars, binds);
          return w ? applyDataWire(m, w) : m;
        }
        // A drag to or from a channel sets a name; a drag on a data handle is
        // never a transition. Classified against the model being updated, not
        // a render-time copy, so a fast second drag cannot act on stale views.
        const views = channelNodes(m, channels);
        const agents = agentNodes(m);
        const kind = connectionKind(m, views, c, agents);
        if (kind === "invalid") return m;
        if (kind === "wire") {
          const w = planWire(m, views, c, agents);
          return w ? applyWire(m, w) : m;
        }
        // A drag from an agent node is its Starter's transition.
        const from = transitionSource(agents, c.source);
        // A state's outbound labels must be unique, so a second edge from the
        // same source defaults to a distinct pushback rather than a duplicate
        // `success` the validator would immediately refuse.
        const used = new Set(m.edges.filter((e) => e.from === from).map((e) => e.on));
        // A decision state's edges are its answers: the next one without an
        // edge, then `success` for the rest. It signals no pushback.
        const source = m.nodes.find((x) => x.id === from);
        const on =
          source?.kind === "decision"
            ? nextDecisionEdge(handlerOf(source), used)
            : used.has("success")
              ? `pushback:${c.target}`
              : "success";
        if (on === undefined || used.has(on)) return m;
        return {
          ...m,
          edges: [...m.edges, { from, to: c.target!, on, raw: { from, to: c.target!, on } }],
        };
      });
    },
    [editable, channels, model, t],
  );

  // A routed option renamed in the questions editor: the transition waiting
  // for the old answer waits for the new one, instead of becoming an edge for
  // an answer that cannot come beside an answer with no edge.
  const relabelAnswer = useCallback(
    (stateId: string, from: string, to: string) => {
      if (!editable) return;
      setModel((m) => {
        if (!m) return m;
        const was = routeEdge(from);
        const now = routeEdge(to);
        if (!m.edges.some((e) => e.from === stateId && e.on === was) || m.edges.some((e) => e.from === stateId && e.on === now)) return m;
        return {
          ...m,
          edges: m.edges.map((e) => (e.from === stateId && e.on === was ? { ...e, on: now, raw: { ...e.raw, on: now } } : e)),
        };
      });
    },
    [editable, setModel],
  );

  const onEdgesDelete = useCallback(
    (deleted: { id: string }[]) => {
      if (!editable) return;
      const gone = new Set(deleted.map((e) => e.id));
      setModel((m) =>
        m ? { ...m, edges: m.edges.filter((e) => !gone.has(edgeId(e))) } : m,
      );
    },
    [editable],
  );

  const onNodesDelete = useCallback(
    (deleted: { id: string }[]) => {
      if (!editable) return;
      const gone = new Set(deleted.map((n) => n.id));
      setModel((m) => {
        if (!m) return m;
        // A placed channel nothing is wired to leaves the layout. xyflow only
        // offers to delete an unwired one (`deletable`), and removeChannel
        // refuses a wired one anyway.
        let next = m;
        for (const v of channelNodes(m, channels)) if (gone.has(v.id)) next = removeChannel(next, v);
        // The same for a placed Document or Memory nothing reads.
        for (const v of bindingNodes(m)) if (gone.has(v.id)) next = removeBinding(next, v);
        return {
          ...next,
          nodes: next.nodes.filter((n) => !gone.has(n.id)),
          // Drop the transitions that would otherwise dangle.
          edges: next.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
        };
      });
      setSelectedId(null);
    },
    [editable, channels],
  );

  const onPlaceChannel = useCallback(
    (name: string) => {
      if (!editable) return;
      setModel((m) => (m ? placeChannel(m, channelNodes(m, channels), name) : m));
    },
    [editable, channels],
  );

  // Place a Document or Memory node by name, to be wired by drag. Returns why
  // it cannot be placed, for the palette to show.
  const onPlaceBinding = useCallback(
    (kind: "document" | "memory", ref: string) => {
      const why = bindingRefError(kind, ref, t);
      if (why || !editable) return why;
      setModel((m) => (m ? placeBinding(m, bindingNodes(m), kind, ref).model : m));
      setSelectedId(bindingNodeId({ kind, ref: ref.trim() }));
      return undefined;
    },
    [editable],
  );

  // The channel panel's "grant" action: adds the sides a channel needs to the
  // team ACL. Authority, so it is an explicit click and forks on save.
  const onGrantChannel = useCallback(
    (channel: string, sides: ChannelSide[]) => {
      if (!editable) return;
      setModel((m) => (m ? { ...m, channelsPatch: withGrant(teamChannels(m), channel, sides) } : m));
    },
    [editable],
  );

  // Feedback while dragging: xyflow greys out a target the drop would refuse.
  const isValidConnection = useCallback(
    (c: { source: string | null; target: string | null; sourceHandle?: string | null; targetHandle?: string | null }) =>
      !!model &&
      (dataConnection(model, c, variableViews, bindingViews) ?? connectionKind(model, channelViews, c, agentViews)) !== "invalid",
    [model, channelViews, agentViews, variableViews, bindingViews],
  );

  const onPatch = useCallback(
    (fields: Record<string, Json | undefined>) => {
      setModel((m) =>
        m
          ? { ...m, nodes: m.nodes.map((n) => (n.id === selectedId ? patchHandler(n, fields) : n)) }
          : m,
      );
    },
    [selectedId],
  );

  // ---- the Decision lab (RFC EE item 1) ----
  // Opened on a Decision node it starts from that node's questions and
  // `about`, taken once, when it opens: the lab is a scratch copy, and what it
  // ends up with is written back only by "Use on <node>".
  const [labOpen, setLabOpen] = useState(false);
  const [labSeed, setLabSeed] = useState<DecisionLabSeed>({});
  const openLab = () => {
    const h = selected?.kind === "decision" ? handlerOf(selected) : undefined;
    const asObj = (v: Json | undefined) => (typeof v === "object" && v !== null && !Array.isArray(v) ? v : undefined);
    setLabSeed(h ? { nodeId: selected!.id, questions: asObj(h.questions), about: asObj(h.about) } : {});
    setLabOpen(true);
  };
  const applyLabQuestions = useCallback(
    (nodeId: string, questions: JsonObject) => {
      setModel((m) => (m ? { ...m, nodes: m.nodes.map((n) => (n.id === nodeId && n.kind === "decision" ? patchHandler(n, { questions }) : n)) } : m));
      setStatus(t.canvas.labWritten(nodeId));
    },
    [setModel],
  );

  const onChannelsChange = useCallback((next: TeamChannels) => {
    setModel((m) => (m ? { ...m, channelsPatch: next } : m));
  }, []);

  const onWalkHooksChange = useCallback((next: JsonObject | undefined) => {
    setModel((m) => (m ? { ...m, walkHooksPatch: { hooks: next } } : m));
  }, []);

  // Loop limits: a state's own keys, and its transitions' entries.
  const setStateLimit = useCallback((id: string, limit: LoopLimit) => {
    setModel((m) => (m ? { ...m, nodes: m.nodes.map((n) => (n.id === id ? patchState(n, limitPatch("max_iterations", limit)) : n)) } : m));
  }, []);
  const setEdgeLimit = useCallback((index: number, limit: LoopLimit) => {
    setModel((m) => (m ? { ...m, edges: m.edges.map((e, i) => (i === index ? patchEdge(e, limitPatch("max_takes", limit)) : e)) } : m));
  }, []);

  const onRename = useCallback(
    (next: string) => {
      setModel((m) => {
        if (!m || !selectedId) return m;
        return {
          // A limit's route names a state too.
          ...renameInRoutes(m, selectedId, next),
          entry: m.entry === selectedId ? next : m.entry,
          nodes: renameInRoutes(m, selectedId, next).nodes.map((n) =>
            n.id === selectedId
              ? { ...n, id: next, statePatch: { ...(n.statePatch ?? {}), state: next } }
              : n,
          ),
          // A rename has to carry the transitions with it, or every edge the
          // node was part of silently stops resolving.
          edges: renameInRoutes(m, selectedId, next).edges.map((e) =>
            e.from === selectedId || e.to === selectedId
              ? {
                  ...e,
                  from: e.from === selectedId ? next : e.from,
                  to: e.to === selectedId ? next : e.to,
                  raw: {
                    ...e.raw,
                    from: e.from === selectedId ? next : e.from,
                    to: e.to === selectedId ? next : e.to,
                  },
                }
              : e,
          ),
        };
      });
      setSelectedId(next);
    },
    [selectedId],
  );

  // A team's declared variables (`vars`, RFC DV): declare, set a default,
  // remove. Content: each forks on save.
  const declareVar = useCallback(
    (name: string) => editable && setModel((m) => (m ? declareVariable(m, name) : m)),
    [editable],
  );
  const setVarDefault = useCallback(
    (name: string, value: string) => editable && setModel((m) => (m ? setVariableDefault(m, name, value) : m)),
    [editable],
  );
  const undeclareVar = useCallback(
    (name: string) => {
      if (!editable) return;
      setModel((m) => (m ? undeclareVariable(m, name) : m));
    },
    [editable],
  );

  // Placing a node from the palette (C12). Replaces "Add state": the operator
  // picks a ROLE, and which `states[]` kind that compiles to is the wire
  // format's business, not theirs.
  const placeNode = useCallback(
    (entry: PaletteEntry) => {
      if (!editable || !model) return;
      if (entry.variable) {
        // A variable is not a state: a new one is declared in the team's
        // `vars`, with an empty default the Start dialog lets you change.
        const name = nextVariableName(variableViews);
        declareVar(name);
        // Placed while variables are hidden, it would look as if nothing happened.
        setShowVariables(true);
        setSelectedId(variableNodeId(name));
        return;
      }
      const raw = newStateRaw(model, entry);
      if (entry.kind === "input") {
        // The Input node is the walk's ENTRY, wired into the old one — placed
        // loose it was unreachable and a dead end (RFC CZ "The Input node").
        const placed = placeInput(model, raw, [...channelViews, ...agentViews].map((v) => v.position));
        if (placed.existing) setStatus(t.canvas.inputExists);
        else setModel(placed.model);
        setSelectedId(placed.id);
        return;
      }
      const id = String(raw.state);
      setModel((m) => {
        if (!m) return m;
        // Stagger below the existing nodes rather than stacking every new one
        // at the same point, which made placing three in a row look like one.
        const y = 40 + m.nodes.length * 30;
        return {
          ...m,
          layoutDirty: true,
          nodes: [
            ...m.nodes,
            {
              id,
              kind: entry.kind ?? "",
              opaque: false,
              position: { x: 40, y },
              raw,
            },
          ],
          // The FIRST node placed into an empty graph becomes the entry, or the
          // definition is invalid the moment it is created and the operator has
          // to discover a field that is not on any node.
          entry: m.entry || id,
        };
      });
      // Select it: a freshly placed node is invalid until configured, and the
      // inspector is where that gets fixed.
      setSelectedId(id);
    },
    [editable, model, channelViews, agentViews, variableViews, declareVar],
  );

  const layoutMenu = useRef<HTMLDetailsElement>(null);
  const applyLayout = (pattern: LayoutPattern, options?: ArrangeOptions) => {
    if (layoutMenu.current) layoutMenu.current.open = false;
    if (!editable) return;
    setModel((m) => (m ? rearrange(m, pattern, options) : m));
    // The new shape can lie outside what is on screen. After the frame that
    // hands the graph its new positions.
    requestAnimationFrame(() => void fitView());
  };

  // ---- save ----
  const save = useCallback(async () => {
    if (!model || !editable) return;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      const r = await doc.save();
      if (!r.ok) {
        setError(r.error);
        return;
      }
      // Saving puts the version in force. When it could not, say that the
      // version exists and the team still runs the one before it.
      setStatus(r.active ? t.canvas.savedActive(r.saved.version) : t.canvas.saved(r.saved.version));
      if (r.active === false) {
        setError(
          t.canvas.notActivated(r.saved.version, r.activeError ?? t.canvas.unknownError),
        );
      }
      onSaved?.(r.saved);
      // A save the runtime accepted can still be a team no walk can run (an
      // agent that does not resolve, say). Asked once, right after the save.
      if (dataLayer.verifyTeam) {
        const c = await doc.check();
        if (c.ok) setChecked({ key: contentKey(model), check: c.check });
      }
    } finally {
      setBusy(false);
    }
  }, [doc, model, onSaved, editable, dataLayer]);

  const runCheck = useCallback(async () => {
    if (!model) return;
    const key = contentKey(model);
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      const r = await doc.check();
      if (r.ok) setChecked({ key, check: r.check });
      else {
        setChecked(undefined);
        setError(r.error);
      }
    } finally {
      setBusy(false);
    }
  }, [doc, model]);

  // ---- building a team by hand (RFC DX phase 4) ----
  const [dialog, setDialog] = useState<"saveAs" | "import" | null>(null);
  const [saveAsError, setSaveAsError] = useState<string>();
  const fileMenu = useRef<HTMLDetailsElement>(null);
  const openDialog = (d: "saveAs" | "import") => {
    if (fileMenu.current) fileMenu.current.open = false;
    setSaveAsError(undefined);
    setDialog(d);
  };

  const saveAs = useCallback(
    async (name: string) => {
      setBusy(true);
      setSaveAsError(undefined);
      try {
        const r = await doc.saveAs(name);
        if (!r.ok) {
          setSaveAsError(r.error);
          return;
        }
        setDialog(null);
        setError(undefined);
        setStatus(t.canvas.created(r.saved.name));
        onSaved?.(r.saved);
      } finally {
        setBusy(false);
      }
    },
    [doc, onSaved],
  );

  const importDef = useCallback(
    (def: JsonObject) => {
      let next = fromDefinition(def);
      // A definition written by hand has no positions; one exported from a
      // canvas keeps its own.
      if (needsAutoLayout(next)) next = withLayout(next, autoLayout(next), true);
      setModel(next);
      setSelectedId(null);
      setDialog(null);
      setError(undefined);
      setStatus(t.canvas.imported);
    },
    [setModel],
  );

  // What Copy and Download give: the text as the operator typed it while the
  // JSON view is open, otherwise the draft as a save would write it.
  const exportText = () =>
    view !== "canvas" && !jsonDraft.error ? jsonDraft.text : model ? formatDefinition(viewDefinition(model)) : "";

  const copyJson = async () => {
    if (fileMenu.current) fileMenu.current.open = false;
    try {
      await navigator.clipboard.writeText(exportText());
      setStatus(t.canvas.copied);
    } catch (e) {
      setError(t.canvas.copyFailed(msg(e)));
    }
  };

  const downloadJson = () => {
    if (fileMenu.current) fileMenu.current.open = false;
    const url = URL.createObjectURL(new Blob([exportText()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName(doc.name);
    a.click();
    URL.revokeObjectURL(url);
  };

  // ---- running ----
  // The last start that did not come back with a walk: retried with its own
  // key, so the runtime answers with the walk it may already have started
  // (lib/startKey.ts).
  const pendingStart = useRef<StartAttempt | undefined>(undefined);
  const startRun = useCallback(async (form?: FormResult, vars?: Record<string, string>, limits?: RunLimits) => {
    if (!model || !dataLayer.runTeamDetached || !canStart(session)) return;
    const name = doc.name;
    if (!name) {
      setError(t.canvas.noTeamLoadedTitle);
      return;
    }
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      // Pruned here rather than as the graph is edited: an undone delete keeps
      // its stop, and one stale stop would have the whole start refused.
      const breakpoints = canArm ? pruneArmed(session.armed, model) : [];
      // By def_id, never by name: Save-then-Run would otherwise execute the
      // PREVIOUS version, and the difference is invisible on screen.
      const target = {
        defId: doc.parentDefId ?? undefined,
        ...(form ? { input: form.input } : {}),
        ...(vars ? { vars } : {}),
        ...(breakpoints.length ? { breakpoints } : {}),
        ...(limits ? { limits } : {}),
      };
      const attempt = startAttempt(pendingStart.current, startPrint(target), newStartKey);
      pendingStart.current = attempt;
      const started = await dataLayer.runTeamDetached({ ...target, idempotencyKey: attempt.key });
      if (!started?.run_id) {
        // A host that quietly fell back to a blocking run returns a trace with
        // no handle. Refusing is the honest outcome: every live surface in Run
        // mode addresses that run id, so without one there is nothing to show.
        setError(
          t.canvas.noRunId,
        );
        return;
      }
      // It came back with a walk: the next press is a new start.
      pendingStart.current = undefined;
      dispatchSession({ t: "armed", armed: breakpoints });
      dispatchSession({ t: "start", runId: started.run_id, debug: breakpoints.length > 0 });
      setStartOpen(false);
      if (started.deduplicated) {
        setStatus(t.canvas.alreadyStarted);
      }
    } catch (e) {
      if (form) setStartError(t.canvas.startFailed(msg(e)));
      else setError(t.canvas.runStartFailed(msg(e)));
    } finally {
      setBusy(false);
    }
  }, [dataLayer, model, session, canArm, doc.name, doc.parentDefId]);

  const backToEdit = useCallback(() => {
    // Explicit, and it DISCARDS the trace — never automatic on finish, because
    // the most useful moment to read a failed run is right after it fails.
    dispatchSession({ t: "toEdit" });
    setStatus(undefined);
  }, []);

  const abort = abortAvailability(session, !!dataLayer.cancelWalk, t);

  // The session ends only on the runtime's answer. Ending it locally first
  // would show "aborted" over a walk that is still spending tokens whenever
  // the cancel fails — an older runtime 409s it.
  const abortWalk = useCallback(async () => {
    const runId = session.runId;
    if (readonly || !dataLayer.cancelWalk || !runId || !isLive(session)) return;
    setBusy(true);
    setError(undefined);
    try {
      const { stopped } = await dataLayer.cancelWalk(runId, "aborted from the team canvas");
      if (stopped) {
        dispatchSession({ t: "ended", status: "aborted" });
        setStatus(t.canvas.aborted(runId));
      } else {
        // Nothing in flight: it ended on its own before the cancel arrived,
        // and this surface did not see how.
        dispatchSession({ t: "ended", status: "unknown" });
        setStatus(t.canvas.alreadyEnded(runId));
      }
    } catch (e) {
      setError(t.canvas.stopFailed(msg(e)));
    } finally {
      setBusy(false);
    }
  }, [dataLayer, session]);

  const errorCount = findings.filter((f) => f.level === "error").length;
  // Not while the JSON has an error, or an edit to it has not reached the
  // team yet: Save would send something other than what is on screen.
  const saveable = !!model && canSave(findings) && !busy && !jsonDraft.error && !jsonDraft.pending;
  // A finding opens where it is: its node on the canvas, its line in the JSON.
  const showFinding = (f: Finding) => {
    if (f.nodeId !== undefined && view !== "json") setSelectedId(f.nodeId);
    const at = view !== "canvas" ? jsonDraft.offsetOf(f) : undefined;
    if (at !== undefined) jsonHandle.current?.goto(at);
  };

  // The column right of the graph: a bar to resize it by, then what it shows.
  // The lab was opened by name, so it shows even when the column is closed.
  const sideSlot = (content: ReactNode) => {
    if (!content || !(sidePanel.open || labOpen)) return null;
    const chat = !labOpen && sideTab === "chat" && isValidElement(content) && content.type === RunChatColumn;
    const panel = chat ? chatPanel : sidePanel;
    const own = chat ? SIDE_LIMITS.chat : SIDE_LIMITS.side;
    return (
      <>
        <Splitter
          axis="x"
          label={t.panels.resizeSide}
          min={SIDE_LIMITS.min}
          max={SIDE_LIMITS.max}
          size={() => sideRef.current?.offsetWidth ?? panel.size ?? own}
          held={panel.size}
          onChange={(next) => {
            if (next.open) return panel.set(next);
            // The width is the content's own; the column is one switch.
            if ("size" in next) panel.set({ ...next, open: true });
            sidePanel.set({ open: false });
          }}
          onReset={panel.reset}
        />
        <div className="lb-wf-side" ref={sideRef} style={{ width: panel.size ?? own }} data-testid="side-panel">
          {content}
        </div>
      </>
    );
  };

  return (
    <HoldAskedContext.Provider value={holdAsked}>
    <div
      className={["loomboard-workflow", className].filter(Boolean).join(" ")}
      data-theme={theme}
    >
      <div className="lb-wf-toolbar">
        <strong className="lb-wf-toolbar__name">{doc.name ?? (template !== undefined && model ? t.teamFile.newTeam : "—")}</strong>
        {/* Shown while the JSON has an error too, disabled: "Save is off" is
            information the operator needs (decision 4). */}
        {!readonly && teamEditable && (
          <>
            {/* One name for both menus: the browser closes one as the other
                opens, or their lists would lie over each other. */}
            <details className="lb-wf-menu" name="lb-wf-menu" ref={layoutMenu}>
              <summary
                className="lb-wf-btn lb-wf-btn--icon lb-wf-tip"
                data-tip={t.canvas.layout}
                data-tip-side="bottom"
                // A summary cannot be disabled: it is said, and it does not open.
                aria-disabled={!model || !editable}
                onClick={(e) => {
                  if (!model || !editable) e.preventDefault();
                }}
              >
                <LayoutGrid size={16} aria-hidden="true" />
                <span className="lb-wf-sr">{t.canvas.layout}</span>
              </summary>
              <div className="lb-wf-menu__items">
                {ARRANGEMENTS.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    className="lb-wf-btn"
                    onClick={() => applyLayout(a.pattern, "options" in a ? a.options : undefined)}
                    disabled={!model || !editable}
                  >
                    {t.canvas.layouts[a.name]}
                  </button>
                ))}
              </div>
            </details>
            {doc.name ? (
              <button
                className="lb-wf-btn lb-wf-btn--primary"
                onClick={save}
                disabled={!saveable}
                title={t.canvas.saveTitle}
              >
                <Save size={15} aria-hidden="true" />
                {busy ? t.canvas.saving : t.canvas.saveNew}
              </button>
            ) : (
              // A team that is not stored yet has no version to add to.
              <button className="lb-wf-btn lb-wf-btn--primary" onClick={() => openDialog("saveAs")} disabled={!saveable}>
                {t.canvas.createTeam}
              </button>
            )}
          </>
        )}

        {!readonly && teamEditable && dataLayer.verifyTeam && (
          <ToolButton
            icon={ShieldCheck}
            label={t.canvas.check.button}
            hint={t.canvas.checkTitle}
            onClick={() => void runCheck()}
            // Not while the JSON has an error or an unapplied edit: the check
            // would be about something other than what is on screen.
            disabled={!model || busy || !!jsonDraft.error || jsonDraft.pending}
          />
        )}

        {!readonly && dataLayer.decide && (
          <ToolButton
            icon={FlaskConical}
            label={t.canvas.lab}
            hint={t.canvas.labTitle}
            aria-pressed={labOpen}
            onClick={() => (labOpen ? setLabOpen(false) : openLab())}
          />
        )}

        {model && (
          <details className="lb-wf-menu" name="lb-wf-menu" ref={fileMenu}>
            <summary className="lb-wf-btn lb-wf-btn--icon lb-wf-tip" data-tip={t.canvas.teamFile} data-tip-side="bottom">
              <FolderOpen size={16} aria-hidden="true" />
              <span className="lb-wf-sr">{t.canvas.teamFile}</span>
            </summary>
            <div className="lb-wf-menu__items">
              {!readonly && doc.name && (
                <button type="button" className="lb-wf-btn" onClick={() => openDialog("saveAs")} disabled={!saveable}>
                  {t.canvas.saveAs}
                </button>
              )}
              {!readonly && (
                <button type="button" className="lb-wf-btn" onClick={() => openDialog("import")} disabled={!editable}>
                  {t.canvas.import}
                </button>
              )}
              <button type="button" className="lb-wf-btn" onClick={() => void copyJson()} disabled={!!jsonDraft.error}>
                {t.canvas.copyJson}
              </button>
              <button type="button" className="lb-wf-btn" onClick={downloadJson} disabled={!!jsonDraft.error}>
                {t.canvas.downloadJson}
              </button>
            </div>
          </details>
        )}

        {!readonly && dataLayer.runTeamDetached && canStart(session) && (
          <button
            className="lb-wf-btn"
            // A team with an Input node starts from its form.
            onClick={() => (plan || declaresVars || ownLimits ? openStart() : void startRun())}
            disabled={!model || busy || errorCount > 0 || !doc.name}
            title={
              !doc.name
                ? t.canvas.runNeedsTeam
                : errorCount > 0
                  ? t.canvas.runNeedsValid
                  : t.canvas.runTitle
            }
          >
            <Play size={15} aria-hidden="true" />
            {t.canvas.run}
          </button>
        )}

        {!readonly &&
          isLive(session) &&
          (abort.available ? (
            <ToolButton icon={Square} label={t.canvas.abort} onClick={abortWalk} disabled={busy} />
          ) : (
            // Shown-and-disabled rather than hidden: "why can I not stop this"
            // is the question an operator will actually have, and the tooltip
            // is the answer.
            <ToolButton icon={Square} label={t.canvas.abort} hint={abort.reason} disabled />
          ))}

        {armed.length > 0 && (
          <>
            <span className="lb-wf-badge lb-wf-badge--stops" data-testid="stops-count">
              {t.stops.count(armed.length)}
            </span>
            <ToolButton
              icon={CircleOff}
              label={t.stops.clear}
              hint={live ? `${t.stops.clearTitle} ${t.stops.releasesHeld}` : t.stops.clearTitle}
              onClick={stops.clear}
              disabled={busy || stops.saving}
            />
          </>
        )}

        {entryChannel && dataLayer.publishChannel && (
          <ToolButton
            icon={Send}
            label={composing ? t.canvas.hidePublish : t.canvas.publish}
            hint={t.canvas.publishTitle(entryChannel)}
            aria-pressed={composing}
            onClick={() => setComposing((c) => !c)}
          />
        )}

        {canReturnToEdit(session) && (
          <ToolButton icon={Pencil} label={t.canvas.back} hint={t.canvas.backTitle} onClick={backToEdit} />
        )}

        <ToolButton
          icon={Spline}
          label={t.canvas.transitions}
          hint={t.canvas.transitionsTitle}
          aria-pressed={showTransitions}
          onClick={() => setShowTransitions((on) => !on)}
        />
        <ToolButton
          icon={Variable}
          label={t.canvas.variables}
          hint={t.canvas.variablesTitle}
          aria-pressed={showVariables}
          onClick={() => {
            // A hidden variable cannot stay selected: the Inspector would edit
            // something that is not on screen.
            if (showVariables && variableViews.some((v) => v.id === selectedId)) setSelectedId(null);
            setShowVariables(!showVariables);
          }}
        />

        {!readonly && view !== "json" && (
          <ToolButton
            icon={PanelRight}
            label={t.panels.side}
            hint={t.panels.hint}
            aria-pressed={sidePanel.open}
            onClick={sidePanel.toggle}
          />
        )}
        {walk && view !== "json" && (
          <ToolButton icon={PanelBottom} label={t.panels.bottom} hint={t.panels.hint} aria-pressed={traceOpen} onClick={toggleTrace} />
        )}

        <div className="lb-wf-views" role="group" aria-label={t.canvas.view}>
          {(["canvas", "json", "split"] as const).map((v) => (
            <ToolButton
              key={v}
              icon={v === "canvas" ? Network : v === "json" ? Braces : Columns2}
              label={v === "canvas" ? t.canvas.views.canvas : v === "json" ? t.canvas.views.json : t.canvas.views.split}
              aria-pressed={view === v}
              onClick={() => setView(v)}
            />
          ))}
        </div>

        <span className="lb-wf-toolbar__spacer" />
        {listTeamWalks && <WalkPicker list={listTeamWalks} current={session.runId} onPick={openWalk} reloadKey={`${session.runId}:${session.phase}`} />}
        <RunHeader session={session} walk={walk} active={activeStates} />
        {errorCount > 0 && (
          <span className="lb-wf-badge lb-wf-badge--error">
            {t.canvas.problems(errorCount)}
          </span>
        )}
        {status && <span className="lb-wf-badge lb-wf-badge--ok">{status}</span>}
      </div>

      {(error ?? doc.loadError) && <div className="lb-wf-error">{error ?? doc.loadError}</div>}
      {walkNote && (
        <div className="lb-wf-finding lb-wf-finding--info lb-wf-walknote" role="status">
          {walkNote}
        </div>
      )}

      {!readonly && parked.pause && (
        <PauseBar
          // Per pause, so the count starts again at 1.
          key={parked.pause.id}
          pause={parked.pause}
          sent={parked.sent}
          busy={parked.busy}
          error={parked.error}
          onAnswer={parked.answer}
        />
      )}

      {dialog === "saveAs" && (
        <SaveAsDialog
          from={doc.name}
          busy={busy}
          error={saveAsError}
          onSave={(name) => void saveAs(name)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "import" && editable && <ImportDialog onImport={importDef} onClose={() => setDialog(null)} />}

      {startOpen && (plan || declaresVars || ownLimits) && model && (
        <InputDialog
          fields={plan ? inputFields(model.nodes.find((n) => n.id === plan.input)!) : []}
          vars={savedVars}
          limits={limitRows}
          listDocuments={dataLayer.listDocuments}
          listChunks={dataLayer.listChunks}
          busy={busy}
          blocked={
            unsaved
              ? t.canvas.startNeedsSave
              : !canRun
                ? t.canvas.startNeedsEdit
                : undefined
          }
          error={startError}
          onStart={(form, vars, limits) => void startRun(form, vars, limits)}
          onClose={() => setStartOpen(false)}
        />
      )}

      {composing && entryChannel && dataLayer.publishChannel && (
        <PublishComposer
          channel={entryChannel}
          info={channels?.find((c) => c.name === entryChannel)}
          channelsLoaded={channels !== undefined}
          loadedDefId={doc.parentDefId ?? undefined}
          activeDefId={doc.activeDefId}
          disabled={busy}
          onPublish={(payload, scope) => dataLayer.publishChannel!(entryChannel, payload, { scope })}
          onClose={() => setComposing(false)}
        />
      )}

      {jsonDraft.error && (
        <div className="lb-wf-json-banner" role="alert">
          {t.canvas.jsonBroken(jsonDraft.error.position.line, jsonDraft.error.position.column, jsonDraft.error.message)}
        </div>
      )}

      <div className={`lb-wf-body lb-wf-body--${view}`}>
        {view !== "json" && editable && (
          <Palette
            onPlace={placeNode}
            disabled={!model || busy}
            onPlaceChannel={onPlaceChannel}
            channelNames={[...(model ? localNames(model, "channels").map((n) => `./${n}`) : []), ...(channels?.map((c) => c.name) ?? [])]}
            onPlaceBinding={onPlaceBinding}
          />
        )}

        {view !== "json" && (
        <div className="lb-wf-graph-column">
        <div className={`lb-wf-graph${editable ? "" : " is-locked"}`}>
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            onNodesDelete={onNodesDelete}
            onEdgesDelete={onEdgesDelete}
            onPaneClick={() => setSelectedId(null)}
            nodesDraggable={editable}
            nodesConnectable={editable}
            elementsSelectable
            fitView
            // A channel pipeline is one long row (channel, Starter, agent per
            // stage); the default 0.5 floor left fit-view unable to show all
            // of it beside the palette and inspector.
            minZoom={0.2}
            proOptions={{ hideAttribution: false }}
          >
            <Background />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              ariaLabel={t.canvas.overview}
              // The size goes in as a prop: xyflow draws its svg to it. Set in
              // CSS alone, the box shrank and the drawing ran out of its side.
              style={MINIMAP_SIZE}
              // nodeClassName rather than nodeColor: the minimap's node fills
              // then live in styles.css alongside every other colour, so they
              // follow the theme instead of needing a palette hardcoded here
              // that would drift. Without ANY of this the default fill is a
              // near-white grey on a white mask — the minimap renders as an
              // empty box, which is how it shipped.
              nodeClassName={minimapClass}
            />
            {chatRow?.state && dataLayer.watchRunChat && dataLayer.sendRunMessage && (
              // A card over the canvas's corner, not tied to the node's place:
              // at the node it would leave the view with it, and be cut by
              // the canvas's edge on a graph that fills it.
              <Panel position="top-right" className="lb-wf-chat-panel">
                <MemberChat
                  key={chatRow.runId}
                  row={chatRow}
                  watch={dataLayer.watchRunChat}
                  send={dataLayer.sendRunMessage}
                  holdRun={dataLayer.holdRun}
                  stopRun={dataLayer.stopRunTurn}
                  onClose={() => setChatRunId(undefined)}
                />
              </Panel>
            )}
          </ReactFlow>
        </div>
        {walk && (
          <WalkTracePanel
            panelRef={traceRef}
            height={tracePanel.size}
            splitter={
              <Splitter
                axis="y"
                label={t.panels.resizeTrace}
                min={TRACE_LIMITS.min}
                max={TRACE_LIMITS.max}
                size={() => traceRef.current?.offsetHeight ?? tracePanel.size ?? TRACE_LIMITS.min}
                held={tracePanel.size}
                onChange={(next) => {
                  if (next.open) return tracePanel.set(next);
                  if ("size" in next) tracePanel.set({ ...next, open: true });
                  toggleTrace();
                }}
                onReset={tracePanel.reset}
              />
            }
            view={walk}
            open={traceOpen}
            onToggle={toggleTrace}
            selectedState={selectedId ?? undefined}
            onSelect={onTraceSelect}
            usage={usage}
          />
        )}
        </div>
        )}

        {view !== "canvas" && (
          <TeamJsonView
            text={jsonDraft.text}
            onChange={jsonDraft.onTextChange}
            readOnly={!teamEditable}
            diagnostics={jsonDraft.diagnostics}
            foldAt={jsonDraft.layoutOffset}
            onCursor={onJsonCursor}
            handle={jsonHandle}
          />
        )}

        {sideSlot(labOpen && dataLayer.decide ? (
          // The lab takes the right column while it is open, in every view: it
          // works on questions, not on the graph.
          <DecisionLab
            key={labSeed.nodeId ?? ""}
            decide={dataLayer.decide}
            listDecisionModels={dataLayer.listDecisionModels}
            seed={labSeed}
            onApply={editable && labSeed.nodeId ? (questions) => applyLabQuestions(labSeed.nodeId!, questions) : undefined}
            onClose={() => setLabOpen(false)}
          />
        ) : view === "json" ? null : !readonly && renderRunChat && walk && selected && sideTab === "chat" && rowsForState(walk, selected.id).length > 0 ? (
          <RunChatColumn
            key={selected.id}
            state={selected.id}
            rows={withDescendants(walk, rowsForState(walk, selected.id))}
            renderRunChat={renderRunChat}
            onDetails={() => setSideTab("details")}
            focusRun={focusRun}
            reviewRun={dataLayer.reviewRun}
            holdRun={dataLayer.holdRun}
            stopRun={dataLayer.stopRunTurn}
            readHeldAnswer={dataLayer.readHeldAnswer}
          />
        ) : !readonly && (
          <Inspector
            node={selected}
            findings={findings}
            agentNames={agentChoices}
            teamOwn={teamOwn}
            teamOwnEdit={editable ? teamOwnEdit : undefined}
            onEditOwnAgent={editable ? editOwnAgent : undefined}
            disabled={busy || !editable}
            watching={session.runId !== undefined && !editable}
            onPatch={onPatch}
            onRename={onRename}
            channels={model ? teamChannels(model) : undefined}
            onChannelsChange={onChannelsChange}
            onGrantChannel={editable ? onGrantChannel : undefined}
            onReleaseChannel={canRelease ? releaseHeld : undefined}
            walkHooks={model ? walkHooks(model) : undefined}
            onWalkHooksChange={onWalkHooksChange}
            channel={channelViews.find((v) => v.id === selectedId) ?? null}
            binding={bindingViews.find((v) => v.id === selectedId) ?? null}
            variable={variableViews.find((v) => v.id === selectedId) ?? null}
            onDeclareVariable={editable ? declareVar : undefined}
            onSetVariableDefault={editable ? setVarDefault : undefined}
            onUndeclareVariable={editable ? undeclareVar : undefined}
            runs={
              walk && selected ? (
                <>
                  {renderRunChat && rowsForState(walk, selected.id).length > 0 && (
                    <button type="button" className="lb-wf-btn" onClick={() => setSideTab("chat")}>
                      {t.canvas.conversation}
                    </button>
                  )}
                  <RunsPanel
                    rows={rowsForState(walk, selected.id)}
                    readRun={dataLayer.readRun}
                    readRunPrompt={dataLayer.readRunPrompt}
                    childrenOf={(runId) => childRows(walk, runId)}
                    focusRun={focusRun}
                    reviewRun={dataLayer.reviewRun}
                    holdRun={dataLayer.holdRun}
                    chatRun={canChat ? openChat : undefined}
                    readHeldAnswer={dataLayer.readHeldAnswer}
                    noRuns={selected.kind === "decision" ? <DecisionWalkNote visits={decisionsOf(decided, selected.id)} taken={decisionWent(selected.id)} /> : undefined}
                  />
                </>
              ) : undefined
            }
            result={
              selected && result && selected.id === endedAt ? (
                <ResultPanel items={result.items} readChunk={dataLayer.readChunk} onOpenDocument={onOpenDocument} />
              ) : undefined
            }
            limits={
              model && selected && !selected.opaque && selected.kind !== "terminal" ? (
                <LimitsPanel
                  model={model}
                  node={selected}
                  disabled={busy || !editable}
                  onStateLimit={(l) => setStateLimit(selected.id, l)}
                  onEdgeLimit={setEdgeLimit}
                />
              ) : undefined
            }
            form={
              selected && !selected.opaque && (selected.kind === "input" || isInputStarter(selected)) ? (
                <InputFieldsPanel
                  fields={inputFields(selected)}
                  disabled={busy || !editable}
                  // An emptied variable map comes back `undefined`, removing it.
                  onChange={(fs) => onPatch(fieldsPatch(selected, fs))}
                />
              ) : selected && selected.kind === "decision" ? (
                <DecisionQuestionsEditor
                  handler={handlerOf(selected)}
                  edges={model?.edges.filter((e) => e.from === selected.id)}
                  disabled={busy || !editable}
                  onPatch={onPatch}
                  onRenameAnswer={(from, to) => relabelAnswer(selected.id, from, to)}
                />
              ) : undefined
            }
          />
        ))}
      </div>

      {/* One bounded, scrolling area for everything under the graph: each
          panel is useful, and together they must not squeeze the graph out. */}
      <div className="lb-wf-below">
        {dataLayer.peekChannel && outputs.length > 0 && (
          <OutputPanel
          channels={outputs}
          peekChannel={dataLayer.peekChannel}
          peekTeamChannel={peekOwnChannel}
          teamChannelsListed={ownChannels !== undefined}
          refreshKey={outputRefresh}
        />
        )}

        {check && (
          <div className={`lb-wf-check lb-wf-check--${checkSummary(check, t).tone}`} role="status" data-testid="runtime-check">
            <strong>{t.canvas.check.title}</strong> {checkSummary(check, t).text}
            {runtime.alsoListed > 0 && (
              <span className="lb-wf-team__hint">
                {" "}
                {t.canvas.check.alsoListed(runtime.alsoListed, runtime.alsoListed === (check.issues ?? []).length)}
              </span>
            )}
            {runtimeFindings.length > 0 && (
              <ul className="lb-wf-findings">
                {runtimeFindings.map((f, i) => (
                  <li key={i} className={`lb-wf-finding lb-wf-finding--${f.level}`}>
                    <button type="button" className="lb-wf-finding__go" title={t.canvas.showWhere} onClick={() => showFinding(f)}>
                      {f.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {findings.length > 0 && (
          <ul className="lb-wf-findings">
            {findings.map((f, i) => (
              <li key={i} className={`lb-wf-finding lb-wf-finding--${f.level}`}>
                <button type="button" className="lb-wf-finding__go" title={t.canvas.showWhere} onClick={() => showFinding(f)}>
                  {f.message}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
    </HoldAskedContext.Provider>
  );
}

/** What Run mode says about a decision state, which starts no run: each
 *  visit the walk recorded, latest first. Without a record (a runtime before
 *  loomcycle 1.110, or a host that does not read them) it says which way the
 *  walk went, as far as the states it reached tell. */
function DecisionWalkNote({ visits, taken }: { visits: readonly WalkDecision[]; taken?: { on: string; to: string; answer?: string } }) {
  const { t } = useWorkflowI18n();
  return (
    <div className="lb-wf-team__hint" data-testid="decision-walk-note">
      <p>{t.canvas.decision.startsNoRun}</p>
      {visits.map((d) => (
        <section key={d.visit} className="lb-wf-lab__answer" aria-label={t.canvas.decision.visit(d.visit)} data-testid={`decision-visit-${d.visit}`}>
          <p>
            {rich(visits.length > 1 ? t.canvas.decision.tookVisit(d.visit) : t.canvas.decision.took, {
              edge: <code>{d.edge}</code>,
              next: <code>{d.next}</code>,
            })}
          </p>
          <p>
            {d.answer.model ?? t.canvas.decision.defaultModel}
            {d.answer.served_model ? ` (${d.answer.served_model})` : ""}
            {d.answer.usage ? ` · ${t.canvas.decision.usage(d.answer.usage.input_tokens ?? 0, d.answer.usage.output_tokens ?? 0)}` : ""}
          </p>
          {answerRows(d.answer).map((r) => (
            <AnswerView key={r.question} row={r} />
          ))}
        </section>
      ))}
      {visits.length > 0 && (
        <p>{t.canvas.decision.notCalibrated}</p>
      )}
      {!visits.length && taken && (
        <p>
          {taken.answer !== undefined ? (
            <>
              {rich(t.canvas.decision.answered, { answer: <code>{taken.answer}</code>, to: <code>{taken.to}</code> })}
            </>
          ) : (
            <>
              {rich(t.canvas.decision.wentOn, { to: <code>{taken.to}</code>, on: <code>{taken.on}</code> })}
            </>
          )}
        </p>
      )}
      {!visits.length && <p>{t.canvas.decision.noAnswer}</p>}
    </div>
  );
}

/** The canvas. Wrapped in ReactFlowProvider so a host can mount more than one
 *  without their viewports fighting. */
/** A state's place in a running walk, for its node's colour. */
function progressOf(p: WalkProgress | undefined, id: string): "active" | "passed" | undefined {
  return p?.active.has(id) ? "active" : p?.passed.has(id) ? "passed" : undefined;
}

/** A transition whose drawn label is shorter than its step says the whole
 *  step when pointed at: a `<title>` inside the label's own text. */
function withWholeStep(e: FlowEdge): Omit<FlowEdge, "label"> & { label: ReactNode } {
  if (!e.label || !e.ariaLabel || e.label === e.ariaLabel) return e;
  return {
    ...e,
    label: (
      <>
        {e.label}
        <title>{e.ariaLabel}</title>
      </>
    ),
  };
}

export function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <WorkflowLocaleProvider locale={props.locale} messages={props.messages}>
      <ReactFlowProvider>
        <WorkflowCanvasInner {...props} />
      </ReactFlowProvider>
    </WorkflowLocaleProvider>
  );
}
