// Writes the App Store listing of AI;DR for iPhone (oneni.aidr.app) from the
// files in apps/ios/AppStore, through the App Store Connect API.
//
//   node apps/ios/scripts/asc-listing.mjs                       # dry run: print current vs desired, write nothing
//   node apps/ios/scripts/asc-listing.mjs --screenshots <dir>   # also plan the screenshots in <dir>
//   node apps/ios/scripts/asc-listing.mjs --apply --screenshots <dir>
//
// One source of truth: metadata.en.md and metadata.vi.md (text, URLs,
// category, copyright), review-notes.md (the Notes block and the age-rating
// table), project.yml (MARKETING_VERSION). It submits for review only with
// --submit (below). Export compliance is in Info.plist (ITSAppUsesNonExemptEncryption).
//
//   node apps/ios/scripts/asc-listing.mjs --submit              # submit the editable version with the newest VALID build
//
// --submit writes no listing text. It attaches that build, then submits the
// version (asc-submit.mjs). A question only the owner answers (export
// compliance, agreement, DSA trader, App Privacy, any 409) prints BLOCKED and
// exits 1; a version already waiting for or in review with that build exits 0.
//
// Auth: ASC_KEY_ID, ASC_ISSUER_ID and the .p8 key as ASC_KEY_P8 (contents) or
// ASC_KEY_PATH / ASC_KEY_P8_PATH (file). Review contact: ASC_REVIEW_CONTACT_FIRST_NAME,
// ASC_REVIEW_CONTACT_LAST_NAME, ASC_REVIEW_CONTACT_EMAIL, ASC_REVIEW_CONTACT_PHONE
// (or ASC_CONTACT_FIRST, _LAST, _EMAIL, _PHONE, as testflight-notes.mjs reads them);
// an unset one keeps the value App Store Connect already has.

import crypto from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ascClient,
  fetchWithTimeout,
  redact,
  signAppStoreJwt,
} from "./asc-client.mjs";
import { Blocked, submitForReview } from "./asc-submit.mjs";

export const BUNDLE_ID = "oneni.aidr.app";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const IOS = path.resolve(HERE, "..");
const _STORE = path.join(IOS, "AppStore");
export const NOTES_BYTES = 4000;
export const MAX_SHOTS_PER_SET = 10;
const UPLOAD_TIMEOUT_MS = 120_000;

/** metadata file -> App Store Connect locale. */
export const LOCALES = { "metadata.en.md": "en-US", "metadata.vi.md": "vi" };
const CATEGORIES = { News: "NEWS", None: null };
/** Versions App Store Connect still lets us edit. */
export const EDITABLE = new Set([
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
  "INVALID_BINARY",
]);
/** A version in one of these states means the app has shipped, so What's New applies. */
const SHIPPED = new Set([
  "READY_FOR_DISTRIBUTION",
  "PENDING_DEVELOPER_RELEASE",
  "PENDING_APPLE_RELEASE",
  "PROCESSING_FOR_DISTRIBUTION",
  "REPLACED_WITH_NEW_VERSION",
  "ACCEPTED",
]);

// Screenshot pixel sizes (portrait and landscape) per display type. The 6.9 inch
// class is APP_IPHONE_67, the 6.5 inch class APP_IPHONE_65, the 6.3 inch class
// APP_IPHONE_61 (screenshots.md).
const DISPLAY = {
  APP_IPHONE_67: ["1320x2868", "1290x2796", "1260x2736"],
  APP_IPHONE_65: ["1284x2778", "1242x2688"],
  APP_IPHONE_61: ["1206x2622", "1179x2556"],
  APP_IPAD_PRO_3GEN_129: ["2064x2752", "2048x2732"],
};

