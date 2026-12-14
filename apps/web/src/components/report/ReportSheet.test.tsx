/** @vitest-environment happy-dom */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportSheet, type ReportStory, targetsFor } from "./ReportSheet";

HTMLElement.prototype.showPopover = () => {};
HTMLElement.prototype.hidePopover = () => {};
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;

const story: ReportStory = {
  id: "abcdef12deadbeef",
  hasPicture: true,
  length: "medium",
  promptVersion: 3,
};

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

function reply(status: number) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(null, { status })
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("targetsFor", () => {
  it("offers Translation only to Vietnamese readers and Picture only with a picture", () => {
    expect(targetsFor(story, "en")).toEqual(["summary", "picture", "link"]);
    expect(targetsFor(story, "vi")).toEqual([
      "summary",
      "translation",
      "picture",
      "link",
    ]);
    expect(targetsFor({ ...story, hasPicture: false }, "en")).toEqual([
      "summary",
      "link",
    ]);
  });

  it("is plain feedback with no story", () => {
    expect(targetsFor(undefined, "en")).toEqual(["feedback"]);
  });
});

describe("ReportSheet", () => {
  it("sends the chosen reason with the length and version on screen, and has no free-text field", async () => {
    const fetchMock = reply(204);
    render(
      <ReportSheet
        lang="en"
        story={story}
        initialTarget="summary"
        onClose={() => {}}
      />
    );
    await settle();
    expect(screen.queryByRole("textbox")).toBeNull();
    const send = screen.getByRole("button", { name: "Send" });
    expect((send as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "Too long" }));
    await settle();
    fireEvent.click(send);
    await settle();

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      v: 2,
      target: "summary",
      reason: "too_long",
      item_id: story.id,
      lang: "en",
      length: "medium",
      prompt_version: 3,
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Thanks. We'll look at it."
    );
  });

  it("switching the target clears the reason so a stale one is never sent", async () => {
    render(<ReportSheet lang="en" story={story} onClose={() => {}} />);
    await settle();
    fireEvent.click(screen.getByRole("radio", { name: "A fact is wrong" }));
    await settle();
    fireEvent.click(screen.getByRole("radio", { name: "The link is broken" }));
    await settle();
    expect(
      (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it("sends general feedback with no story id", async () => {
    const fetchMock = reply(204);
    render(<ReportSheet lang="vi" onClose={() => {}} />);
    await settle();
    fireEvent.click(screen.getByRole("radio", { name: "Ý tưởng" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await settle();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      v: 2,
      target: "feedback",
      reason: "idea",
    });
  });

  it("tells the reader when the send fails and keeps the form", async () => {
    reply(500);
    render(<ReportSheet lang="en" story={story} onClose={() => {}} />);
    await settle();
    fireEvent.click(screen.getByRole("radio", { name: "Too short" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not send. Try again."
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });
});
