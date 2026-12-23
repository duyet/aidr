/**
 * The intro video control ships before the video exists, so its contract is
 * mostly about what must NOT happen: no dead button while the id is unset,
 * and no request to YouTube until a reader asks for the video.
 *
 * @vitest-environment happy-dom
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { track } from "../../lib/analytics/track";
import { introVideoEmbedUrl } from "../../lib/intro-video";
import { IntroVideoButton } from "./IntroVideo";

const introVideo = vi.hoisted(() => ({ id: null as string | null }));

vi.mock("../../lib/intro-video", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/intro-video")>()),
  get INTRO_VIDEO_YOUTUBE_ID() {
    return introVideo.id;
  },
}));

vi.mock("../../lib/analytics/track", () => ({ track: vi.fn() }));

(
  window as unknown as {
    happyDOM: { settings: { disableIframePageLoading: boolean } };
  }
).happyDOM.settings.disableIframePageLoading = true;

const VIDEO_ID = "abc123XYZ_-";
const EMBED_URL =
  "https://www.youtube-nocookie.com/embed/abc123XYZ_-?autoplay=1&controls=0&modestbranding=1&showinfo=0&fs=0&rel=0&iv_load_policy=3&disablekb=1&playsinline=1";

afterEach(() => {
  cleanup();
  introVideo.id = null;
  vi.mocked(track).mockClear();
});

describe("IntroVideoButton", () => {
  it("renders nothing while the video id is unset", () => {
    const { container } = render(<IntroVideoButton lang="en" />);
    expect(container.innerHTML).toBe("");
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("renders a labelled icon button once the id is set, without loading the player", () => {
    introVideo.id = VIDEO_ID;
    render(<IntroVideoButton lang="en" />);
    const button = screen.getByRole("button", {
      name: "Watch the AI;DR intro video",
    });
    expect(button.textContent).toBe("");
    expect(button.querySelector("svg")).not.toBeNull();
    expect(document.querySelector("iframe")).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it("mounts the nocookie player on open and removes it on Escape", async () => {
    introVideo.id = VIDEO_ID;
    render(<IntroVideoButton lang="en" />);
    fireEvent.click(
      screen.getByRole("button", { name: "Watch the AI;DR intro video" })
    );

    const dialog = await screen.findByRole("dialog", {
      name: "What is AI;DR?",
    });
    const iframe = dialog.querySelector("iframe");
    expect(iframe?.getAttribute("src")).toBe(EMBED_URL);
    expect(iframe?.getAttribute("title")).toBe("What is AI;DR?");
    expect(iframe?.getAttribute("allow")).toBe(
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    );
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(true);
    expect(iframe?.getAttribute("referrerpolicy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(iframe?.parentElement?.className).toContain("aspect-video");
    expect(track).toHaveBeenCalledExactlyOnceWith("intro_video_open", {
      placement: "header",
    });

    expect(dialog.querySelector("h2")?.className).toContain("sr-only");
    expect(dialog.querySelector("button")).toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.querySelector("iframe")).toBeNull();
  });
});

describe("intro video copy and embed", () => {
  it("embeds from the privacy-enhanced host, autoplays, and hides the controls", () => {
    expect(introVideoEmbedUrl(VIDEO_ID)).toBe(EMBED_URL);
  });
});