// Age-rating rows of review-notes.md -> AgeRatingDeclaration attributes.
// "enum" answers are None / Infrequent / Frequent; "bool" answers are No / None / Yes.
export const AGE_ITEMS = [
  [
    "Social Media Disabled for Users Under 13",
    "socialMediaAgeRestricted",
    "bool",
  ],
  [
    "Prolonged Graphic or Sadistic Realistic Violence",
    "violenceRealisticProlongedGraphicOrSadistic",
    "enum",
  ],
  [
    "Alcohol, Tobacco, or Drug Use or References",
    "alcoholTobaccoOrDrugUseOrReferences",
    "enum",
  ],
  [
    "Graphic Sexual Content and Nudity",
    "sexualContentGraphicAndNudity",
    "enum",
  ],
  ["Medical or Treatment Information", "medicalOrTreatmentInformation", "enum"],
  ["Cartoon or Fantasy Violence", "violenceCartoonOrFantasy", "enum"],
  ["Mature or Suggestive Themes", "matureOrSuggestiveThemes", "enum"],
  ["Unrestricted Web Access", "unrestrictedWebAccess", "bool"],
  ["User-Generated Content", "userGeneratedContent", "bool"],
  ["Health or Wellness Topics", "healthOrWellnessTopics", "bool"],
  ["Profanity or Crude Humor", "profanityOrCrudeHumor", "enum"],
  ["Sexual Content or Nudity", "sexualContentOrNudity", "enum"],
  ["Dating and Relationships", "datingAndRelationships", "bool"],
  ["Guns or Other Weapons", "gunsOrOtherWeapons", "enum"],
  ["Simulated Gambling", "gamblingSimulated", "enum"],
  ["Messaging and Chat", "messagingAndChat", "bool"],
  ["Realistic Violence", "violenceRealistic", "enum"],
  ["Horror/Fear Themes", "horrorOrFearThemes", "enum"],
  ["Parental Controls", "parentalControls", "bool"],
  ["Shared Location", "sharedLocation", "bool"],
  ["Age Assurance", "ageAssurance", "bool"],
  ["Social Media", "socialMedia", "bool"],
  ["Advertising", "advertising", "bool"],
  ["Loot Boxes", "lootBox", "bool"],
  ["Contests", "contests", "enum"],
  ["Gambling", "gambling", "bool"],
];
const ENUM = {
  none: "NONE",
  infrequent: "INFREQUENT_OR_MILD",
  frequent: "FREQUENT_OR_INTENSE",
};
const BOOL = { no: false, none: false, yes: true };

/** "## Heading" -> body, as check-metadata.py reads it. */
export function sections(text) {
  const out = {};
  let name = null;
  let buf = [];
  for (const line of String(text).split("\n")) {
    const m = line.match(/^## (.+?)\s*$/);
    if (m) {
      if (name !== null) out[name] = buf.join("\n").trim();
      name = m[1];
      buf = [];
    } else if (name !== null) buf.push(line);
  }
  if (name !== null) out[name] = buf.join("\n").trim();
  return out;
}

export function marketingVersion(text) {
  const m = String(text).match(/MARKETING_VERSION:\s*(\d+\.\d+\.\d+)/);
  if (!m) throw new Error("MARKETING_VERSION is missing from project.yml");
  return m[1];
}

/** The text block under "## App Review Information: Notes". */
export function reviewNotes(text) {
  const body = sections(text)["App Review Information: Notes"] || "";
  const m = body.match(/```text\n([\s\S]*?)\n```/);
  if (!m)
    throw new Error(
      "review-notes.md has no text block under '## App Review Information: Notes'"
    );
  return m[1];
}

/** Cuts to whole lines under the byte limit. */
export function trimBytes(text, limit = NOTES_BYTES) {
  if (Buffer.byteLength(text) <= limit) return text;
  const lines = text.split("\n");
  while (lines.length && Buffer.byteLength(lines.join("\n")) > limit)
    lines.pop();
  return lines.join("\n");
}

/** Age-rating answers from the review-notes.md table, as API attributes. */
export function ageRating(text) {
  const body = sections(text)["Age rating answers"] || "";
  const out = {};
  for (const line of body.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 5 || cells[1] === "Section" || /^-+$/.test(cells[1]))
      continue;
    let item = cells[2];
    const answer = cells[3].replaceAll("*", "").trim().toLowerCase();
    if (answer.startsWith("not applicable")) continue;
    for (const [label, key, kind] of AGE_ITEMS) {
      if (!item.includes(label)) continue;
      item = item.replace(label, "");
      const value = kind === "enum" ? ENUM[answer] : BOOL[answer];
      if (value === undefined)
        throw new Error(`age rating: '${label}' has answer '${cells[3]}'`);
      out[key] = value;
    }
    if (item.replace(/[,\s]/g, ""))
      throw new Error(
        `age rating: unknown item text '${item.trim()}' in '${cells[2]}'`
      );
  }
  return out;
}

/** What's New is read by people on the App Store, so it is plain text: no
 * links, ticket numbers, markdown or em and en dashes. A hand-written line
 * that slips in fails the run instead of reaching a reader. */
