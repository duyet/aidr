import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  applyPlan,
  describePlan,
  parseArgs,
  planAssets,
  pngInfo,
  readAssets,
  referenceName,
  sameImage,
  specProblems,
  specsFor,
} from "./asc-assets.mjs";

/** A PNG as far as the checks go: signature, IHDR (size, colour type), optional tRNS, IEND. */
function fakePng(width, height, { colorType = 2, trns = false, pad = 0 } = {}) {
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "latin1");
    data.copy(b, 8);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...(trns ? [chunk("tRNS", Buffer.from([0, 0]))] : []),
    chunk("IDAT", Buffer.alloc(pad)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const SIZES = { header: [3840, 1646], search: [3840, 2560] };

function assetDir(overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "assets-"));
  for (const kind of Object.keys(SIZES))
    for (const lang of ["en", "vi"]) {
      const name = `${kind}-${lang}.png`;
      writeFileSync(
        path.join(dir, name),
        overrides[name] ??
          fakePng(...SIZES[kind], { pad: lang === "en" ? 10 : 20 })
      );
    }
  return dir;
}

const HEADER_SPEC = {
  specId: "spec-header",
  shortName: "i3840x1646a0",
  dimensions: {
    minWidth: 3840,
    maxWidth: 3840,
    minHeight: 1646,
    maxHeight: 1646,
  },
  fileExtensions: [".png"],
  maxFileSize: 524288000,
};
const SEARCH_SPEC = {
  specId: "spec-search",
  shortName: "i3x2",
  dimensions: {
    minWidth: 1920,
    maxWidth: 3840,
    minHeight: 1280,
    maxHeight: 2560,
  },
  fileExtensions: [".jpg", ".png"],
  maxFileSize: 524288000,
};
const REF = {
  imageSpecs: [HEADER_SPEC, SEARCH_SPEC],
  placementTypes: [
    {
      placementTypeId: "PRODUCT_PAGE_HEADER_ASSET",
      specMappings: [
        { placementGroupId: "DEFAULT_PROFILE", specs: ["spec-header"] },
      ],
    },
    {
      placementTypeId: "APP_STORE_SEARCH_RESULTS_ASSET",
      specMappings: [
        { placementGroupId: "DEFAULT_PROFILE", specs: ["spec-search"] },
      ],
    },
  ],
};

/**
 * An in-memory App Store Connect: one app, one version, two localizations,
 * each with the old header and search placement. Every call is recorded.
 */
