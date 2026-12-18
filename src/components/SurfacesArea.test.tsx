// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoomcycleError } from "@loomcycle/client";
import { SurfacesPane } from "./SurfacesArea";
import type { ExposureState } from "@loomcycle/client";
import type { SurfacesApi } from "../lib/surfaces";

afterEach(cleanup);

/** A listing row as the server writes it: the fields every row carries, then
 *  the ones the test is about. */
function row(p: Partial<ExposureState> & { exposure_id: string }): ExposureState {
  return { state: "live", title: "", kind: "page", workspace: "", run_id: "", ...p };
}

/** A fake client: the shared and persistent listings, and every RFC IH call. */
function fakeApi(lists: { shared?: ExposureState[]; persistent?: ExposureState[] }, over: Partial<SurfacesApi> = {}) {
  const api: SurfacesApi = {
    listExposures: vi.fn(async (opts: { shared?: boolean; persistent?: boolean }) =>
      opts.shared ? (lists.shared ?? []) : opts.persistent ? (lists.persistent ?? []) : [],
    ),
    exposureMembers: vi.fn(async (id: string) => ({ exposure_id: id, members: [] })),
    setExposureMembers: vi.fn(async (id: string) => ({ exposure_id: id, members: [] })),
    removeExposureMembers: vi.fn(async (id: string) => ({ exposure_id: id, removed: [] })),
    leaveExposure: vi.fn(async (id: string) => ({ exposure_id: id, left: true as const })),
    closeExposure: vi.fn(async (id: string) => ({ exposure_id: id, closed: true as const })),
    updateExposurePersist: vi.fn(async (id: string) => ({ exposure_id: id, persist: true, state: "live" as const })),
    ...over,
  };
  return api;
}

const sharedRow: ExposureState = row({ exposure_id: "s1", state: "live", title: "Sprint board", owner: "ann", role: "viewer", agent: "planner" });
const keptRow: ExposureState = row({ exposure_id: "k1", state: "live", title: "Team dashboard", owner_state: "parked", on_event: "queue", queued_events: 2 });

describe("SurfacesPane", () => {
  it("lists the pages shared with me with who shared them, and leaves one after a confirm", async () => {
    const api = fakeApi({ shared: [sharedRow] });
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("button", { name: /Sprint board/ }));
    expect(screen.getByText("Shared by ann · View only · by planner")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Leave/ }));
    expect(api.leaveExposure).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(api.leaveExposure).toHaveBeenCalledWith("s1"));
    // The lists are read again.
    await waitFor(() => expect(api.listExposures).toHaveBeenCalledTimes(4));
  });

  it("never shows the user's own page as shared, from a server that ignored the query", async () => {
    const own: ExposureState = row({ exposure_id: "own", state: "live", title: "My page" });
    render(<SurfacesPane api={fakeApi({ shared: [own], persistent: [own] })} host={null} />);
    expect(await screen.findByText("No one has shared a page with you.")).toBeTruthy();
    expect(screen.queryByText("My page")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Kept/ }));
    expect(screen.getByText(/You keep no pages/)).toBeTruthy();
  });

  it("shows a kept page parked with its waiting actions, and changes what a member's action does", async () => {
    const api = fakeApi({ persistent: [keptRow] });
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    expect(screen.getByText("Kept: the agent is away · 2 actions wait for the agent")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Start the agent at once/ }));
    await waitFor(() => expect(api.updateExposurePersist).toHaveBeenCalledWith("k1", { on_event: "start" }));
  });

  it("warns that a member's action would not start the agent, and saves the start again with the current sign-in", async () => {
    const stale = row({ ...keptRow, on_event: "start", starter_state: "stale", starter_reason: "owner_token_gone" });
    const api = fakeApi({ persistent: [stale] });
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    expect(
      screen.getByText("Right now someone's action would not start the agent: the sign-in recorded for starting it was rotated or retired."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use my current sign-in" }));
    await waitFor(() => expect(api.updateExposurePersist).toHaveBeenCalledWith("k1", { on_event: "start" }));
  });

  it("warns about a start it cannot mend without offering to save it again", async () => {
    const inactive = row({ ...keptRow, on_event: "start", starter_state: "stale", starter_reason: "owner_inactive" });
    render(<SurfacesPane api={fakeApi({ persistent: [inactive] })} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    expect(screen.getByText(/your account is not active/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use my current sign-in" })).toBeNull();
  });

  it("puts the old choice back when the change is refused", async () => {
    const api = fakeApi(
      { persistent: [keptRow] },
      { updateExposurePersist: vi.fn(async () => Promise.reject(new LoomcycleError("no", { status: 409, code: "not_persistent" }))) },
    );
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    const start = screen.getByRole("radio", { name: /Start the agent at once/ }) as HTMLInputElement;
    fireEvent.click(start);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(start.checked).toBe(false);
    expect((screen.getByRole("radio", { name: /Keep it for the agent's next run/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("adds a member, says why one was refused, and refuses a reserved id before asking", async () => {
    const api = fakeApi(
      { persistent: [keptRow] },
      {
        setExposureMembers: vi.fn(async (id: string, members: { id: string; kind: string; role: string }[]) => ({
          exposure_id: id,
          members: members.map((m) => ({ ...m, status: "refused" as const, error: "member_not_found" })),
        })),
      },
    );
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    expect(await screen.findByText(/Only you/)).toBeTruthy();
    const id = screen.getByRole("textbox", { name: "User or group id" });

    fireEvent.change(id, { target: { value: "_person:bob" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("Type the id of a user or a group of your tenant.")).toBeTruthy();
    expect(api.setExposureMembers).not.toHaveBeenCalled();

    fireEvent.change(id, { target: { value: " mallory " } });
    fireEvent.change(screen.getByRole("combobox", { name: "Role" }), { target: { value: "participant" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(api.setExposureMembers).toHaveBeenCalledWith("k1", [{ kind: "user", id: "mallory", role: "participant" }], { mode: "add" }),
    );
    expect(await screen.findByText("mallory was not added: there is no such user or group in your tenant")).toBeTruthy();
  });

  it("lists a kept page's members and removes one", async () => {
    const api = fakeApi(
      { persistent: [keptRow] },
      {
        exposureMembers: vi.fn(async (id: string) => ({
          exposure_id: id,
          members: [{ kind: "group" as const, id: "proj-123", role: "participant" as const }],
        })),
      },
    );
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove proj-123" }));
    await waitFor(() => expect(api.removeExposureMembers).toHaveBeenCalledWith("k1", [{ kind: "group", id: "proj-123" }]));
  });

  it("says sharing is off when the runtime refuses the members", async () => {
    const api = fakeApi(
      { persistent: [keptRow] },
      { exposureMembers: vi.fn(async () => Promise.reject(new LoomcycleError("off", { status: 403, code: "sharing_off" }))) },
    );
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    expect(await screen.findByText(/Sharing pages is off on this loomcycle/)).toBeTruthy();
  });

  it("closes a kept page for good only after a confirm", async () => {
    const api = fakeApi({ persistent: [keptRow] });
    render(<SurfacesPane api={api} host={null} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Kept/ }));
    fireEvent.click(screen.getByRole("button", { name: /Team dashboard/ }));
    fireEvent.click(screen.getByRole("button", { name: "Close for good" }));
    expect(api.closeExposure).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(api.closeExposure).toHaveBeenCalledWith("k1"));
  });
});
