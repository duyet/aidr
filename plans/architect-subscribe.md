# Architect: subscribe() input

Status (2026-12-14, ecb98a80): DONE. Commit 61d243b4; `parseSubscribeBody` at `subscribe/handlers.ts:134`, `subscribe(env, input, {ip, schedule})` at `:157`.

## Current shape

`subscribe(env, email, lang, timezone, source, ip, digestSize, mailFormat, mailFont, frequency, weeklyDay, schedule)`
in `apps/web/worker/subscribe/handlers.ts`: 12 positional arguments, 10 of them `unknown`.
The route (`src/routes/api/subscribe.ts` POST) passes `body?.x` for each; `subscribe` validates and
normalizes inside, after which it does I/O. Invalid email returns 400 before any DB access.
Other callers: three integration tests in `worker/__tests__/subscribe-*.integration.test.ts`.

## Target

Parse once at the HTTP edge; `subscribe` only takes typed values.

```ts
export interface SubscribeInput {
  email: string;
  lang: "en" | "vi";
  timezone: string;
  source: SubscribeSource;
  digestSize: DigestSize;
  mailFormat: MailFormat;
  mailFont: MailFont;
  frequency: MailFrequency;
  weeklyDay: WeeklyDay;
}
export function parseSubscribeBody(
  body: unknown
): SubscribeInput | SubscribeError;
export async function subscribe(
  env: Env,
  input: SubscribeInput,
  ctx: { ip: string | null | undefined; schedule: Schedule }
): Promise<{ ok: true; pending: true } | SubscribeError>;
```

`parseSubscribeBody` holds the validation that was at the top of `subscribe` (email 400, defaults for
unknown lang, timezone, source, size, format, font, frequency, day). Same defaults, same error text/status.
`ip` and `schedule` are request context, not body fields, so they stay out of the input.
Two shapes considered: one object with ip and schedule inside (mixes untrusted body with trusted context);
input plus context (chosen). Token model, URLs and the SQL are untouched.

## Steps

1. Characterization tests on the positional API (garbage values give defaults; bad email 400 with no DB writes). Done.
2. Add `SubscribeInput`, `parseSubscribeBody`, change `subscribe`, update the route and the three tests, add
   parser unit tests.