function fakeAsc({
  state = "PREPARE_FOR_SUBMISSION",
  failCreate = false,
} = {}) {
  const calls = [];
  const images = new Map();
  const placements = new Map();
  let next = 1;
  const addImage = (id, attrs) =>
    images.set(id, { type: "appAssetLibraryImages", id, attributes: attrs });
  const addPlacement = (id, loc, type, imageId) =>
    placements.set(id, { id, loc, type, imageId });
  for (const [loc, lang] of [
    ["L-en", "en"],
    ["L-vi", "vi"],
  ])
    for (const kind of ["header", "search"]) {
      const imageId = `old-${kind}-${lang}`;
      addImage(imageId, {
        fileName: `${kind}-${lang}.png`,
        fileSize: 1000,
        referenceName: `${kind}-${lang}.png`,
        state: "APPROVED",
        imageAsset: { width: SIZES[kind][0], height: SIZES[kind][1] },
      });
      addPlacement(
        `old-pl-${kind}-${lang}`,
        loc,
        kind === "header"
          ? "PRODUCT_PAGE_HEADER_ASSET"
          : "APP_STORE_SEARCH_RESULTS_ASSET",
        imageId
      );
    }
  const pending = new Map(); // image id -> polls left before it is processed
  const asc = async (method, url, body) => {
    calls.push([method, url, body]);
    const [route, query = ""] = url.split("?");
    const ok = (data, extra = {}) => ({ data, ...extra });
    if (method === "GET" && route === "/v1/apps") return ok([{ id: "APP" }]);
    if (method === "GET" && route === "/v1/apps/APP/appStoreVersions")
      return ok([
        {
          id: "V-old",
          attributes: {
            versionString: "0.1.29",
            appVersionState: "READY_FOR_DISTRIBUTION",
          },
        },
        {
          id: "V-new",
          attributes: { versionString: "0.1.33", appVersionState: state },
        },
      ]);
    if (method === "GET" && route === "/v1/apps/APP/assetLibrary")
      return ok({ id: "LIB" });
    if (method === "GET" && route === "/v1/appAssetLibraryRefData")
      return ok([{ attributes: REF }]);
    if (
      method === "GET" &&
      route === "/v1/appStoreVersions/V-new/appStoreVersionLocalizations"
    )
      return ok([
        { id: "L-en", attributes: { locale: "en-US" } },
        { id: "L-vi", attributes: { locale: "vi" } },
      ]);
    let m = /^\/v1\/appStoreVersionLocalizations\/(L-\w+)\/placements$/.exec(
      route
    );
    if (method === "GET" && m) {
      const type = /filter\[placementType\]=(\w+)/.exec(query)[1];
      const mine = [...placements.values()].filter(
        (p) => p.loc === m[1] && p.type === type
      );
      return ok(
        mine.map((p) => ({
          id: p.id,
          attributes: { placementType: p.type },
          relationships: { image: { data: { id: p.imageId } } },
        })),
        { included: mine.map((p) => images.get(p.imageId)) }
      );
    }
    if (method === "GET" && route === "/v1/appAssetLibraries/LIB/images") {
      const ref = decodeURIComponent(
        /filter\[referenceName\]=([^&]+)/.exec(query)[1]
      );
      return ok(
        [...images.values()].filter((i) => i.attributes.referenceName === ref)
      );
    }
    if (method === "POST" && route === "/v1/appAssetLibraryImages") {
      const id = `new-${next++}`;
      addImage(id, { ...body.data.attributes, state: "AWAITING_UPLOAD" });
      return ok({
        id,
        attributes: {
          uploadOperations: [
            {
              method: "PUT",
              url: `https://blob/${id}`,
              offset: 0,
              length: body.data.attributes.fileSize,
              requestHeaders: [{ name: "Content-Type", value: "image/png" }],
            },
          ],
        },
      });
    }
    m = /^\/v1\/appAssetLibraryImages\/([\w-]+)$/.exec(route);
    if (method === "PATCH" && m) {
      images.get(m[1]).attributes.state = "UPLOAD_COMPLETE";
      pending.set(m[1], 2);
      return ok({ id: m[1] });
    }
    if (method === "GET" && m) {
      const img = images.get(m[1]);
      const left = pending.get(m[1]);
      if (left === 0) {
        img.attributes.state = "PREPARE_FOR_SUBMISSION";
        img.attributes.specId = img.attributes.fileName.startsWith("header")
          ? "spec-header"
          : "spec-search";
      } else if (left) pending.set(m[1], left - 1);
      return ok(img);
    }
    m = /^\/v1\/appAssetLibraryPlacements\/([\w-]+)$/.exec(route);
    if (method === "DELETE" && m) {
      placements.delete(m[1]);
      return null;
    }
    if (method === "POST" && route === "/v1/appAssetLibraryPlacements") {
      const rel = body.data.relationships;
      const loc = rel.appStoreVersionLocalization.data.id;
      const type = body.data.attributes.placementType;
      if (failCreate && rel.image.data.id.startsWith("new-"))
        throw new Error(
          "POST /v1/appAssetLibraryPlacements -> 409 not editable"
        );
      if (
        [...placements.values()].some((p) => p.loc === loc && p.type === type)
      )
        throw new Error("409 maxCount is 1");
      const id = `pl-${next++}`;
      addPlacement(id, loc, type, rel.image.data.id);
      return ok({ id });
    }
    throw new Error(`unexpected ${method} ${url}`);
  };
  return { asc, calls, images, placements };
}

const writes = (calls) => calls.filter(([m]) => m !== "GET");
const opts = (extra = {}) => ({
  put: async () => {},
  sleep: async () => {},
  log: () => {},
  ...extra,
});

