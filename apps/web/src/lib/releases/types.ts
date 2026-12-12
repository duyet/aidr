export interface Bilingual {
  en: string;
  vi: string;
}

export interface ReleaseImage {
  src: string;
  width: number;
  height: number;
  alt: Bilingual;
  caption?: Bilingual;
}

export interface ReleaseHighlight {
  label: Bilingual;
  text: Bilingual;
  image?: ReleaseImage;
  href?: string;
}

export type ChangeKind = "feature" | "fix" | "perf";

export interface ReleaseChange {
  kind: ChangeKind;
  scope?: string;
  text: Bilingual;
  commit?: string;
  pr?: number;
}

export interface ReleaseStat {
  value: string;
  label: Bilingual;
}

export interface Release {
  version: string;
  date: string;
  from: string;
  to: string;
  compare: { base: string; head: string };
  title: Bilingual;
  intro: Bilingual;
  stats: ReleaseStat[];
  highlights: ReleaseHighlight[];
  cover?: ReleaseImage;
  youtubeId?: string;
  youtubeIdVi?: string;
  changes: ReleaseChange[];
}
