// Replaces the App Store product page header image and the search results
// image of AI;DR (oneni.aidr.app) per locale, through the App Store Connect
// App Asset Library API.
//
//   node apps/ios/scripts/asc-assets.mjs <dir>            # dry run: print current vs desired, write nothing
//   node apps/ios/scripts/asc-assets.mjs --apply <dir>    # upload and swap the placements
//   node apps/ios/scripts/asc-assets.mjs --version 0.1.34 <dir>
//
// <dir> holds header-en.png, header-vi.png, search-en.png and search-vi.png
// (apps/ios/AppStore/header/render.sh writes them). The two kinds map to the
// placement types PRODUCT_PAGE_HEADER_ASSET and APP_STORE_SEARCH_RESULTS_ASSET
// (placement group DEFAULT_PROFILE) of an App Store version localization.
//
// A placement cannot change after it is created and holds one image, so a swap
// deletes the old placement and creates a new one. Apple only allows that
// while the version is editable (the same states as asc-listing.mjs), so
// --apply writes nothing and exits 1 for any other state. The script never
// submits anything for review, never edits the version itself, and never
// deletes or archives a library image (the old ones back the live page).
//
// The API holds no checksum, so the image's referenceName carries the first 12
// hex digits of the file's sha256. Same hash in the placed image's
// referenceName means skip; an image placed before this script existed has the
// bare file name, which counts as the same only with the same file size.
//
// Auth: as asc-listing.mjs (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 or ASC_KEY_PATH).
import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  ascClient,
  fetchWithTimeout,
  redact,
  signAppStoreJwt,
} from "./asc-client.mjs";
import { BUNDLE_ID, EDITABLE } from "./asc-listing.mjs";

const UPLOAD_TIMEOUT_MS = 120_000;
const PROCESS_TIMEOUT_MS = 5 * 60_000;
const GROUP = "DEFAULT_PROFILE";

/** File prefix -> placement type. */
export const KINDS = {
  header: "PRODUCT_PAGE_HEADER_ASSET",
  search: "APP_STORE_SEARCH_RESULTS_ASSET",
};
/** File suffix -> App Store Connect locale. */
export const LOCALES = { en: "en-US", vi: "vi" };

/** Image states after which the file is processed and can be placed. */
const PROCESSED = new Set([
  "PREPARE_FOR_SUBMISSION",
  "COMPLETE",
  "READY_FOR_REVIEW",
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "ACCEPTED",
  "APPROVED",
]);
/** States of a library image of ours that is worth waiting for or reusing. */
const REUSABLE = new Set(["UPLOAD_COMPLETE", ...PROCESSED]);

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** Size and alpha of a PNG: IHDR colour type 4 or 6, or any tRNS chunk, means transparency. */
export function pngInfo(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new Error("not a PNG");
  const colorType = buf[25];
  let alpha = colorType === 4 || colorType === 6;
  for (let at = 8; at + 8 <= buf.length; ) {
    const length = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    if (type === "tRNS") alpha = true;
    if (type === "IDAT" || type === "IEND") break;
    at += 12 + length;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType,
    alpha,
  };
}

/** The label stored in referenceName: the file name plus a short content hash. */
export function referenceName(fileName, sha) {
  return `${fileName} sha256:${sha.slice(0, 12)}`;
}

/** Reads <kind>-<lang>.png for every kind and locale under dir; throws on a missing file or an alpha channel. */
export function readAssets(dir) {
  const assets = [];
  for (const [kind, type] of Object.entries(KINDS)) {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const fileName = `${kind}-${lang}.png`;
      const file = path.join(dir, fileName);
      if (!existsSync(file)) throw new Error(`missing ${file}`);
      const buf = readFileSync(file);
      let info;
      try {
        info = pngInfo(buf);
      } catch (error) {
        throw new Error(`${fileName}: ${error.message}`);
      }
      if (info.alpha)
        throw new Error(
          `${fileName} has an alpha channel; App Store Connect refuses it (flatten to RGB)`
        );
      const sha = crypto.createHash("sha256").update(buf).digest("hex");
      assets.push({
        kind,
        type,
        lang,
        locale,
        fileName,
        buf,
        size: buf.length,
        width: info.width,
        height: info.height,
        sha,
        referenceName: referenceName(fileName, sha),
      });
    }
  }
  return assets;
}

