/**
 * The APNs transport probe: one test push to one registered phone. It works
 * with PUSH_ENABLED off, because the switch is turned on only after it passes.
 */
import {
  apnsConfig,
  type PushTransport,
  sendToDevice,
} from "../../push/apns.js";
import {
  type ApnsEnvironment,
  installHash,
  parseInstallId,
} from "../../push/devices.js";
import type { Env } from "../../types.js";
import { writeAudit } from "./common.js";

export async function probePush(
  env: Env,
  body: unknown,
  actor: string | null,
  transport?: PushTransport
) {
  const installId = parseInstallId(body);
  if (!installId) return { error: "invalid_install_id" };
  const config = apnsConfig(env);
  if ("missing" in config) {
    return { error: `missing ${config.missing.join(", ")}`, status: 503 };
  }
  const device = await env.DB.prepare(
    "SELECT token, env FROM push_devices WHERE install_hash = ?"
  )
    .bind(await installHash(installId))
    .first<{ token: string; env: ApnsEnvironment }>();
  if (!device) return { error: "device_not_found", status: 404 };

  const result = await sendToDevice(
    config,
    device,
    {
      payload: { aps: { alert: { title: "AI;DR test" }, sound: "default" } },
      type: "alert",
      priority: "10",
      ttlSec: 10 * 60,
      collapseId: "probe",
    },
    transport
  );
  await writeAudit(env, "push.probe", result.outcome, actor);
  return {
    outcome: result.outcome,
    apns_status: result.status,
    apns_id: result.apnsId,
    reason: result.reason,
    env: device.env,
  };
}
