import { createFileRoute, notFound } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { BenchmarkTable } from "../components/models/BenchmarkTable";
import { CompareTray } from "../components/models/CompareTray";
import { OrgMark } from "../components/models/OrgMark";
import { PeerBars } from "../components/models/PeerBars";
import { AnyRouterMark } from "../components/system/AnyRouterMark";
import { formatAsOf } from "../lib/benchmark-format";
import { useCompareSelection } from "../lib/compare-selection";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import { COMPARE_MAX } from "../lib/model-benchmarks";
import type { ModelDetail } from "../lib/model-detail";
import { modelKeyFromPath, modelPath } from "../lib/model-path";
import {
  formatContext,
  formatParams,
  MODEL_RELEASES_PATH,
  usd,
} from "../lib/model-releases";
import { fetchModelDetail } from "../lib/model-releases-fn";
import { formatTask } from "../lib/model-row";
import { EYEBROW, PAGE_TITLE, SECTION_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import { thumbRouteUrl } from "../lib/tldr-images";
import type { Lang } from "../lib/types";

const CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

export const Route = createFileRoute("/models_/$source/$org/$name")({
  loader: async ({ params, context }) => {
    const key = modelKeyFromPath(
      `${params.source}/${params.org}/${params.name}`
    );
    if (!key) throw notFound();
    const data = await fetchModelDetail({ data: { key, lang: context.lang } });
    if (!data) throw notFound();
    return data;
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    return {
      "Cache-Control": explicitLocale ? CACHE_CONTROL : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    const lang = match.context.lang;
    if (!loaderData) return loadErrorHead("models", lang);
    const { model, release } = loaderData;
    const day = formatAsOf(release.date, lang);
    return localizedPageHead({
      path: modelPath(model.key),
      title:
        lang === "vi"
          ? `${model.name} của ${release.org}: thông số, benchmark | AI;DR`
          : `${model.name} by ${release.org}: specs and benchmarks | AI;DR`,
      description:
        lang === "vi"
          ? `${model.name} của ${release.org}, phát hành ${day}: thông số nguồn công bố, điểm benchmark so với các model khác, liên kết và tin liên quan.`
          : `${model.name} by ${release.org}, released ${day}: the specs its sources state, benchmark scores against other models, links and the stories that cover it.`,
      lang,
      route: headRouteInput(match),
    });
  },
  component: ModelPage,
  errorComponent: () => <LoadErrorPage subject="models" />,
});

const PILL =
  "rounded-full border border-border px-2 py-0.5 text-[12px] leading-none text-muted-foreground";

const FLAGSHIP_PILL =
  "rounded-full border border-accent px-2 py-0.5 text-[12px] leading-none font-medium text-accent";

const LINK_PILL =
  "inline-flex items-center gap-2 rounded-full border border-border bg-card py-1.5 pr-3 pl-2 text-[14px] text-foreground transition-colors hover:border-foreground";

interface Fact {
  label: string;
  value: string;
}

const REASONING_LABELS: Record<string, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

function reasoningLabel(level: string | null): string | null {
  return level ? (REASONING_LABELS[level] ?? null) : null;
}

function facts({ model, release }: ModelDetail, lang: Lang): Fact[] {
  const vi = lang === "vi";
  const reasoning = reasoningLabel(model.reasoning);
  const out: (Fact | null)[] = [
    {
      label: vi ? "Phát hành" : "Released",
      value: formatAsOf(release.date, lang),
    },
    {
      label: vi ? "Loại" : "Kind",
      value:
        model.kind === "open-weight"
          ? vi
            ? "Trọng số mở"
            : "Open weights"
          : "API",
    },
    model.params === null
      ? null
      : {
          label: vi ? "Tham số" : "Parameters",
          value: formatParams(model.params),
        },
    model.context_tokens === null
      ? null
      : {
          label: vi ? "Ngữ cảnh" : "Context",
          value: `${formatContext(model.context_tokens)} tokens`,
        },
    model.price_in_per_m === null || model.price_out_per_m === null
      ? null
      : {
          label: vi ? "Giá mỗi 1 triệu token" : "Price per 1M tokens",
          value: vi
            ? `${usd(model.price_in_per_m)} vào / ${usd(model.price_out_per_m)} ra`
            : `${usd(model.price_in_per_m)} in / ${usd(model.price_out_per_m)} out`,
        },
    model.license
      ? { label: vi ? "Giấy phép" : "License", value: model.license }
      : null,
    reasoning ? { label: "Reasoning", value: reasoning } : null,
    model.task
      ? { label: vi ? "Tác vụ" : "Task", value: formatTask(model.task) }
      : null,
  ];
  return out.filter((f): f is Fact => f !== null);
}

interface Link {
  href: string;
  label: string;
  icon: ReactNode;
}

/** Every link out, the logo of where it goes on each, in the app's order. */
function links({ model, release }: ModelDetail, lang: Lang): Link[] {
  const vi = lang === "vi";
  const lab = <OrgMark org={release.org} logo={release.logo} size={16} />;
  const xPost = xPostHref(model.x_post_url);
  const out: (Link | null)[] = [
    model.announcement_url
      ? {
          href: model.announcement_url,
          label: vi ? "Bài công bố" : "Lab announcement",
          icon: lab,
        }
      : null,
    xPost
      ? {
          href: xPost,
          label: vi ? "Bài trên X" : "Post on X",
          icon: (
            <span
              aria-hidden="true"
              className="grid size-4 place-items-center text-[11px] font-semibold leading-none"
            >
              X
            </span>
          ),
        }
      : null,
    model.weights_url
      ? {
          href: model.weights_url,
          label: "Hugging Face",
          icon: (
            <img
              src="/media/marks/huggingface-v1.png"
              alt=""
              width={16}
              height={16}
              className="size-4 shrink-0"
            />
          ),
        }
      : null,
    model.api_url
      ? { href: model.api_url, label: "OpenRouter", icon: lab }
      : null,
    model.anyrouter_url
      ? {
          href: model.anyrouter_url,
          label: "AnyRouter",
          icon: <AnyRouterMark className="size-4 text-foreground" />,
        }
      : null,
    model.source_url && model.source_url !== model.announcement_url
      ? { href: model.source_url, label: vi ? "Nguồn" : "Source", icon: lab }
      : null,
  ];
  return out.filter((l): l is Link => l !== null);
}

function httpsUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

/** The stored X post, only when it is a status on x.com. A CDN host is not a post. */
function xPostHref(raw: string | null): string | null {
  const url = httpsUrl(raw);
  if (!url) return null;
  return new URL(url).hostname === "x.com" ? url : null;
}

function releaseShots(
  model: ModelDetail["model"],
  release: ModelDetail["release"]
): { key: string; href: string; image: string; external: boolean }[] {
  const shots: {
    key: string;
    href: string;
    image: string;
    external: boolean;
  }[] = [];
  const picture = announcementPicture(model);
  if (picture) {
    shots.push({
      key: picture.image,
      href: picture.credit,
      image: picture.image,
      external: true,
    });
  }
  for (const story of release.stories) {
    const image = thumbRouteUrl(story.id, story.image_url);
    if (!image || shots.some((shot) => shot.image === image)) continue;
    shots.push({ key: story.id, href: story.path, image, external: false });
    if (shots.length >= 8) break;
  }
  return shots;
}

/** The announcement's own picture, credited to the announcement. No picture, no row. */
function announcementPicture(
  model: ModelDetail["model"]
): { image: string; credit: string } | null {
  const credit = httpsUrl(model.announcement_url);
  const image = httpsUrl(model.announcement_image_url);
  if (!credit || !image) return null;
  return { image, credit };
}

function ModelPage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  const vi = lang === "vi";
  const { model, release, peers } = data;
  const { selected, toggle, clear } = useCompareSelection();
  const picked = selected.includes(model.key);
  const leaders = peers
    ? [
        model.key,
        ...peers.entries
          .filter((e) => !e.self)
          .slice(0, COMPARE_MAX - 1)
          .map((e) => e.model.key),
      ]
    : [];
  const out = links(data, lang);
  const picture = announcementPicture(model);
  const shots = releaseShots(model, release);
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl pt-5 pb-10 max-sm:pt-4">
      <p className={EYEBROW}>
        <a
          href={withLang(MODEL_RELEASES_PATH, lang)}
          className="hover:underline"
        >
          {vi ? "Model mới phát hành" : "Model releases"}
        </a>
        {" / "}
        {release.org}
      </p>
      <header className="mt-3 flex items-start gap-4">
        <OrgMark org={release.org} logo={release.logo} size={44} />
        <div className="min-w-0">
          <h1 className={`${PAGE_TITLE} break-words`}>{model.name}</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted-foreground">
            <span>{release.org}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={release.date}>
              {formatAsOf(release.date, lang)}
            </time>
            {release.flagship ? (
              <span className={FLAGSHIP_PILL}>Flagship</span>
            ) : null}
            <span className={PILL}>
              {model.kind === "open-weight"
                ? vi
                  ? "Trọng số mở"
                  : "Open weights"
                : "API"}
            </span>
          </p>
        </div>
      </header>

      {model.description ? (
        <p className="mt-4 max-w-prose text-[15px] leading-[1.45] text-foreground">
          {model.description}
        </p>
      ) : null}

      {shots.length > 1 ? (
        <div className="mt-6">
          <div className="flex gap-3 overflow-x-auto pb-1">
            {shots.map((shot) => (
              <a
                key={shot.key}
                href={shot.href}
                {...(shot.external
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
                className="w-[78%] max-w-sm shrink-0"
              >
                <img
                  src={shot.image}
                  alt=""
                  width={480}
                  height={270}
                  loading="lazy"
                  className="h-44 w-full rounded-lg border border-border bg-muted object-cover"
                />
              </a>
            ))}
          </div>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {vi
              ? "Ảnh từ bài công bố và các tin liên quan"
              : "Pictures from the announcement and related posts"}
          </p>
        </div>
      ) : picture ? (
        <figure className="mt-6">
          <a href={picture.credit} target="_blank" rel="noopener noreferrer">
            <img
              src={picture.image}
              alt=""
              className="max-h-[420px] w-full rounded-lg border border-border bg-muted object-contain"
            />
          </a>
          <figcaption className="mt-2 text-[13px] text-muted-foreground">
            <a
              href={picture.credit}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              {vi
                ? "Ảnh từ bài công bố"
                : "Picture from the lab's announcement"}
            </a>
          </figcaption>
        </figure>
      ) : null}

      {out.length || model.scores.length ? (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {out.map((l) => (
            <a
              key={l.label}
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_PILL}
            >
              {l.icon}
              {l.label}
              <ArrowUpRight
                aria-hidden="true"
                className="size-3.5 text-muted-foreground"
              />
            </a>
          ))}
          {model.scores.length ? (
            <button
              type="button"
              aria-pressed={picked}
              disabled={!picked && selected.length >= COMPARE_MAX}
              onClick={() => toggle(model.key)}
              className={`rounded-full px-3.5 py-1.5 text-[14px] transition-colors disabled:opacity-50 ${
                picked
                  ? "bg-foreground text-background"
                  : "border border-border text-foreground hover:border-foreground"
              }`}
            >
              {picked
                ? vi
                  ? "Đã thêm vào so sánh"
                  : "Added to compare"
                : vi
                  ? "Thêm vào so sánh"
                  : "Add to compare"}
            </button>
          ) : null}
        </div>
      ) : null}

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-3">
        {facts(data, lang).map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className={EYEBROW}>{f.label}</dt>
            <dd className="mt-1 break-words text-[15px] font-medium text-foreground">
              {f.value}
            </dd>
          </div>
        ))}
      </dl>

      {release.models.length > 1 ? (
        <section className="mt-8">
          <h2 className={`${SECTION_TITLE} mb-3`}>
            {vi ? "Cùng đợt phát hành" : "In this release"}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {release.models.map((m) => (
              <li key={m.key}>
                {m.key === model.key ? (
                  <span
                    aria-current="page"
                    className="inline-block rounded-full bg-foreground px-3 py-1 text-[14px] text-background"
                  >
                    {m.name}
                  </span>
                ) : (
                  <a
                    href={withLang(modelPath(m.key), lang)}
                    className="inline-block rounded-full border border-border px-3 py-1 text-[14px] text-foreground hover:border-foreground"
                  >
                    {m.name}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {model.scores.length ? (
        <section className="mt-8">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className={SECTION_TITLE}>Benchmark</h2>
            {leaders.length >= 2 ? (
              <a
                href={withLang(
                  `/models/compare?ids=${leaders.map(encodeURIComponent).join(",")}`,
                  lang
                )}
                className="text-[14px] text-accent hover:underline"
              >
                {vi ? "So sánh với nhóm dẫn đầu" : "Compare with the leaders"}
              </a>
            ) : null}
          </div>
          {peers ? (
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <PeerBars peers={peers} lang={lang} />
            </div>
          ) : null}
          <BenchmarkTable scores={model.scores} catalog={data} lang={lang} />
        </section>
      ) : null}

      {release.stories.length ? (
        <section className="mt-8">
          <h2 className={`${SECTION_TITLE} mb-1`}>
            {vi ? "Tin liên quan" : "Coverage"}
          </h2>
          <ul className="divide-y divide-border">
            {release.stories.map((story) => {
              const thumb = thumbRouteUrl(story.id, story.image_url);
              return (
                <li key={story.id}>
                  <a
                    href={story.path}
                    className="group flex items-start gap-3 py-3"
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        lang={story.title_lang}
                        className="block text-[calc(15px*var(--reader-font-size,1))] leading-[1.45] text-foreground group-hover:text-accent"
                      >
                        {story.title}
                      </span>
                      <span className="mt-1 block text-[13px] text-muted-foreground">
                        {formatAsOf(
                          new Date(story.published_at * 1000)
                            .toISOString()
                            .slice(0, 10),
                          lang
                        )}
                      </span>
                    </span>
                    {thumb ? (
                      <img
                        src={thumb}
                        alt=""
                        width={72}
                        height={54}
                        loading="lazy"
                        className="h-[54px] w-[72px] shrink-0 rounded-md bg-muted object-cover"
                      />
                    ) : null}
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <CompareTray selected={selected} lang={lang} onClear={clear} />
    </div>
  );
}