/** Image specs the reference data allows for a placement type and group. */
export function specsFor(refData, type, group = GROUP) {
  const mapping = refData?.placementTypes
    ?.find((t) => t.placementTypeId === type)
    ?.specMappings?.find((m) => m.placementGroupId === group);
  if (!mapping) throw new Error(`reference data has no ${type} in ${group}`);
  return (refData.imageSpecs || []).filter((s) =>
    mapping.specs.includes(s.specId)
  );
}

/** Why a file does not fit any spec of its placement type; empty when it does. */
export function specProblems(asset, specs) {
  if (!specs.length) return [`no image spec for ${asset.type}`];
  const reasons = [];
  for (const s of specs) {
    const d = s.dimensions;
    const why = [];
    if (
      asset.width < d.minWidth ||
      asset.width > d.maxWidth ||
      asset.height < d.minHeight ||
      asset.height > d.maxHeight
    )
      why.push(
        `${asset.width}x${asset.height} is outside ${d.minWidth}-${d.maxWidth}x${d.minHeight}-${d.maxHeight}`
      );
    if (!s.fileExtensions.includes(path.extname(asset.fileName)))
      why.push(`extension not in ${s.fileExtensions.join(",")}`);
    if (asset.size > s.maxFileSize) why.push(`over ${s.maxFileSize} bytes`);
    if (!why.length) return [];
    reasons.push(`${s.shortName}: ${why.join("; ")}`);
  }
  return [`${asset.fileName} fits no spec (${reasons.join(" | ")})`];
}

/** True when the placed library image already is this file. */
export function sameImage(image, asset) {
  if (!image) return false;
  const a = image.attributes;
  const hash = /sha256:([0-9a-f]{12})$/.exec(a.referenceName || "");
  if (hash) return hash[1] === asset.sha.slice(0, 12);
  return a.fileName === asset.fileName && a.fileSize === asset.size;
}

