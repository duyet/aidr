# App Review demo sign-in

The reviewer signs in with the demo account from a device Clerk has never seen. 0.1.26 was rejected because that sign-in asked for an emailed code.

## Sub-features

- `demo-account` exists, has a password, and is not banned or locked.
- `demo-client-trust` skips the new-device check for this user.
- `demo-signin` completes with the password alone.

## How to get to it (user POV)

- In the app, open Settings, choose Sign in, and enter the demo name and password.

## Driving it with verify-aidr-ios

Preconditions:

- The App Store Connect keys and `CLERK_SECRET_KEY` for the live instance.
- The task is about sign-in or an App Store submission. Run it once, not in a loop.

- **Probe.** Run `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios demo-signin`. `ok` needs `signInStatus: complete`. It reads the credentials from the version's review detail and prints neither.
- **Not complete.** `needs_second_factor` or `needs_client_trust` with `bypassClientTrust: false` is the rejected state. Setting the flag changes the live user, so ask the owner first.

## Gotchas

- A pass creates a session for the demo user on the live Clerk instance.
- Failed attempts can lock the account Apple uses. The command skips the attempt when the user is already locked or banned.
- It signs in through `https://aidr.today/__clerk`, not through the app, so it does not prove the app's sign-in screen works.
