// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardAction, BoardCard, BoardMini } from "./BoardCard";
import { KanbanBoard, type KanbanBoardProps } from "./KanbanBoard";

interface Item {
  id: string;
  title: string;
  at?: string;
}
const COLUMNS = [{ key: "todo", label: "To do" }, { key: "doing" }, { key: "done" }];
const ITEMS: Item[] = [
  { id: "a", title: "Card A", at: "todo" },
  { id: "b", title: "Card B", at: "todo" },
  { id: "c", title: "Card C", at: "done" },
  { id: "x", title: "Card X", at: "elsewhere" },
];

function board(props: Partial<KanbanBoardProps<Item>> = {}) {
  return (
    <KanbanBoard
      columns={COLUMNS}
      items={ITEMS}
      itemId={(i) => i.id}
      itemColumn={(i) => i.at}
      {...props}
    />
  );
}

const column = (name: string) => screen.getByRole("region", { name });
const card = (title: string) => screen.getByText(title).closest<HTMLElement>("[role=listitem]")!;

/** jsdom has no DataTransfer. */
function transfer(id = "") {
  const data: Record<string, string> = id ? { "text/plain": id } : {};
  return {
    effectAllowed: "",
    setData: (type: string, value: string) => void (data[type] = value),
    getData: (type: string) => data[type] ?? "",
  };
}

/** Whether the column accepts the drag, which is what a browser asks before
 *  it fires a drop at all. */
function accepts(name: string, dataTransfer: ReturnType<typeof transfer>) {
  const event = createEvent.dragOver(column(name), { dataTransfer });
  fireEvent(column(name), event);
  return event.defaultPrevented;
}

afterEach(cleanup);

