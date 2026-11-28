// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import SurfaceCard from "./SurfaceCard";

afterEach(cleanup);

describe("SurfaceCard", () => {
  it("names the page, its maker and that it is live", () => {
    render(<SurfaceCard surface={{ exposureId: "e1", kind: "page", state: "live", title: "Sales chart" }} agent="chat/analyst" />);
    expect(screen.getByText("Sales chart")).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Interactive page by chat/analyst")).toBeTruthy();
  });

  it("shows a closed page with the reason it closed, and an untitled one by a placeholder", () => {
    const { container } = render(
      <SurfaceCard surface={{ exposureId: "e2", kind: "page", state: "closed", closedReason: "unexposed" }} />,
    );
    expect(screen.getByText("Untitled page")).toBeTruthy();
    expect(screen.getByText("Closed")).toBeTruthy();
    expect(screen.getByText("The agent closed it.")).toBeTruthy();
    expect(screen.getByText("Interactive page by the agent")).toBeTruthy();
    expect(container.querySelector(".surface-card.closed")).toBeTruthy();
  });
});
