# Local room server

Start the ordinary development demo from the workspace root with `npm run dev`. All listeners bind to loopback. The unseeded flow needs a registered facilitator credential. If no database is configured, development can use the random local facilitator key. Rehearsals use simulated people and never issue media tickets. Room state and bearer capabilities live in memory. Restarting the server invalidates invitations and room access.

## Shared facilitation

The registry assigns each facilitator a distinct identity. `registerStaff` activates a username and password using a previously issued private key. `signIn` authenticates the current socket and `signOut` clears that identity. The local test registry uses `STAGE_STAFF_KEY` and `STAGE_STAFF_KEY_2` when there is no database. Test credentials and private invitation links should never go in source control or screenshots.

For a second facilitator, the creator shares a separate one-use invitation. The recipient signs in with their own identity. The ordinary participant link alone cannot grant these privileges. Each facilitator has the same authority to approve admission, start, pause, select a preset backdrop, lead exercises, and end the session. The neutral backdrop is the default. Optional workshop activities are enabled explicitly. All exercise state is transient.

One connected facilitator with confirmed media can supervise a media session. The loss of one facilitator leaves the other in control. Loss of the final supervisor suspends the room, closes that media generation and starts a five-minute recovery window. A returning facilitator reconnects through their original tab. After a media-only failure they can reconnect media through the room controls. Children receive new media grants only after a facilitator is confirmed again. Repeated failed media reconnection attempts do not reset the recovery deadline. Manual pause and ending the session remain separate controls.

## Optional single-origin HTTPS preview

The preview is for testing the compiled application on loopback. It does not publish the app, set up DNS, provision a certificate, or authorize use with patients. It is opt-in and is separate from the Vite development server.

1. Run `npm run build` from the workspace root.
2. Supply the following variables to the server process using a private development environment or a secret manager. Keep keys and certificates outside the application build and version control.
3. Run `npm start --workspace @stage/server` from the workspace root. Use a separate port if the development app is running.

| Variable | Requirement |
| --- | --- |
| `STAGE_PORT` | Loopback port. Defaults to 4311. Use an available port such as 4342 for a separate preview. |
| `PUBLIC_ORIGIN` | Exact canonical HTTPS origin, for example `https://127.0.0.1:4342`. No trailing slash, path, credentials or query. |
| `STAGE_TLS_CERT` | Absolute path to the PEM certificate chain for the origin. The browser must trust it. |
| `STAGE_TLS_KEY` | Absolute path to the private key for that certificate. |
| `DATABASE_URL` | Registered facilitator database with username, password, host and database name. Use `?sslmode=verify-full` as the only query parameter. The server must trust the database certificate authority. |
| `LIVEKIT_URL` | Approved `wss://` endpoint. The preview permits this exact origin and its HTTPS counterpart. Providers that redirect to additional regional hostnames require separate validation. |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Backend-only LiveKit signing credentials. |

Setting any of the three origin or TLS variables selects preview validation. Partial configuration fails at startup. The preview accepts only matching host and origin for WebSocket connections. It rejects unauthenticated seeded sessions. Only the compiled HTML and allowlisted build assets are served. The application does not permit a fallback to the local facilitator key when the registry is unavailable.

## Verification

From the workspace root after building the server and web app:

- `npm test --workspace @stage/server` runs the deterministic domain and configuration checks.
- `STAGE_TEST_RUNNING=yes npm test --workspace @stage/server` also checks the running development server rejects unrelated origins and requests for a harmless private fixture.
- `node --test server/test/https-preview.mjs` creates a disposable certificate with OpenSSL, starts a separate loopback process on a free port, verifies HTTPS and WSS, and checks host/origin enforcement, forbidden paths and disabled rehearsal. No database or media provider is contacted in this test.
- `node --test server/test/dual-session.mjs` starts a fresh control server with disposable keys. Two facilitators share a room with seven approved actors while an unapproved observer waits. The test covers staff registration and login, invitation separation, synchronization, exercise controls, workshop privacy, loss of supervision, recovery and closure. It runs without a media provider.
- `node server/test/supervision.mjs` requires the local development stack with the local LiveKit instance. It starts a separate server on port 4337. Three browser clients join a fresh room. Only the facilitator's media connection is severed. The test verifies that both guests lose media even if the facilitator's control socket remains connected and the browser does not send a media-loss message.

The server checks the facilitator's media presence every three seconds after initial media confirmation. Control transport disconnects and client-reported media failures also trigger suspension. Detection and teardown latency depend on the network and provider. If provider shutdown cannot be verified, new media grants for that room remain blocked. An unreachable provider or a crashed backend may prevent immediate revocation. Real deployment needs independent infrastructure and security review, failure testing, and an agreed supervision policy.