describe("KanbanBoard columns", () => {
  it("renders the columns in order with their counts, empty ones included", () => {
    render(board());
    expect(screen.getAllByRole("region").map((c) => c.querySelector("header")!.textContent)).toEqual([
      "To do2",
      "doing0",
      "done1",
    ]);
    expect(within(column("doing")).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("hides an unlisted item, and appends its column on request", () => {
    const { rerender } = render(board());
    expect(screen.queryByText("Card X")).toBeNull();
    rerender(board({ unlisted: "append" }));
    expect(within(column("elsewhere")).getByText("Card X")).toBeTruthy();
  });

  it("uses the host's card and column header", () => {
    render(
      board({
        selectedId: "a",
        renderCard: (item, state) => `${item.title} selected=${state.selected} draggable=${state.draggable}`,
        renderColumnHeader: (c, count) => `extra ${c.key} ${count}`,
      }),
    );
    expect(screen.getByText("Card A selected=true draggable=false")).toBeTruthy();
    expect(screen.getByText("Card B selected=false draggable=false")).toBeTruthy();
    expect(within(column("To do")).getByText("extra todo 2")).toBeTruthy();
  });

  it("sets the theme and the host's class on the root", () => {
    render(board({ theme: "dark", className: "mine", labels: { board: "Plan" } }));
    const root = screen.getByRole("group", { name: "Plan" });
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.className).toBe("lb-board mine");
  });
});

describe("KanbanBoard drag", () => {
  const toDoingOnly = (_: unknown, to: string) => to === "doing";

  it("moves a card dropped on an allowed column", () => {
    const onMove = vi.fn();
    const onDragEnd = vi.fn();
    render(board({ onMove, onDragEnd, canDrop: toDoingOnly }));
    const dataTransfer = transfer();
    fireEvent.dragStart(card("Card A"), { dataTransfer });
    expect(dataTransfer.effectAllowed).toBe("move");
    expect(card("Card A").className).toContain("lb-board-card-dragging");
    expect(column("doing").className).toContain("lb-board-col-target");
    expect(accepts("doing", dataTransfer)).toBe(true);
    fireEvent.drop(column("doing"), { dataTransfer });
    expect(onMove.mock.calls).toEqual([["a", "doing", "todo"]]);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(column("doing").className).toBe("lb-board-col");
  });

  it("refuses a drop on a blocked column and on the card's own, and still ends the drag", () => {
    const onMove = vi.fn();
    render(board({ onMove, canDrop: toDoingOnly }));
    for (const name of ["done", "To do"]) {
      const dataTransfer = transfer();
      fireEvent.dragStart(card("Card A"), { dataTransfer });
      expect(column("done").className).toContain("lb-board-col-blocked");
      expect(column("To do").className).toBe("lb-board-col");
      expect(accepts(name, dataTransfer)).toBe(false);
      fireEvent.drop(column(name), { dataTransfer });
      expect(column("done").className).toBe("lb-board-col");
    }
    expect(onMove).not.toHaveBeenCalled();
  });

  it("does not let a refused card be dragged", () => {
    const onDragStart = vi.fn();
    render(board({ onMove: vi.fn(), onDragStart, canDrag: (i) => i.id !== "a" }));
    expect(card("Card A").getAttribute("draggable")).toBe("false");
    expect(card("Card A").className).toContain("lb-board-card-fixed");
    expect(within(card("Card A")).queryByRole("button")).toBeNull();
    fireEvent.dragStart(card("Card A"), { dataTransfer: transfer() });
    expect(onDragStart).not.toHaveBeenCalled();
    expect(card("Card B").getAttribute("draggable")).toBe("true");
  });

  it("is read-only without onMove", () => {
    render(board());
    expect(card("Card A").getAttribute("draggable")).toBe("false");
  });

  it("takes an item dragged from outside when the host controls the drag", () => {
    const onMove = vi.fn();
    render(board({ onMove, dragging: { id: "new", from: undefined } }));
    const dataTransfer = transfer("new");
    expect(accepts("To do", dataTransfer)).toBe(true);
    fireEvent.drop(column("To do"), { dataTransfer });
    expect(onMove.mock.calls).toEqual([["new", "todo", undefined]]);
  });

  it("ignores a drop that carries something other than the dragged item", () => {
    const onMove = vi.fn();
    render(board({ onMove, dragging: { id: "new", from: undefined } }));
    fireEvent.drop(column("To do"), { dataTransfer: transfer("some text") });
    expect(onMove).not.toHaveBeenCalled();
  });

  it("ends the drag when the card is moved by someone else meanwhile", () => {
    // The dragged element is gone then, so the browser never fires dragend.
    const onDragEnd = vi.fn();
    const { rerender } = render(board({ onMove: vi.fn(), onDragEnd }));
    fireEvent.dragStart(card("Card A"), { dataTransfer: transfer() });
    rerender(board({ onMove: vi.fn(), onDragEnd, items: [{ ...ITEMS[0], at: "done" }, ...ITEMS.slice(1)] }));
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(column("doing").className).toBe("lb-board-col");
  });
});

describe("KanbanBoard selection and keyboard", () => {
  it("selects by click, Enter and Space, and marks the selected card", () => {
    const onSelect = vi.fn();
    render(board({ onSelect, selectedId: "b" }));
    fireEvent.click(card("Card A"));
    fireEvent.keyDown(card("Card B"), { key: "Enter" });
    fireEvent.keyDown(card("Card C"), { key: " " });
    fireEvent.keyDown(card("Card C"), { key: "x" });
    expect(onSelect.mock.calls).toEqual([["a"], ["b"], ["c"]]);
    expect(card("Card B").getAttribute("aria-current")).toBe("true");
    expect(card("Card A").tabIndex).toBe(0);
  });

  it("moves a card from its menu, which lists only the allowed columns", () => {
    const onMove = vi.fn();
    const onSelect = vi.fn();
    render(board({ onMove, onSelect, canDrop: (_, to) => to !== "doing" }));
    fireEvent.click(within(card("Card A")).getByRole("button", { name: "Move to" }));
    const list = within(card("Card A")).getByRole("group", { name: "Move to" });
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["done"]);
    fireEvent.click(within(list).getByRole("button", { name: "done" }));
    expect(onMove.mock.calls).toEqual([["a", "done", "todo"]]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("closes the menu on Escape and keeps the focus on its button", () => {
    render(board({ onMove: vi.fn() }));
    const toggle = within(card("Card A")).getByRole("button", { name: "Move to" });
    fireEvent.click(toggle);
    fireEvent.keyDown(within(card("Card A")).getByRole("button", { name: "done" }), { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("offers no menu when the card can go nowhere", () => {
    render(board({ onMove: vi.fn(), canDrop: () => false }));
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("BoardCard", () => {
  it("runs its buttons without selecting the card", () => {
    const onSelect = vi.fn();
    const open = vi.fn();
    const answer = vi.fn();
    render(
      board({
        onSelect,
        items: [ITEMS[0]],
        renderCard: (item) => (
          <BoardCard
            title={item.title}
            mark={{ tone: "danger", label: "blocked: no key" }}
            foot={
              <>
                <BoardMini label="coder — working" state="running" onClick={open}>
                  i
                </BoardMini>
                <BoardAction onClick={answer}>needs answer</BoardAction>
              </>
            }
          />
        ),
      }),
    );
    const mini = screen.getByRole("button", { name: "coder — working" });
    fireEvent.click(mini);
    fireEvent.keyDown(mini, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "needs answer" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(mini.getAttribute("draggable")).toBe("false");
    expect(screen.getByTitle("blocked: no key").className).toContain("lb-board-mark-danger");
  });
});
