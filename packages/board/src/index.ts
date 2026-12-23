// @loomboard/board — a presentational Kanban board.
//
// Styles are opt-in: `import "@loomboard/board/styles.css"`.
export { KanbanBoard, type BoardLabels, type CardState, type KanbanBoardProps } from "./KanbanBoard";
export {
  BoardAction,
  BoardCard,
  BoardMini,
  BoardPill,
  type BoardActionProps,
  type BoardCardProps,
  type BoardMark,
  type BoardMiniProps,
} from "./BoardCard";
export type { BoardColumn, DragInfo } from "./lib/board";
