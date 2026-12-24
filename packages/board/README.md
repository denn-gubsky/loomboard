# @loomboard/board

A presentational Kanban board for React. The host gives it columns and items and decides which moves are allowed; the board draws them and reports a move by drag or keyboard. It fetches nothing and has no runtime dependencies.

It is the board of the [loomboard](https://github.com/denn-gubsky/loomboard) app, packaged so another host can embed it.

## Install

```sh
npm install @loomboard/board react react-dom
```

`react` and `react-dom` (18 or 19) are peer dependencies.

## Use

```tsx
import { BoardCard, BoardMini, BoardPill, KanbanBoard } from "@loomboard/board";
import "@loomboard/board/styles.css";

const COLUMNS = [{ key: "todo", label: "To do" }, { key: "doing", label: "In progress" }, { key: "done", label: "Done" }];

<div style={{ height: "100vh" }}>
  <KanbanBoard
    columns={COLUMNS}
    items={tasks}
    itemId={(t) => t.id}
    itemColumn={(t) => t.status}
    canDrag={(t) => !t.agentIsWorking}
    canDrop={({ from }, to) => from === "todo" && to === "doing"}
    onMove={(id, to) => save(id, to)}
    renderCard={(t) => (
      <BoardCard
        title={t.title}
        badges={<BoardPill>{t.type}</BoardPill>}
        mark={t.blocked ? { tone: "danger", label: `blocked: ${t.blocked}` } : undefined}
        foot={<BoardMini label="coder: working" state="running" onClick={openChat}><Icon /></BoardMini>}
      >
        <ChatThumbnail task={t} />
      </BoardCard>
    )}
  />
</div>;
```

Give the board a bounded height: its columns then scroll inside it.

- **Columns** are drawn in the order given, empty ones too. An item whose column is not listed is hidden; `unlisted="append"` adds a column for it at the end.
- **Moves.** The board never moves a card itself: it calls `onMove(id, to, from)` and draws the `items` it gets next. Without `onMove` it is read-only. `canDrag` says which cards a person may move, `canDrop` where to.
- **Keyboard.** Cards take focus, and Enter or Space selects. A card that can be moved has a "Move to" button listing the columns `canDrop` allows.
- **Dragging in from outside** (a tree, a list): put the item's id in the drag's `text/plain` data, and pass the drag in progress as `dragging` (`{ id, from: undefined }`, or `null` for none). Then also handle `onDragStart` and `onDragEnd`, because the host owns the drag for the board's own cards too.
- **Text** is set with `labels`, for another language.

`BoardCard`, `BoardPill`, `BoardMini` and `BoardAction` are optional parts for `renderCard`; anything else can go there. Use `BoardMini` and `BoardAction` for buttons, or stop the click yourself: a click that reaches the card selects it.

## Style

Set the variables on the board's own class, not on an ancestor, where the defaults would win:

```css
.my-board {
  --lb-board-accent: var(--brand);
  --lb-board-col-width: 300px;
}
```

| Variable | What |
|---|---|
| `--lb-board-bg`, `--lb-board-col-bg`, `--lb-board-card-bg` | Surfaces: the strip, a column, a card |
| `--lb-board-border`, `--lb-board-text`, `--lb-board-text-dim` | Lines and text |
| `--lb-board-accent` | Selection, focus, a column that takes the dragged card |
| `--lb-board-warn`, `--lb-board-danger`, `--lb-board-info` | Mark tones; warn is also "needs attention" |
| `--lb-board-shadow` | A card's shadow |
| `--lb-board-radius`, `--lb-board-radius-pill` | Corners |
| `--lb-board-gap`, `--lb-board-pad` | Space between and inside |
| `--lb-board-col-width`, `--lb-board-col-min-width` | A column's width, and how far it shrinks before the strip scrolls |
| `--lb-board-mini-size` | The round agent button |
| `--lb-board-font`, `--lb-board-font-size` | Type |

`theme="dark"` or `theme="light"` picks a set of default colours. Without it, a `data-theme="dark"` on any ancestor picks the dark one.
