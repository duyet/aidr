// App Store Connect analytics for AI;DR for iPhone: installs, deletions,
// sessions and daily unique devices, from the Analytics Reports API. No SDK
// in the app and no identifier: Apple measures only users who share analytics.
//
//   node apps/ios/scripts/asc-analytics.mjs            # report what exists, change nothing
//   node apps/ios/scripts/asc-analytics.mjs --start    # also open the ONGOING report request
//
// Apple prepares the first reports one to two days after the request, then
// one instance per day. Run it through ios-analytics.yml (the keys are
// GitHub secrets only).
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { ascClient, fetchWithTimeout, signAppStoreJwt } from "./asc-client.mjs";

const BUNDLE_ID = "oneni.aidr.app";
const DAYS = 30;
/** Report name fragment -> what it holds. Names come from Apple's catalog. */
const REPORTS = {
  "Installation and Deletion": "installs",
  Sessions: "sessions",
};

/** Parses one tab-separated report segment into row objects. */
export function parseTsv(text) {
  const [head, ...rows] = text.split("\n").filter(Boolean);
  const cols = head.split("\t");
  return rows.map((row) =>
    Object.fromEntries(row.split("\t").map((v, i) => [cols[i], v]))
  );
}

/**
 * Sums a numeric column per day and event. Apple adds a row per device
 * class and territory, and withholds small counts, so a total is a floor.
 */
export function sumByDay(rows, column) {
  const out = {};
  for (const row of rows) {
    const day = row.Date;
    if (!day) continue;
    const event = row.Event || "total";
    out[day] ??= {};
    out[day][event] = (out[day][event] || 0) + (Number(row[column]) || 0);
  }
  return out;
}

async function segmentRows(url) {
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`segment -> ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const gz = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return parseTsv((gz ? gunzipSync(bytes) : bytes).toString("utf8"));
}

async function main() {
  const start = process.argv.includes("--start");
  const keyId = process.env.ASC_KEY_ID;
  const issuer = process.env.ASC_ISSUER_ID;
  if (!keyId || !issuer || !process.env.ASC_KEY_P8)
    throw new Error("ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 are required");
  const asc = ascClient(() =>
    signAppStoreJwt(process.env.ASC_KEY_P8, { keyId, issuer })
  );
  const app = (
    await asc("GET", `/v1/apps?filter[bundleId]=${BUNDLE_ID}&limit=1`)
  ).data?.[0];
  if (!app) throw new Error(`no app with bundle id ${BUNDLE_ID}`);

  const requests = (
    await asc("GET", `/v1/apps/${app.id}/analyticsReportRequests`)
  ).data;
  let ongoing = requests.find(
    (r) => r.attributes.accessType === "ONGOING" && !r.attributes.stoppedDueToInactivity
  );
  if (!ongoing && start) {
    ongoing = (
      await asc("POST", "/v1/analyticsReportRequests", {
        data: {
          type: "analyticsReportRequests",
          attributes: { accessType: "ONGOING" },
          relationships: { app: { data: { type: "apps", id: app.id } } },
        },
      })
    ).data;
    console.log("opened the ONGOING report request; first data in 1 to 2 days");
  }
  if (!ongoing) {
    console.log("no ONGOING report request. Run with --start to open one.");
    return;
  }

  const reports = (
    await asc("GET", `/v1/analyticsReportRequests/${ongoing.id}/reports?limit=200`)
  ).data;
  console.log(`${reports.length} reports in the catalog`);
  for (const [fragment, label] of Object.entries(REPORTS)) {
    const report = reports.find((r) => r.attributes.name.includes(fragment));
    if (!report) {
      console.log(`${label}: no report named *${fragment}* yet`);
      continue;
    }
    const instances = (
      await asc(
        "GET",
        `/v1/analyticsReports/${report.id}/instances?filter[granularity]=DAILY&limit=${DAYS}`
      )
    ).data;
    if (!instances.length) {
      console.log(`${label}: no daily instance yet (Apple needs 1 to 2 days)`);
      continue;
    }
    const rows = [];
    for (const inst of instances) {
      const segments = (
        await asc("GET", `/v1/analyticsReportInstances/${inst.id}/segments`)
      ).data;
      for (const seg of segments) rows.push(...(await segmentRows(seg.attributes.url)));
    }
    const column = label === "sessions" ? "Unique Devices" : "Counts";
    const perDay = sumByDay(rows, column);
    console.log(`${label} (${column}, per day, a floor):`);
    for (const day of Object.keys(perDay).sort())
      console.log(`  ${day} ${JSON.stringify(perDay[day])}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