test("pngInfo reads the size and flags every kind of transparency", () => {
  assert.deepEqual(
    (({ width, height, alpha }) => ({ width, height, alpha }))(
      pngInfo(fakePng(3840, 1646))
    ),
    { width: 3840, height: 1646, alpha: false }
  );
  assert.equal(pngInfo(fakePng(10, 10, { colorType: 6 })).alpha, true);
  assert.equal(pngInfo(fakePng(10, 10, { colorType: 4 })).alpha, true);
  assert.equal(pngInfo(fakePng(10, 10, { trns: true })).alpha, true);
  assert.throws(() => pngInfo(Buffer.alloc(40)), /not a PNG/);
});

test("an alpha PNG or a missing file fails before any API call", () => {
  const alpha = assetDir({
    "search-vi.png": fakePng(3840, 2560, { colorType: 6 }),
  });
  assert.throws(() => readAssets(alpha), /search-vi\.png has an alpha channel/);
  const trns = assetDir({
    "header-en.png": fakePng(3840, 1646, { trns: true }),
  });
  assert.throws(() => readAssets(trns), /header-en\.png has an alpha channel/);
  assert.throws(
    () => readAssets(mkdtempSync(path.join(os.tmpdir(), "empty-"))),
    /missing .*header-en\.png/
  );
});

test("the four files map to a placement type and a locale each", () => {
  const assets = readAssets(assetDir());
  assert.deepEqual(
    assets.map((a) => [a.fileName, a.type, a.locale]),
    [
      ["header-en.png", "PRODUCT_PAGE_HEADER_ASSET", "en-US"],
      ["header-vi.png", "PRODUCT_PAGE_HEADER_ASSET", "vi"],
      ["search-en.png", "APP_STORE_SEARCH_RESULTS_ASSET", "en-US"],
      ["search-vi.png", "APP_STORE_SEARCH_RESULTS_ASSET", "vi"],
    ]
  );
  assert.match(assets[0].referenceName, /^header-en\.png sha256:[0-9a-f]{12}$/);
});

test("a file must fit a spec the reference data lists for its placement type", () => {
  const [header, , search] = readAssets(assetDir());
  assert.deepEqual(specProblems(header, specsFor(REF, header.type)), []);
  // The search spec is a range, so a smaller 3:2 file is fine.
  assert.deepEqual(
    specProblems(
      { ...search, width: 1920, height: 1280 },
      specsFor(REF, search.type)
    ),
    []
  );
  assert.match(
    specProblems({ ...header, width: 3000 }, specsFor(REF, header.type))[0],
    /3000x1646 is outside/
  );
  assert.match(
    specProblems(
      { ...search, fileName: "search-en.webp" },
      specsFor(REF, search.type)
    )[0],
    /extension/
  );
  assert.throws(() => specsFor(REF, "NOPE_ASSET"), /no NOPE_ASSET/);
});

test("same hash is the same file; a bare-name image needs the same name and size", () => {
  const [a] = readAssets(assetDir());
  const img = (referenceName, fileSize, fileName = a.fileName) => ({
    attributes: { referenceName, fileSize, fileName },
  });
  assert.equal(sameImage(img(referenceName(a.fileName, a.sha), 1), a), true);
  assert.equal(
    sameImage(img(referenceName(a.fileName, "0".repeat(64)), a.size), a),
    false
  );
  assert.equal(sameImage(img(a.fileName, a.size), a), true);
  assert.equal(sameImage(img(a.fileName, a.size + 1), a), false);
  assert.equal(sameImage(null, a), false);
});

test("dry run reads only: the plan writes nothing and says what would change", async () => {
  const fake = fakeAsc();
  const plan = await planAssets(fake.asc, readAssets(assetDir()));
  assert.equal(writes(fake.calls).length, 0);
  assert.equal(plan.version.attributes.versionString, "0.1.33");
  assert.deepEqual(
    plan.rows.map((r) => r.action),
    ["replace", "replace", "replace", "replace"]
  );
  const text = describePlan(plan).join("\n");
  assert.match(text, /version 0\.1\.33 \(PREPARE_FOR_SUBMISSION\): editable/);
  assert.match(
    text,
    /~ en-US PRODUCT_PAGE_HEADER_ASSET: header-en\.png 3840x1646 1000 B \[APPROVED\] -> header-en\.png/
  );
});

