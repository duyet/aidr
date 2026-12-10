# APNs transport from a Cloudflare Worker

Status: **not probed**. `PUSH_ENABLED` stays unset until the Result section
records a 200.

## Question

APNs accepts only HTTP/2. Cloudflare does not document which HTTP version a
deployed Worker's `fetch` uses to an external origin, and public reports
conflict: some Workers APNs clients report production sends working, one
project reports HTTP/1.1 and lists APNs as unsupported on Workers. Local
`wrangler dev` has no HTTP/2, so a local test proves nothing.

## Probe

The probe needs the Worker deployed and one registered phone. It does not need
the queue or `PUSH_ENABLED`.

1. Create an APNs auth key (Certificates, Identifiers & Profiles, Keys, "Apple
   Push Notifications service"). Set the Worker secrets `APNS_KEY_P8`,
   `APNS_KEY_ID` and `APNS_TEAM_ID` with `pnpm sync-env`.
2. Deploy, then install a TestFlight build with push registration
   (plans/ios-improve-2026-12/005) and turn notifications on.
3. Call the probe with that phone's install id:

   ```bash
   curl -sS -X POST https://aidr.today/api/admin/push/probe \
     -H "Authorization: Bearer $NEWS_ADMIN_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"install_id":"<uuid>"}'
   ```

4. Record the answer below. `"outcome":"sent"` with `apns_status` 200 and a
   banner on the phone means `fetch` works. `"outcome":"retry"` with a null
   `apns_status` and a protocol or connection error in `reason` means it does
   not. A 403 is a key, team id or topic problem, not a transport one: APNs
   answered.

## Result

(not run)

## Fallbacks if `fetch` cannot reach APNs

- A small HTTP/2 relay the Worker calls through the same `PushTransport`
  signature (`apps/web/worker/push/apns.ts`), for example a Cloudflare
  Container.
- Firebase Cloud Messaging HTTP v1. It needs the Firebase SDK in the app, a
  larger iOS change and a third party in the privacy label.
