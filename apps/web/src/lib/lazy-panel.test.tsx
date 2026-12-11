/**
 * A panel opened after its chunk was preloaded must mount in the same commit
 * as its parent, as a static import did. If it suspended for a tick instead,
 * a popover would open empty and take focus before its content existed.
 *
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { lazyPanel } from "./lazy-panel";

afterEach(cleanup);

function Body() {
  return <p>body</p>;
}

function view(panel: ReturnType<typeof lazyPanel>) {
  return (
    <Suspense fallback={<p>loading</p>}>
      <panel.Component />
    </Suspense>
  );
}

describe("lazyPanel", () => {
  it("mounts in the first render once the chunk has loaded", async () => {
    let loads = 0;
    const panel = lazyPanel(async () => {
      loads++;
      return Body;
    });
    await panel.preload();
    render(view(panel));
    expect(screen.getByText("body")).toBeTruthy();
    expect(screen.queryByText("loading")).toBeNull();
    expect(loads).toBe(1);
  });

  it("shows the fallback until the chunk lands when opened before the preload", async () => {
    const panel = lazyPanel(async () => Body);
    render(view(panel));
    expect(screen.getByText("loading")).toBeTruthy();
    expect(await screen.findByText("body")).toBeTruthy();
  });
});
