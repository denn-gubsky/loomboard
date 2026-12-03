// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { rich } from "./rich";

afterEach(cleanup);

describe("rich", () => {
  it("puts each element where its mark stands, in the template's order", () => {
    const { container } = render(<p>{rich("Add {origin} to {key}.", { key: <code>k</code>, origin: <code>o</code> })}</p>);
    expect(container.innerHTML).toBe("<p>Add <code>o</code> to <code>k</code>.</p>");
  });

  it("leaves a mark it has no element for as written", () => {
    const { container } = render(<p>{rich("a {x} b", {})}</p>);
    expect(container.textContent).toBe("a {x} b");
  });
});
