import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IOS_SWIFT_FILE } from "../../../scripts/analytics-docs";
import { EVENTS, EXTENSION_EVENTS, IOS_EVENTS } from "./events";
import type { Spec } from "./schema";

const rows = Object.entries(IOS_EVENTS);

describe("IOS_EVENTS", () => {
  it("is posthog only and each row states its product question", () => {
    for (const [name, row] of rows) {
      expect(row.sender, name).toBe("ios");
      expect([...row.sinks], name).toEqual(["posthog"]);
      expect(row.question.length, name).toBeGreaterThan(15);
    }
  });

  // The iOS app shares the website's PostHog project, so a reused name would
  // mix both platforms in one website funnel.
  it("never reuses a website or extension event name", () => {
    const taken = new Set([
      ...Object.keys(EVENTS),
      ...Object.keys(EXTENSION_EVENTS),
    ]);
    expect(
      rows.map(([name]) => name).filter((name) => taken.has(name))
    ).toEqual([]);
  });

  // Free text is the privacy risk the allowlist exists for: the app may only
  // send values from a fixed list.
  it("holds only enum params", () => {
    for (const [name, row] of rows) {
      for (const [param, spec] of Object.entries(
        row.params as Record<string, Spec>
      )) {
        expect(spec.kind, `${name}.${param}`).toBe("enum");
      }
    }
  });
});

/** `AnalyticsVocabulary` as the Swift file writes it, one event per line. */
function swiftVocabulary(): Record<string, Record<string, string[]>> {
  const text = readFileSync(IOS_SWIFT_FILE, "utf8");
  const out: Record<string, Record<string, string[]>> = {};
  for (const [, name, rest] of text.matchAll(
    /^ {4}"([a-z_]+)": \[(.*)\],$/gm
  )) {
    const params: Record<string, string[]> = {};
    for (const [, key, list] of rest.matchAll(/"([a-z_]+)": \[([^\]]*)\]/g)) {
      params[key] = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    }
    out[name] = params;
  }
  return out;
}

describe("the app's list (AnalyticsEvent.swift)", () => {
  // A Swift value the Worker does not list is dropped without a sound, and a
  // Worker value the app cannot build is dead surface on the privacy label.
  it("equals IOS_EVENTS, event by event and value by value", () => {
    const expected = Object.fromEntries(
      rows.map(([name, row]) => [
        name,
        Object.fromEntries(
          Object.entries(row.params as Record<string, Spec>).map(
            ([param, spec]) => [
              param,
              spec.kind === "enum" ? [...spec.values].sort() : [],
            ]
          )
        ),
      ])
    );
    const swift = Object.fromEntries(
      Object.entries(swiftVocabulary()).map(([name, params]) => [
        name,
        Object.fromEntries(
          Object.entries(params).map(([p, v]) => [p, [...v].sort()])
        ),
      ])
    );
    expect(swift).toEqual(expected);
  });
});
