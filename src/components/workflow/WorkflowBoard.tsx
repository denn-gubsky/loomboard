import { useMemo } from "react";
import type { InterruptRow } from "@loomcycle/client";
import { BoardAction, BoardCard, BoardMini, BoardPill, KanbanBoard, type DragInfo } from "@loomboard/board";
import "@loomboard/board/styles.css";
import type { ChunkRow } from "@loomboard/workflow/loomcycle";
import type { RunTile } from "../../lib/runStates";
import { allowedTargets, handlerAgents, type TeamGraph } from "../../lib/teamGraph";
import { agentIdentity } from "../../lib/agentIdentity";
import { useAppI18n } from "../../i18n";

// The kanban center: @loomboard/board bound to loomcycle's tasks, teams and
// runs. Columns come from the bound TeamDef's states (plus any extra statuses
// assigned tasks already carry). Cards are the Document's task chunks that have
// a status; UNASSIGNED chunks live in the left tree and are dragged here to be
// placed, so the drag is the parent's state, not the board's. Moves are
// validated again in WorkflowArea (loomcycle does not enforce transitions on
// update_chunk).

const NO_STATUS = "—";

const chunkId = (t: ChunkRow) => t.id;
const chunkStatus = (t: ChunkRow) => t.status;

export default function WorkflowBoard({
  graph,
  tasks,
  runsByChunk,
  interrupts,
  draggingTask,
  onDragStart,
  onDragEnd,
  onDrop,
  onSelectRun,
  selectedTaskId,
  onSelectTask,
}: {
  graph?: TeamGraph;
  tasks: ChunkRow[];
  /** chunk id → the live agent runs working it (loomcycle ≥1.54 pinning). */
  runsByChunk: Map<string, RunTile[]>;
  /** run id → its pending interruption (awaiting-input badge). */
  interrupts: Map<string, InterruptRow>;
  draggingTask: ChunkRow | null;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDrop: (id: string, toStatus: string) => void;
  /** Open a run's chat in the right-panel dock (click an agent miniature). */
  onSelectRun: (runId: string) => void;
  /** The selected card (highlights its state in the team diagram). */
  selectedTaskId: string | null;
  onSelectTask: (id: string) => void;
}) {
  const { t: text } = useAppI18n();

  const columns = useMemo(() => {
    const states = graph?.states ?? [];
    // With no state and no placed task there would be nowhere to drop.
    if (states.length === 0 && !tasks.some(chunkStatus)) return [{ key: NO_STATUS }];
    return states.map((key) => ({ key }));
  }, [graph, tasks]);

  // An UNASSIGNED task (no team-state status), or no graph → any column is
  // valid (initial placement).
  const canDrop = ({ from }: DragInfo, to: string) =>
    !graph || !from || !graph.states.includes(from) || allowedTargets(graph, from).includes(to);

  const renderCard = (task: ChunkRow) => {
    const runs = runsByChunk.get(task.id) ?? [];
    const asking = runs.find((r) => interrupts.has(r.runId));
    return (
      <BoardCard
        title={task.title || "(untitled)"}
        badges={task.type && <BoardPill>{task.type}</BoardPill>}
        foot={
          runs.length > 0 && (
            <>
              {runs.map((r) => {
                const { Icon, color } = agentIdentity(r.agent);
                const needsInput = interrupts.has(r.runId);
                return (
                  <BoardMini
                    key={r.runId}
                    label={text.workflow.miniTitle(r.agent, needsInput)}
                    state={needsInput ? "attention" : "running"}
                    color={color}
                    onClick={() => onSelectRun(r.runId)}
                  >
                    <Icon size={12} />
                  </BoardMini>
                );
              })}
              {asking && (
                <BoardAction title={text.workflow.needsAnswerTitle} onClick={() => onSelectRun(asking.runId)}>
                  {text.workflow.needsAnswer}
                </BoardAction>
              )}
            </>
          )
        }
      />
    );
  };

  return (
    <KanbanBoard
      className="wf-board-host"
      labels={{ board: text.workflow.boardLabel, moveTo: text.workflow.moveTo }}
      columns={columns}
      items={tasks}
      itemId={chunkId}
      itemColumn={chunkStatus}
      unlisted="append"
      canDrop={canDrop}
      onMove={(id, to) => onDrop(id, to)}
      dragging={draggingTask && { id: draggingTask.id, from: draggingTask.status || undefined }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      selectedId={selectedTaskId}
      onSelect={onSelectTask}
      renderCard={renderCard}
      renderColumnHeader={({ key }) => {
        const agents = graph ? handlerAgents(graph, key) : [];
        if (agents.length === 0) return null;
        return agents.map((a) => {
          const { Icon, color } = agentIdentity(a);
          return (
            <span key={a} className="wf-col-agent" title={a} style={{ color }}>
              <Icon size={13} />
            </span>
          );
        });
      }}
    />
  );
}