test("apply uploads every image, then swaps each placement: delete before create", async () => {
  const fake = fakeAsc();
  const assets = readAssets(assetDir());
  const plan = await planAssets(fake.asc, assets);
  const uploaded = [];
  const n = await applyPlan(
    fake.asc,
    plan,
    opts({ put: async (op) => uploaded.push(op.url) })
  );
  assert.equal(n, 4);
  assert.equal(uploaded.length, 4);
  const kinds = writes(fake.calls).map(
    ([m, u]) => `${m} ${u.replace(/new-\d+|pl-\d+|old-pl-[\w-]+/, "ID")}`
  );
  // Four reservations and commits come before the first placement write.
  const firstPlacement = kinds.findIndex((k) => k.includes("Placements"));
  assert.equal(
    kinds
      .slice(0, firstPlacement)
      .filter((k) => k.startsWith("POST /v1/appAssetLibraryImages")).length,
    4
  );
  assert.equal(
    kinds.slice(0, firstPlacement).filter((k) => k.startsWith("PATCH")).length,
    4
  );
  assert.deepEqual(kinds.slice(firstPlacement, firstPlacement + 2), [
    "DELETE /v1/appAssetLibraryPlacements/ID",
    "POST /v1/appAssetLibraryPlacements",
  ]);
  // Commit sends uploaded alone, and the image carries its category and hash.
  const commit = fake.calls.find(([m]) => m === "PATCH");
  assert.deepEqual(commit[2].data.attributes, { uploaded: true });
  const reserve = fake.calls.find(
    ([m, u]) => m === "POST" && u === "/v1/appAssetLibraryImages"
  );
  assert.equal(reserve[2].data.attributes.category, "CREATIVE_ASSETS");
  assert.equal(
    reserve[2].data.attributes.referenceName,
    assets[0].referenceName
  );
  // Every locale now points at its own new image, and no library image was deleted.
  const placed = [...fake.placements.values()].map((p) => p.imageId);
  assert.equal(placed.length, 4);
  assert.ok(placed.every((id) => id.startsWith("new-")));
  assert.equal(
    fake.calls.some(
      ([m, u]) => m === "DELETE" && u.includes("appAssetLibraryImages")
    ),
    false
  );
});

test("a delete never runs before the new image is processed", async () => {
  const fake = fakeAsc();
  const plan = await planAssets(fake.asc, readAssets(assetDir()));
  await applyPlan(fake.asc, plan, opts());
  const firstDelete = fake.calls.findIndex(([m]) => m === "DELETE");
  const lastProcessedRead = fake.calls
    .map(([m, u], i) => [m, u, i])
    .filter(([m, u]) => m === "GET" && /appAssetLibraryImages\/new-/.test(u))
    .pop()[2];
  assert.ok(lastProcessedRead < firstDelete);
});

test("a second run with the same files changes nothing", async () => {
  const fake = fakeAsc();
  await applyPlan(
    fake.asc,
    await planAssets(fake.asc, readAssets(assetDir())),
    opts()
  );
  const before = fake.calls.length;
  const again = await planAssets(fake.asc, readAssets(assetDir()));
  assert.deepEqual(
    again.rows.map((r) => r.action),
    ["same", "same", "same", "same"]
  );
  assert.equal(await applyPlan(fake.asc, again, opts()), 0);
  assert.equal(writes(fake.calls.slice(before)).length, 0);
});

test("an image already in the library under this hash is reused, not uploaded again", async () => {
  const fake = fakeAsc();
  const assets = readAssets(assetDir());
  fake.images.set("kept", {
    id: "kept",
    attributes: {
      referenceName: assets[0].referenceName,
      state: "PREPARE_FOR_SUBMISSION",
      fileName: assets[0].fileName,
    },
  });
  const plan = await planAssets(fake.asc, assets);
  assert.equal(plan.rows[0].inLibrary.id, "kept");
  await applyPlan(fake.asc, plan, opts());
  const reserves = fake.calls.filter(
    ([m, u]) => m === "POST" && u === "/v1/appAssetLibraryImages"
  );
  assert.equal(reserves.length, 3);
  assert.equal(
    fake.placements.get(
      [...fake.placements.keys()].find(
        (k) => fake.placements.get(k).imageId === "kept"
      )
    ).loc,
    "L-en"
  );
});

