import { describe, expect, it } from "vitest";
import { probePush } from "../admin/handlers/push.js";
import { parseRegistration, upsertDevice } from "../push/devices.js";
import type { Env } from "../types.js";
import { apnsVars, deviceToken, installId, pushDb } from "./push-harness.js";

describe("probePush", () => {
  it("answers Apple's status without the token, with the switch off", async () => {
    const { DB } = pushDb();
    const env = { DB, ...(await apnsVars()).vars } as unknown as Env;
    await upsertDevice(
      DB,
      parseRegistration({
        install_id: installId(1),
        token: deviceToken(1),
        env: "sandbox",
        lang: "en",
        kinds: [],
      }) as Exclude<ReturnType<typeof parseRegistration>, { error: string }>,
      1
    );
    const result = await probePush(
      env,
      { install_id: installId(1) },
      "admin-token",
      async () =>
        new Response(null, { status: 200, headers: { "apns-id": "id-1" } })
    );
    expect(result).toEqual({
      outcome: "sent",
      apns_status: 200,
      apns_id: "id-1",
      reason: null,
      env: "sandbox",
    });
    expect(JSON.stringify(result)).not.toContain(deviceToken(1));
    expect(
      await probePush(env, { install_id: installId(2) }, null)
    ).toMatchObject({ status: 404 });
  });
});