function versionOrder(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

const stateOf = (v) =>
  v.attributes.appVersionState || v.attributes.appStoreState;

/** The version to change: the one asked for, else the highest version string. */
export function pickVersion(versions, wanted) {
  const found = wanted
    ? versions.find((v) => v.attributes.versionString === wanted)
    : [...versions].sort((a, b) =>
        versionOrder(b.attributes.versionString, a.attributes.versionString)
      )[0];
  if (!found)
    throw new Error(
      wanted ? `no version ${wanted}` : "the app has no iOS App Store version"
    );
  return found;
}

const q = encodeURIComponent;

/** Reads the app, library, reference data and current placements; writes nothing. */
export async function planAssets(asc, assets, { versionString } = {}) {
  const app = (
    await asc("GET", `/v1/apps?filter[bundleId]=${q(BUNDLE_ID)}&limit=1`)
  ).data?.[0];
  if (!app) throw new Error(`no app with bundle id ${BUNDLE_ID}`);
  const versions = (
    await asc(
      "GET",
      `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=50`
    )
  ).data;
  const version = pickVersion(versions, versionString);
  const state = stateOf(version);
  const library = (await asc("GET", `/v1/apps/${app.id}/assetLibrary`)).data;
  const refData = (await asc("GET", "/v1/appAssetLibraryRefData")).data?.[0]
    ?.attributes;
  const locs = (
    await asc(
      "GET",
      `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`
    )
  ).data;

  const problems = [];
  const rows = [];
  for (const asset of assets) {
    const specs = specsFor(refData, asset.type);
    problems.push(...specProblems(asset, specs));
    const loc = locs.find((l) => l.attributes.locale === asset.locale);
    if (!loc) {
      problems.push(
        `version ${version.attributes.versionString} has no ${asset.locale} localization`
      );
      continue;
    }
    const placed = await asc(
      "GET",
      `/v1/appStoreVersionLocalizations/${loc.id}/placements?filter[placementType]=${asset.type}&filter[placementGroup]=${GROUP}&include=image&limit=50`
    );
    const placement = placed.data.find(
      (p) => p.attributes.placementType === asset.type
    );
    const image = placement
      ? (placed.included || []).find(
          (i) => i.id === placement.relationships.image.data.id
        )
      : null;
    const inLibrary = (
      await asc(
        "GET",
        `/v1/appAssetLibraries/${library.id}/images?filter[referenceName]=${q(asset.referenceName)}&limit=50`
      )
    ).data.find(
      (i) =>
        i.attributes.referenceName === asset.referenceName &&
        REUSABLE.has(i.attributes.state)
    );
    rows.push({
      asset,
      localizationId: loc.id,
      placement: placement || null,
      image: image || null,
      inLibrary: inLibrary || null,
      specIds: specs.map((s) => s.specId),
      action: sameImage(image, asset) ? "same" : placement ? "replace" : "add",
    });
  }
  return {
    app,
    version,
    state,
    editable: EDITABLE.has(state),
    library,
    rows,
    problems,
  };
}

const kb = (n) => `${n} B`;

/** The dry-run lines of a plan. */
export function describePlan(plan) {
  const v = plan.version.attributes.versionString;
  const lines = [
    `version ${v} (${plan.state}): ${plan.editable ? "editable" : "LOCKED, placements cannot change in this state; --apply writes nothing"}`,
    `asset library ${plan.library.id}`,
  ];
  for (const p of plan.problems) lines.push(`! ${p}`);
  for (const r of plan.rows) {
    const a = r.asset;
    const cur = r.image
      ? `${r.image.attributes.fileName} ${r.image.attributes.imageAsset?.width}x${r.image.attributes.imageAsset?.height} ${kb(r.image.attributes.fileSize)} [${r.image.attributes.state}]`
      : "none";
    const want = `${a.fileName} ${a.width}x${a.height} ${kb(a.size)} sha256:${a.sha.slice(0, 12)}`;
    const how = r.inLibrary
      ? `reuse library image ${r.inLibrary.id}`
      : "upload new image";
    lines.push(
      r.action === "same"
        ? `= ${a.locale} ${a.type}: up to date (${cur})`
        : `~ ${a.locale} ${a.type}: ${cur} -> ${want} (${r.action}: ${how})`
    );
  }
  return lines;
}

async function putParts(data, operations, put) {
  for (const op of operations) {
    const headers = Object.fromEntries(
      (op.requestHeaders || []).map((h) => [h.name, h.value])
    );
    await put(op, headers, data.subarray(op.offset, op.offset + op.length));
  }
}

const defaultPut = async (op, headers, body) => {
  const response = await fetchWithTimeout(
    op.url,
    { method: op.method, headers, body },
    { timeoutMs: UPLOAD_TIMEOUT_MS }
  );
  if (!response.ok)
    throw new Error(`upload part at ${op.offset} -> ${response.status}`);
};

/** Reserve, upload, commit and wait for one library image; returns its id. */
async function uploadImage(asc, plan, row, { put, log }) {
  const a = row.asset;
  const reserved = (
    await asc("POST", "/v1/appAssetLibraryImages", {
      data: {
        type: "appAssetLibraryImages",
        attributes: {
          fileName: a.fileName,
          fileSize: a.size,
          category: "CREATIVE_ASSETS",
          referenceName: a.referenceName,
        },
        relationships: {
          assetLibrary: {
            data: { type: "appAssetLibraries", id: plan.library.id },
          },
        },
      },
    })
  ).data;
  await putParts(a.buf, reserved.attributes.uploadOperations || [], put);
  await asc("PATCH", `/v1/appAssetLibraryImages/${reserved.id}`, {
    data: {
      type: "appAssetLibraryImages",
      id: reserved.id,
      attributes: { uploaded: true },
    },
  });
  log(`    uploaded ${a.fileName} as ${reserved.id}`);
  return reserved.id;
}

async function waitProcessed(
  asc,
  id,
  row,
  { sleep, timeoutMs = PROCESS_TIMEOUT_MS }
) {
  const start = Date.now();
  for (;;) {
    const image = (await asc("GET", `/v1/appAssetLibraryImages/${id}`)).data;
    const { state, stateDetails, specId } = image.attributes;
    if (state === "FAILED")
      throw new Error(
        `${row.asset.fileName}: processing failed (${stateDetails || "no detail"}); image ${id} stays in the library, delete it by hand`
      );
    if (PROCESSED.has(state)) {
      if (specId && !row.specIds.includes(specId))
        throw new Error(
          `${row.asset.fileName}: matched spec ${specId}, not one of ${row.specIds.join(", ")}`
        );
      return;
    }
    if (Date.now() - start > timeoutMs)
      throw new Error(
        `${row.asset.fileName}: still ${state} after ${timeoutMs / 1000}s`
      );
    await sleep(3000);
  }
}

const placementBody = (type, imageId, localizationId) => ({
  data: {
    type: "appAssetLibraryPlacements",
    attributes: { placementType: type, placementGroup: GROUP },
    relationships: {
      image: { data: { type: "appAssetLibraryImages", id: imageId } },
      appStoreVersionLocalization: {
        data: { type: "appStoreVersionLocalizations", id: localizationId },
      },
    },
  },
});

/**
 * Writes the plan. Every image is uploaded and processed before the first
 * placement changes, so a bad file never leaves a locale without an image. A
 * failed create after a delete puts the old placement back.
 */
export async function applyPlan(
  asc,
  plan,
  {
    put = defaultPut,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log = console.log,
    processTimeoutMs,
  } = {}
) {
  if (plan.problems.length)
    throw new Error(`not applying: ${plan.problems.join("; ")}`);
  if (!plan.editable)
    throw new Error(
      `not applying: version ${plan.version.attributes.versionString} is ${plan.state}; placements only change while it is editable`
    );
  const todo = plan.rows.filter((r) => r.action !== "same");
  const imageIds = new Map();
  for (const row of todo) {
    const id =
      row.inLibrary?.id ?? (await uploadImage(asc, plan, row, { put, log }));
    await waitProcessed(asc, id, row, { sleep, timeoutMs: processTimeoutMs });
    imageIds.set(row, id);
  }
  for (const row of todo) {
    const a = row.asset;
    const id = imageIds.get(row);
    if (row.placement)
      await asc("DELETE", `/v1/appAssetLibraryPlacements/${row.placement.id}`);
    try {
      await asc(
        "POST",
        "/v1/appAssetLibraryPlacements",
        placementBody(a.type, id, row.localizationId)
      );
    } catch (error) {
      let restored = "nothing to restore";
      if (row.placement && row.image) {
        try {
          await asc(
            "POST",
            "/v1/appAssetLibraryPlacements",
            placementBody(a.type, row.image.id, row.localizationId)
          );
          restored = "the old placement is back";
        } catch (again) {
          restored = `the old image ${row.image.id} is NOT placed again (${again.message})`;
        }
      }
      throw new Error(`${a.locale} ${a.type}: ${error.message}; ${restored}`);
    }
    log(`    placed ${a.fileName} on ${a.locale} ${a.type}`);
  }
  return todo.length;
}

function keyPem() {
  if (process.env.ASC_KEY_P8) return process.env.ASC_KEY_P8;
  const file = process.env.ASC_KEY_PATH || process.env.ASC_KEY_P8_PATH;
  if (file) return readFileSync(file, "utf8");
  throw new Error(
    "set ASC_KEY_P8, or ASC_KEY_PATH / ASC_KEY_P8_PATH to the .p8 file"
  );
}

export function parseArgs(argv) {
  const args = { apply: false, version: null, dir: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--apply") args.apply = true;
    else if (argv[i] === "--dry-run") args.apply = false;
    else if (argv[i] === "--version") args.version = argv[++i];
    else if (argv[i].startsWith("--"))
      throw new Error(`unknown argument ${argv[i]}`);
    else if (args.dir) throw new Error(`unexpected argument ${argv[i]}`);
    else args.dir = argv[i];
  }
  if (!args.dir)
    throw new Error("usage: asc-assets.mjs [--apply] [--version X.Y.Z] <dir>");
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const keyId = process.env.ASC_KEY_ID;
  const issuer = process.env.ASC_ISSUER_ID;
  if (!keyId || !issuer)
    throw new Error("ASC_KEY_ID and ASC_ISSUER_ID are required");
  const assets = readAssets(args.dir);
  const asc = ascClient(signAppStoreJwt(keyPem(), { keyId, issuer }));
  console.log(
    `App Store header and search images for ${BUNDLE_ID}: ${args.apply ? "APPLY" : "DRY RUN (nothing is written; pass --apply)"}`
  );
  const plan = await planAssets(asc, assets, { versionString: args.version });
  for (const line of describePlan(plan)) console.log(line);
  if (!args.apply) return;
  const changed = await applyPlan(asc, plan);
  console.log(
    changed ? `applied ${changed} placement(s)` : "nothing to change"
  );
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