for (const state of [
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "READY_FOR_DISTRIBUTION",
]) {
  test(`a version in ${state} is shown but never written`, async () => {
    const fake = fakeAsc({ state });
    const plan = await planAssets(fake.asc, readAssets(assetDir()));
    assert.equal(plan.editable, false);
    assert.match(describePlan(plan).join("\n"), /LOCKED/);
    await assert.rejects(
      applyPlan(fake.asc, plan, opts()),
      new RegExp(`is ${state}`)
    );
    assert.equal(writes(fake.calls).length, 0);
  });
}

test("a spec problem blocks the apply before any write", async () => {
  const fake = fakeAsc();
  const bad = assetDir({ "header-vi.png": fakePng(3000, 1646) });
  const plan = await planAssets(fake.asc, readAssets(bad));
  assert.equal(plan.problems.length, 1);
  await assert.rejects(
    applyPlan(fake.asc, plan, opts()),
    /3000x1646 is outside/
  );
  assert.equal(writes(fake.calls).length, 0);
});

test("a failed create puts the old placement back", async () => {
  const fake = fakeAsc({ failCreate: true });
  const plan = await planAssets(fake.asc, readAssets(assetDir()));
  await assert.rejects(
    applyPlan(fake.asc, plan, opts()),
    /409 not editable; the old placement is back/
  );
  const header = [...fake.placements.values()].find(
    (p) => p.loc === "L-en" && p.type === "PRODUCT_PAGE_HEADER_ASSET"
  );
  assert.equal(header.imageId, "old-header-en");
});

test("a processing failure stops before any placement changes", async () => {
  const fake = fakeAsc();
  const plan = await planAssets(fake.asc, readAssets(assetDir()));
  const get = fake.asc;
  const failing = async (method, url, body) => {
    const r = await get(method, url, body);
    if (method === "GET" && /appAssetLibraryImages\/new-/.test(url)) {
      r.data.attributes.state = "FAILED";
      r.data.attributes.stateDetails = "bad pixels";
    }
    return r;
  };
  await assert.rejects(
    applyPlan(failing, plan, opts()),
    /processing failed \(bad pixels\)/
  );
  assert.equal(
    fake.calls.some(
      ([m, u]) => m === "DELETE" || u === "/v1/appAssetLibraryPlacements"
    ),
    false
  );
});

test("a processed image on the wrong spec is refused", async () => {
  const fake = fakeAsc();
  const plan = await planAssets(fake.asc, readAssets(assetDir()));
  const wrong = async (method, url, body) => {
    const r = await fake.asc(method, url, body);
    if (
      method === "GET" &&
      /appAssetLibraryImages\/new-/.test(url) &&
      r.data.attributes.specId
    )
      r.data.attributes.specId = "other-spec";
    return r;
  };
  await assert.rejects(
    applyPlan(wrong, plan, opts()),
    /matched spec other-spec/
  );
  assert.equal(
    fake.calls.some(([m]) => m === "DELETE"),
    false
  );
});

test("nothing it calls submits for review or edits the version", async () => {
  const fake = fakeAsc();
  await applyPlan(
    fake.asc,
    await planAssets(fake.asc, readAssets(assetDir())),
    opts()
  );
  for (const [method, url] of fake.calls) {
    assert.doesNotMatch(url, /reviewSubmission/);
    assert.equal(method === "PATCH" && /appStoreVersions/.test(url), false);
    assert.equal(
      method !== "GET" && /appStoreVersion(Localization)?s?\//.test(url),
      false
    );
  }
});

test("arguments: a directory, optional --apply and --version, nothing else", () => {
  assert.deepEqual(parseArgs(["out"]), {
    apply: false,
    version: null,
    dir: "out",
  });
  assert.deepEqual(parseArgs(["--apply", "--version", "0.1.34", "out"]), {
    apply: true,
    version: "0.1.34",
    dir: "out",
  });
  assert.throws(() => parseArgs([]), /usage/);
  assert.throws(() => parseArgs(["--submit", "out"]), /unknown argument/);
});
