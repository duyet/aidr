import { MAX_RAW_BYTES, receiveEmail } from "./intake.js";

interface Env {
  DB: D1Database;
}

export default {
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    if (message.rawSize > MAX_RAW_BYTES) {
      message.setReject("Message too large");
      return;
    }
    const raw = await new Response(message.raw).arrayBuffer();
    const outcome = await receiveEmail(env.DB, {
      from: message.from,
      to: message.to,
      raw,
    });
    console.log(
      `inbound-email ${outcome.status}${outcome.status === "ignored" ? ` ${outcome.reason}` : ""}`
    );
  },
} satisfies ExportedHandler<Env>;
