// Submits the App Store version of AI;DR for review with the newest VALID build
// of its version string. Opt-in: asc-listing.mjs --submit calls this, and
// ios-review-gate.yml calls it after a TestFlight build has been quiet for
// 30 minutes. It never answers a declaration, agreement, export compliance, age
// rating or trader question, never changes the price and never cancels a
// submission: anything it cannot do on its own is a BLOCKED line and a non-zero
// exit, with App Store Connect's own words.

/** Versions App Store Connect still lets us edit (the same set asc-listing.mjs writes to). */
const EDITABLE = new Set([
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
  "INVALID_BINARY",
]);
/** A submission Apple has, or is working on: never touched, never cancelled. */
export const IN_FLIGHT = ["WAITING_FOR_REVIEW", "IN_REVIEW"];
const OPEN_SUBMISSION_STATES = [
  "READY_FOR_REVIEW",
  ...IN_FLIGHT,
  "UNRESOLVED_ISSUES",
];

export class Blocked extends Error {
  constructor(message) {
    super(message);
    this.name = "Blocked";
  }
}

const versionState = (v) =>
  v.attributes.appVersionState || v.attributes.appStoreState;

/**
 * Turns an App Store Connect error into a Blocked one when it is a question
 * only the owner answers; any other error comes back as it was.
 */
export function classifyError(error) {
  const status = error?.status;
  const detail = error?.detail || error?.message || String(error);
  if ((status === 403 || status === 409) && /agreement/i.test(detail))
    return new Blocked(`agreement or terms not accepted: ${detail}`);
  if (/trader|digital services act|\bDSA\b/i.test(detail))
    return new Blocked(`EU DSA trader status is missing: ${detail}`);
  if (
    /app privacy|privacy (policy|practices|nutrition)|data (collection|usage)/i.test(
      detail
    )
  )
    return new Blocked(`App Privacy is not published: ${detail}`);
  if (status === 409) return new Blocked(`STATE_ERROR: ${detail}`);
  return error;
}

/**
 * asc is the client of asc-client.mjs. Resolves when the version is submitted
 * or already with Apple on this build; throws Blocked for anything else the
 * owner has to settle first.
 */
export async function submitForReview(
  rawAsc,
  { appId, versionString, log = console.log }
) {
  const asc = async (...args) => {
    try {
      return await rawAsc(...args);
    } catch (error) {
      throw classifyError(error);
    }
  };

  const versions =
    (
      await asc(
        "GET",
        `/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=50`
      )
    ).data || [];
  const builds =
    (
      await asc(
        "GET",
        `/v1/builds?filter[app]=${appId}&filter[preReleaseVersion.version]=${versionString}&filter[processingState]=VALID&sort=-uploadedDate&limit=1`
      )
    ).data || [];
  const build = builds[0];
  if (!build)
    throw new Blocked(
      `no VALID build of ${versionString} yet: wait for TestFlight processing`
    );
  const number = build.attributes.version;
  log(
    `build picked: ${number} (newest VALID build of ${versionString}, id ${build.id})`
  );

  const attachedTo = async (v) =>
    (await asc("GET", `/v1/appStoreVersions/${v.id}/build`)).data;

  // With Apple already: the same build is done, anything else is not ours to cancel.
  const inFlight = versions.filter((v) => IN_FLIGHT.includes(versionState(v)));
  for (const v of inFlight) {
    const attached = await attachedTo(v);
    if (
      v.attributes.versionString === versionString &&
      attached?.id === build.id
    ) {
      log(
        `already ${versionState(v)}: version ${versionString} build ${number}; nothing to do`
      );
      return { submitted: false };
    }
  }
  if (inFlight.length) {
    const what = [];
    for (const v of inFlight) {
      const attached = await attachedTo(v);
      what.push(
        `${v.attributes.versionString} (${versionState(v)}, build ${attached?.attributes?.version ?? "none"})`
      );
    }
    throw new Blocked(
      `in flight: ${what.join(", ")}; not cancelling it, wait for the decision`
    );
  }

  const version = versions.find(
    (v) =>
      v.attributes.versionString === versionString &&
      EDITABLE.has(versionState(v))
  );
  if (!version)
    throw new Blocked(
      `no editable version ${versionString} (found: ${versions.map((v) => `${v.attributes.versionString} ${versionState(v)}`).join(", ") || "none"}); run mode apply first`
    );

  // Preflight: what the build itself says. Export compliance is the owner's
  // answer (Info.plist ITSAppUsesNonExemptEncryption), never set here.
  if (build.attributes.expired)
    throw new Blocked(`build ${number} has expired; upload a new one`);
  if (
    build.attributes.usesNonExemptEncryption === null ||
    build.attributes.usesNonExemptEncryption === undefined
  )
    throw new Blocked(
      `export compliance: build ${number} has usesNonExemptEncryption unset; answer it in App Store Connect`
    );

  const current = (
    await asc("GET", `/v1/appStoreVersions/${version.id}/relationships/build`)
  ).data;
  if (current?.id === build.id) log(`build ${number}: already attached`);
  else {
    await asc(
      "PATCH",
      `/v1/appStoreVersions/${version.id}/relationships/build`,
      {
        data: { type: "builds", id: build.id },
      }
    );
    log(`build ${number}: attached to ${versionString}`);
  }

  // The API has no endpoint for App Privacy or the DSA trader answer, so a
  // missing one comes back as an error from the calls below, before anything
  // is sent to Apple, and is reported as BLOCKED by classifyError.
  const open =
    (
      await asc(
        "GET",
        `/v1/reviewSubmissions?filter[app]=${appId}&filter[platform]=IOS&filter[state]=${OPEN_SUBMISSION_STATES.join(",")}&limit=10`
      )
    ).data || [];
  const busy = open.filter((s) => s.attributes.state !== "READY_FOR_REVIEW");
  if (busy.length)
    throw new Blocked(
      `in flight: review submission ${busy.map((s) => `${s.id} (${s.attributes.state})`).join(", ")}; not cancelling it`
    );
  const id = open.length
    ? open[0].id
    : (
        await asc("POST", "/v1/reviewSubmissions", {
          data: {
            type: "reviewSubmissions",
            attributes: { platform: "IOS" },
            relationships: { app: { data: { type: "apps", id: appId } } },
          },
        })
      ).data.id;
  const items =
    (
      await asc(
        "GET",
        `/v1/reviewSubmissions/${id}/items?include=appStoreVersion&limit=20`
      )
    ).data || [];
  if (
    !items.some(
      (i) => i.relationships?.appStoreVersion?.data?.id === version.id
    )
  )
    await asc("POST", "/v1/reviewSubmissionItems", {
      data: {
        type: "reviewSubmissionItems",
        relationships: {
          reviewSubmission: { data: { type: "reviewSubmissions", id } },
          appStoreVersion: {
            data: { type: "appStoreVersions", id: version.id },
          },
        },
      },
    });
  await asc("PATCH", `/v1/reviewSubmissions/${id}`, {
    data: { type: "reviewSubmissions", id, attributes: { submitted: true } },
  });
  log(
    `submitted for review: version ${versionString} build ${number} (review submission ${id})`
  );
  return { submitted: true };
}
