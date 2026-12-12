import type { Lang } from "./types";

export const INTRO_VIDEO_YOUTUBE_ID: string | null = "tynoWx03zDc";

export const INTRO_VIDEO_COPY: Record<
  Lang,
  { open: string; menu: string; title: string }
> = {
  en: {
    open: "Watch the AI;DR intro video",
    menu: "Intro video",
    title: "What is AI;DR?",
  },
  vi: {
    open: "Xem video giới thiệu AI;DR",
    menu: "Video giới thiệu",
    title: "AI;DR là gì?",
  },
};

export function introVideoEmbedUrl(id: string): string {
  const params = new URLSearchParams({
    autoplay: "1",
    controls: "0",
    modestbranding: "1",
    showinfo: "0",
    fs: "0",
    rel: "0",
    iv_load_policy: "3",
    disablekb: "1",
    playsinline: "1",
  });
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params}`;
}