export function plainListingText(label, text) {
  if (text === undefined) return text;
  const leak = text.match(
    /\]\([^)]*\)|https?:\/\/|(^|\s)#\d+|\*\*|`|^\s*#{1,6}\s|^\s*[*-]\s|[\u2013\u2014]/m
  );
  if (leak)
    throw new Error(
      `${label} must be plain text; found ${JSON.stringify(leak[0].trim())}`
    );
  return text;
}

/** Everything the listing should hold, read from the repo. */
export function desiredListing(files) {
  const meta = {};
  for (const [file, locale] of Object.entries(LOCALES))
    meta[locale] = sections(files[file]);
  const en = meta["en-US"];
  const category = (name) => {
    if (!(name in CATEGORIES)) throw new Error(`unknown category ${name}`);
    return CATEGORIES[name];
  };
  const notes = reviewNotes(files["review-notes.md"]);
  const locales = {};
  for (const [locale, sec] of Object.entries(meta)) {
    locales[locale] = {
      info: {
        name: sec.Name,
        subtitle: sec.Subtitle,
        privacyPolicyUrl: en["Privacy Policy URL"],
      },
      version: {
        description: sec.Description,
        keywords: sec.Keywords,
        promotionalText: sec["Promotional text"],
        supportUrl: sec["Support URL"],
        marketingUrl: sec["Marketing URL"],
        whatsNew: plainListingText("What's New", sec["What's New"]),
      },
    };
  }
  return {
    versionString: marketingVersion(files["project.yml"]),
    copyright: en.Copyright,
    primaryCategory: category(en["Primary category"]),
    secondaryCategory: category(en["Secondary category"]),
    contentRightsDeclaration: "USES_THIRD_PARTY_CONTENT",
    ageRating: ageRating(files["review-notes.md"]),
    notes: trimBytes(notes),
    notesPlaceholder: notes.includes("<<operator:"),
    locales,
  };
}

export function readRepoFiles(root = IOS) {
  const read = (p) => readFileSync(path.join(root, p), "utf8");
  return {
    "metadata.en.md": read("AppStore/metadata.en.md"),
    "metadata.vi.md": read("AppStore/metadata.vi.md"),
    "review-notes.md": read("AppStore/review-notes.md"),
    "project.yml": read("project.yml"),
  };
}

/** Width and height of a PNG. */
export function pngSize(buf) {
  if (buf.length < 24 || buf.toString("latin1", 1, 4) !== "PNG")
    throw new Error("not a PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export function displayType(width, height) {
  const size = `${Math.min(width, height)}x${Math.max(width, height)}`;
  for (const [type, sizes] of Object.entries(DISPLAY))
    if (sizes.includes(size)) return type;
  return null;
}

/** Screenshots under dir (any depth), named <en|vi>-<NN>-<slug>.png, grouped by locale and display type in shot order. */
export function screenshotPlan(dir) {
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.png$/i.test(name)) files.push(p);
    }
  };
  walk(dir);
  const groups = new Map();
  for (const file of files) {
    const m = path.basename(file).match(/^(en|vi)-(\d\d)-[a-z0-9-]+\.png$/);
    if (!m)
      throw new Error(
        `screenshot name must be <en|vi>-<NN>-<slug>.png: ${file}`
      );
    const data = readFileSync(file);
    const { width, height } = pngSize(data);
    const type = displayType(width, height);
    if (!type)
      throw new Error(
        `${path.basename(file)}: ${width}x${height} fits no display type`
      );
    const locale = m[1] === "en" ? "en-US" : "vi";
    const key = `${locale} ${type}`;
    if (!groups.has(key))
      groups.set(key, { locale, displayType: type, shots: [] });
    groups.get(key).shots.push({
      file,
      order: m[2],
      fileName: path.basename(file),
      fileSize: data.length,
      checksum: crypto.createHash("md5").update(data).digest("hex"),
    });
  }
  const plan = [...groups.values()];
  for (const g of plan) {
    g.shots.sort((a, b) => a.order.localeCompare(b.order));
    if (g.shots.length > 10)
      throw new Error(
        `${g.locale} ${g.displayType}: ${g.shots.length} screenshots, maximum 10`
      );
  }
  return plan;
}

/** True when the set already holds these files in this order. */
export function sameShots(current, wanted) {
  return (
    current.length === wanted.length &&
    current.every(
      (c, i) =>
        c.fileName === wanted[i].fileName && c.checksum === wanted[i].checksum
    )
  );
}

/** Changed fields only: [{field, from, to}]. Undefined desired values are skipped. */
export function diff(current, desired) {
  const out = [];
  for (const [field, to] of Object.entries(desired)) {
    if (to === undefined) continue;
    const from = current?.[field] ?? null;
    if ((from ?? null) !== (to ?? null)) out.push({ field, from, to });
  }
  return out;
}

/**
 * Old screenshots to delete before uploading. A set holds ${MAX_SHOTS_PER_SET}, so
 * only as many as the new ones would push over the cap go early; the rest are
 * deleted after the upload, so a failed upload leaves the old listing intact.
 */
export function deleteBeforeUpload(current, incoming) {
  const over = Math.max(0, current.length + incoming - MAX_SHOTS_PER_SET);
  return { early: current.slice(0, over), late: current.slice(over) };
}

export function show(value) {
  if (value === null || value === undefined) return "(empty)";
  if (typeof value !== "string") return JSON.stringify(value);
  const one = value.replace(/\s+/g, " ");
  return one.length > 70
    ? `${JSON.stringify(`${one.slice(0, 67)}...`)} (${value.length} chars)`
    : JSON.stringify(one);
}

export { redact, signAppStoreJwt };

const api = (token) => ascClient(token);

async function getOrNull(asc, p) {
  try {
    return (await asc("GET", p))?.data ?? null;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

function keyPem() {
  if (process.env.ASC_KEY_P8) return process.env.ASC_KEY_P8;
  const file = process.env.ASC_KEY_PATH || process.env.ASC_KEY_P8_PATH;
  if (file) return readFileSync(file, "utf8");
  throw new Error(
    "set ASC_KEY_P8, or ASC_KEY_PATH / ASC_KEY_P8_PATH to the .p8 file"
  );
}

function contact() {
  const env = process.env;
  return {
    // ASC_CONTACT_* are the names testflight-notes.mjs reads.
    contactFirstName:
      env.ASC_REVIEW_CONTACT_FIRST_NAME || env.ASC_CONTACT_FIRST || undefined,
    contactLastName:
      env.ASC_REVIEW_CONTACT_LAST_NAME || env.ASC_CONTACT_LAST || undefined,
    contactEmail:
      env.ASC_REVIEW_CONTACT_EMAIL || env.ASC_CONTACT_EMAIL || undefined,
    contactPhone:
      env.ASC_REVIEW_CONTACT_PHONE || env.ASC_CONTACT_PHONE || undefined,
  };
}

function parseArgs(argv) {
  const args = { apply: false, submit: false, screenshots: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--apply") args.apply = true;
    else if (argv[i] === "--dry-run") args.apply = false;
    else if (argv[i] === "--submit") args.submit = true;
    else if (argv[i] === "--screenshots") args.screenshots = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  if (args.submit && (args.apply || args.screenshots))
    throw new Error(
      "--submit stands alone: it takes no --apply or --screenshots"
    );
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const keyId = process.env.ASC_KEY_ID;
  const issuer = process.env.ASC_ISSUER_ID;
  if (!keyId || !issuer)
    throw new Error("ASC_KEY_ID and ASC_ISSUER_ID are required");
  const want = desiredListing(readRepoFiles());
  const plan = args.screenshots ? screenshotPlan(args.screenshots) : [];
  const asc = api(signAppStoreJwt(keyPem(), { keyId, issuer }));
  const mode = args.submit
    ? "SUBMIT FOR REVIEW"
    : args.apply
      ? "APPLY"
      : "DRY RUN (nothing is written; pass --apply)";
  console.log(`App Store listing for ${BUNDLE_ID}: ${mode}`);
  let changes = 0;
  const report = (title, rows) => {
    if (!rows.length) return console.log(`= ${title}: up to date`);
    changes += rows.length;
    console.log(`~ ${title}`);
    for (const r of rows)
      console.log(`    ${r.field}: ${show(r.from)} -> ${show(r.to)}`);
  };

  const app = (
    await asc(
      "GET",
      `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}&limit=1`
    )
  ).data?.[0];
  if (!app) throw new Error(`no App Store Connect app for ${BUNDLE_ID}`);
  console.log(`app ${app.id} (${app.attributes.name})`);

  if (args.submit) {
    try {
      await submitForReview(asc, {
        appId: app.id,
        versionString: want.versionString,
      });
    } catch (error) {
      if (!(error instanceof Blocked)) throw error;
      console.log(redact(`BLOCKED: ${error.message}`));
      process.exitCode = 1;
    }
    return;
  }

  // App: content rights.
  const rights = diff(app.attributes, {
    contentRightsDeclaration: want.contentRightsDeclaration,
  });
  report("app content rights", rights);
  if (args.apply && rights.length) {
    await asc("PATCH", `/v1/apps/${app.id}`, {
      data: {
        type: "apps",
        id: app.id,
        attributes: { contentRightsDeclaration: want.contentRightsDeclaration },
      },
    });
  }

  // App info: the one still editable (the live one is READY_FOR_DISTRIBUTION).
  const infos =
    (
      await asc(
        "GET",
        `/v1/apps/${app.id}/appInfos?include=primaryCategory,secondaryCategory`
      )
    ).data || [];
  const info =
    infos.find(
      (i) =>
        (i.attributes.state || i.attributes.appStoreState) !==
        "READY_FOR_DISTRIBUTION"
    ) || infos[0];
  const infoState = info.attributes.state || info.attributes.appStoreState;
  console.log(`appInfo ${info.id} (${infoState})`);
  const cats = diff(
    {
      primaryCategory: info.relationships?.primaryCategory?.data?.id ?? null,
      secondaryCategory:
        info.relationships?.secondaryCategory?.data?.id ?? null,
    },
    {
      primaryCategory: want.primaryCategory,
      secondaryCategory: want.secondaryCategory,
    }
  );
  report("categories", cats);
  if (args.apply && cats.length) {
    const rel = (id) => ({ data: id ? { type: "appCategories", id } : null });
    await asc("PATCH", `/v1/appInfos/${info.id}`, {
      data: {
        type: "appInfos",
        id: info.id,
        relationships: {
          primaryCategory: rel(want.primaryCategory),
          secondaryCategory: rel(want.secondaryCategory),
        },
      },
    });
  }

  const infoLocs =
    (await asc("GET", `/v1/appInfos/${info.id}/appInfoLocalizations`)).data ||
    [];
  for (const [locale, loc] of Object.entries(want.locales)) {
    const cur = infoLocs.find((l) => l.attributes.locale === locale);
    const rows = diff(cur?.attributes, loc.info);
    report(`app info ${locale}${cur ? "" : " (new localization)"}`, rows);
    if (!args.apply || !rows.length) continue;
    if (cur)
      await asc("PATCH", `/v1/appInfoLocalizations/${cur.id}`, {
        data: {
          type: "appInfoLocalizations",
          id: cur.id,
          attributes: loc.info,
        },
      });
    else
      await asc("POST", "/v1/appInfoLocalizations", {
        data: {
          type: "appInfoLocalizations",
          attributes: { locale, ...loc.info },
          relationships: {
            appInfo: { data: { type: "appInfos", id: info.id } },
          },
        },
      });
  }

  // Age rating: only attributes this API version knows.
  const age = await getOrNull(
    asc,
    `/v1/appInfos/${info.id}/ageRatingDeclaration`
  );
  if (age) {
    const known = {};
    const unknown = [];
    for (const [k, v] of Object.entries(want.ageRating)) {
      if (k in age.attributes) known[k] = v;
      else unknown.push(k);
    }
    const rows = diff(age.attributes, known);
    report("age rating", rows);
    if (unknown.length)
      console.log(
        `    not in this API version, skipped: ${unknown.join(", ")}`
      );
    if (args.apply && rows.length)
      await asc("PATCH", `/v1/ageRatingDeclarations/${age.id}`, {
        data: { type: "ageRatingDeclarations", id: age.id, attributes: known },
      });
  } else
    console.log(`! age rating declaration not readable on appInfo ${info.id}`);

  // Version: the editable iOS version, or a new one at MARKETING_VERSION.
  const versions =
    (
      await asc(
        "GET",
        `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=50`
      )
    ).data || [];
  const state = (v) =>
    v.attributes.appVersionState || v.attributes.appStoreState;
  const shipped = versions.some((v) => SHIPPED.has(state(v)));
  let version = versions.find((v) => EDITABLE.has(state(v)));
  const versionWant = {
    versionString: want.versionString,
    copyright: want.copyright,
    releaseType: "AFTER_APPROVAL",
  };
  if (version) {
    const build = (await asc("GET", `/v1/appStoreVersions/${version.id}/build`))
      .data;
    console.log(
      `version ${version.attributes.versionString} (${state(version)}), attached build: ${build ? `${build.attributes.version} (${build.attributes.processingState})` : "none"}`
    );
    const rows = diff(version.attributes, versionWant);
    report("version", rows);
    if (build && rows.some((r) => r.field === "versionString"))
      console.log(
        `    build ${build.attributes.version} is attached to ${version.attributes.versionString}: check it after the change and attach a ${want.versionString} build after the version string changes`
      );
    if (args.apply && rows.length)
      await asc("PATCH", `/v1/appStoreVersions/${version.id}`, {
        data: {
          type: "appStoreVersions",
          id: version.id,
          attributes: versionWant,
        },
      });
  } else {
    report(
      `version (none editable: create ${want.versionString})`,
      diff({}, versionWant)
    );
    if (args.apply) {
      version = (
        await asc("POST", "/v1/appStoreVersions", {
          data: {
            type: "appStoreVersions",
            attributes: { platform: "IOS", ...versionWant },
            relationships: { app: { data: { type: "apps", id: app.id } } },
          },
        })
      ).data;
    }
  }
  if (!shipped)
    console.log(
      "    first App Store version: What's New is left out (App Store Connect does not take it)"
    );

  const versionLocs = version
    ? (
        await asc(
          "GET",
          `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`
        )
      ).data || []
    : [];
  const locIds = {};
  for (const [locale, loc] of Object.entries(want.locales)) {
    const attrs = { ...loc.version };
    if (!shipped) delete attrs.whatsNew;
    const cur = versionLocs.find((l) => l.attributes.locale === locale);
    if (cur) locIds[locale] = cur.id;
    const rows = diff(cur?.attributes, attrs);
    report(`version text ${locale}${cur ? "" : " (new localization)"}`, rows);
    if (!args.apply || !rows.length) continue;
    if (cur)
      await asc("PATCH", `/v1/appStoreVersionLocalizations/${cur.id}`, {
        data: {
          type: "appStoreVersionLocalizations",
          id: cur.id,
          attributes: attrs,
        },
      });
    else {
      const made = await asc("POST", "/v1/appStoreVersionLocalizations", {
        data: {
          type: "appStoreVersionLocalizations",
          attributes: { locale, ...attrs },
          relationships: {
            appStoreVersion: {
              data: { type: "appStoreVersions", id: version.id },
            },
          },
        },
      });
      locIds[locale] = made.data.id;
    }
  }

  // Review details.
  const detail = version
    ? await getOrNull(
        asc,
        `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`
      )
    : null;
  // The demo account and its "Sign-in required" box are set by the owner in
  // App Store Connect only, so they never pass through git.
  const reviewWant = { ...contact() };
  if (want.notesPlaceholder)
    console.log(
      "! review notes still hold an <<operator: ...>> line; notes are not written until review-notes.md is final"
    );
  else reviewWant.notes = want.notes;
  const missing = Object.entries(contact())
    .filter(([, v]) => !v)
    .map(([k]) => k);
  const reviewRows = diff(detail?.attributes, reviewWant).map((r) =>
    r.field === "contactPhone"
      ? { ...r, from: r.from ? "(set)" : null, to: "(set)" }
      : r
  );
  report("review details", reviewRows);
  if (missing.length) {
    const kept = missing.map(
      (k) =>
        k +
        (detail?.attributes?.[k]
          ? " (set in App Store Connect)"
          : " (EMPTY in App Store Connect)")
    );
    console.log(
      `    contact not in env, existing values kept: ${kept.join(", ")}; set ASC_REVIEW_CONTACT_* or ASC_CONTACT_*`
    );
  }
  if (want.notesPlaceholder)
    console.log(
      `    current notes in App Store Connect: ${detail?.attributes?.notes ? `${detail.attributes.notes.length} chars` : "empty"}`
    );
  // App Store Connect refuses any review details write (409) while a contact
  // field is empty there and the env gives none, so leave the notes for later
  // and go on with the screenshots.
  const contactUnset = missing.some((k) => !detail?.attributes?.[k]);
  if (args.apply && reviewRows.length && contactUnset)
    console.log(
      "    not written: App Store Connect takes review details only with the full contact; the rest of the listing is still applied"
    );
  if (args.apply && reviewRows.length && version && !contactUnset) {
    const attributes = Object.fromEntries(
      Object.entries(reviewWant).filter(([, v]) => v !== undefined)
    );
    if (detail)
      await asc("PATCH", `/v1/appStoreReviewDetails/${detail.id}`, {
        data: { type: "appStoreReviewDetails", id: detail.id, attributes },
      });
    else
      await asc("POST", "/v1/appStoreReviewDetails", {
        data: {
          type: "appStoreReviewDetails",
          attributes,
          relationships: {
            appStoreVersion: {
              data: { type: "appStoreVersions", id: version.id },
            },
          },
        },
      });
  }

  // Screenshots: replace a set only when its files or order differ.
  for (const group of plan) {
    const locId = locIds[group.locale];
    const label = `screenshots ${group.locale} ${group.displayType}`;
    const sets = locId
      ? (
          await asc(
            "GET",
            `/v1/appStoreVersionLocalizations/${locId}/appScreenshotSets?limit=50`
          )
        ).data || []
      : [];
    let set = sets.find(
      (s) => s.attributes.screenshotDisplayType === group.displayType
    );
    const current = set
      ? (
          (
            await asc(
              "GET",
              `/v1/appScreenshotSets/${set.id}/appScreenshots?limit=50`
            )
          ).data || []
        ).map((s) => ({
          id: s.id,
          fileName: s.attributes.fileName,
          checksum: s.attributes.sourceFileChecksum,
        }))
      : [];
    if (sameShots(current, group.shots)) {
      console.log(`= ${label}: up to date (${current.length})`);
      continue;
    }
    changes++;
    console.log(
      `~ ${label}: replace ${current.length} with ${group.shots.length} (${group.shots.map((s) => s.fileName).join(", ")})`
    );
    if (!args.apply) continue;
    if (!locId)
      throw new Error(`${label}: the version localization does not exist`);
    if (!set)
      set = (
        await asc("POST", "/v1/appScreenshotSets", {
          data: {
            type: "appScreenshotSets",
            attributes: { screenshotDisplayType: group.displayType },
            relationships: {
              appStoreVersionLocalization: {
                data: { type: "appStoreVersionLocalizations", id: locId },
              },
            },
          },
        })
      ).data;
    const { early, late } = deleteBeforeUpload(current, group.shots.length);
    for (const old of early)
      await asc("DELETE", `/v1/appScreenshots/${old.id}`);
    const ids = [];
    for (const shot of group.shots)
      ids.push(await uploadScreenshot(asc, set.id, shot));
    for (const old of late) await asc("DELETE", `/v1/appScreenshots/${old.id}`);
    await asc(
      "PATCH",
      `/v1/appScreenshotSets/${set.id}/relationships/appScreenshots`,
      { data: ids.map((id) => ({ type: "appScreenshots", id })) }
    );
  }

  console.log(
    changes
      ? `${changes} change(s) ${args.apply ? "written" : "to write"}`
      : "Listing matches the repo."
  );
  console.log(
    "Not submitted for review. Submit in App Store Connect after checklist.md section 7."
  );
}

/** Reserve, PUT each part, then commit with the MD5 checksum. */
async function uploadScreenshot(asc, setId, shot) {
  const data = readFileSync(shot.file);
  const reserved = (
    await asc("POST", "/v1/appScreenshots", {
      data: {
        type: "appScreenshots",
        attributes: { fileName: shot.fileName, fileSize: shot.fileSize },
        relationships: {
          appScreenshotSet: { data: { type: "appScreenshotSets", id: setId } },
        },
      },
    })
  ).data;
  for (const op of reserved.attributes.uploadOperations || []) {
    const headers = Object.fromEntries(
      (op.requestHeaders || []).map((h) => [h.name, h.value])
    );
    const part = data.subarray(op.offset, op.offset + op.length);
    const response = await fetchWithTimeout(
      op.url,
      {
        method: op.method,
        headers,
        body: part,
      },
      { timeoutMs: UPLOAD_TIMEOUT_MS }
    );
    if (!response.ok)
      throw new Error(
        `upload ${shot.fileName} part at ${op.offset} -> ${response.status}`
      );
  }
  await asc("PATCH", `/v1/appScreenshots/${reserved.id}`, {
    data: {
      type: "appScreenshots",
      id: reserved.id,
      attributes: { uploaded: true, sourceFileChecksum: shot.checksum },
    },
  });
  console.log(`    uploaded ${shot.fileName}`);
  return reserved.id;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(redact(error.message || error));
    process.exit(1);
  });
}
