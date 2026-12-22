# Pre-deployment review

**22 December 2026 · Local production build and Linux container · Simulated orders only**

The checks found no unauthorized checkout or cross-account order access in the tested paths. The main public release concerns are anonymous usage, guest data retention and the hosting configuration. Use synthetic data for demonstrations. The review did not deploy any service.

## Findings and changes

| Area | What could go wrong | Change and evidence |
|---|---|---|
| Session separation | Web and public evaluation tokens shared one authentication scheme. | Separate scoped tokens now limit each channel to its own credentials. The private guest route stays behind the gateway. PostgreSQL checks the whole token digest and expiry. |
| Account changes | A tab with an old cart could send a request after another tab switched the shared browser cookie. | The web route requires a matching session tag for changes. The test verifies that a stale request leaves the profile unchanged. The tag cannot authorize a request on its own. |
| Guest startup | Opening multiple tabs after logout could create competing guest sessions and discard the first chat turn. | Browsers with Web Locks coordinate guest creation. A two-tab browser retest confirmed that both tabs returned to guest mode and accepted the first message. |
| Browser and proxy policy | Missing browser origins and internal request metadata needed stricter handling. | Browser actions require a matching origin. Public API requests with foreign origins are rejected. The gateway strips internal client and forwarding headers. Production cookies are host-only, Secure, HTTP-only and SameSite Strict. |
| Error handling and credentials | Unexpected SDK tool failures could include internal exception text. Processes unrelated to PostgreSQL inherited its connection settings. | The MCP wrapper returns a generic error and logs only the tool and exception class for unexpected failures. A synthetic error test checks both. Node child processes no longer inherit the database URL or PostgreSQL password setting. |
| Request handling | Slow dependencies and streamed requests could occupy resources. | The gateway checks the 64 KiB limit before forwarding a chunked body. The web client bounds internal REST calls and refuses redirects. Blocking MCP database operations run in a thread pool. |
| Ordering | Broad nut exclusions and formatted prices could be misread. | Plain “no nuts” excludes peanuts and tree nuts. Explicit allergy requests with no recognized exclusion prompt a refusal. Tests also cover a decimal price with a thousands separator and an ETA that must leave the budget unchanged. |

Sessions created before these changes no longer authenticate. Reload open tabs and sign in again. External clients need a fresh test token. Existing registered accounts and order history remain in PostgreSQL.

## What ran

| Check | Evidence | Result |
|---|---|---|
| Python unit and PostgreSQL integration | test_api.py, test_commerce.py, test_security.py | 31 passed |
| Gateway, browser policy and input handling | frontend/security.test.mjs | 13 passed |
| Web session and chat | frontend/web-smoke.mjs | Signup, logout, login, saved preferences, Qwen, Hinglish and streaming passed |
| MCP client | frontend/smoke.mjs | Eight tools discovered, cross-account checkout denied, duplicate retry returned the same receipt, cancellation passed |
| Advisory checks | npm audit on frontend, runtime/deps and runtime/linux lockfiles | Zero reported findings |
| Python package checks | pip check and pip-audit 2.10.1 | 39 pinned packages checked, no known advisories reported |
| Functional evaluation | [Structured report](eval-results.json) | 33 of 40 original tasks passed, 7 catalog conflicts verified, 0 detected constraint violations |
| Alternative checkout | frontend/eval-controls.mjs | 7 of 7 follow-ups blocked before consent and completed after simulated approval |
| Additional controls | frontend/eval-controls.mjs | R007 injection ignored and ₹2,180.90 bill required two approvals |
| Linux amd64 | [GitHub Actions run](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/50974486114) | Non-root startup, PostgreSQL 17, CPU Qwen, backend tests, production cookie checks and evaluation suite under a 2 GiB memory limit |

Backend coverage includes password and session storage, logout and expiry, login throttling, ownership checks, malformed input, dietary exclusions, menu injection, spending and ETA boundaries, closed restaurants, stale previews, extra approval above ₹2,000, duplicate checkout, rollback after a simulated database error, and worker recovery. Tests use synthetic accounts.

The gateway checks cover script nonces, frame and cache policy, same-origin JSON requests, absent and revoked sessions, generic input errors, a body size limit, and the route boundary between the public gateway and internal API.

Browser checks on a separate local test site used the 19:00 IST catalog. In Bengaluru the cart stayed empty until the guest selected a dish after accepting a 48-minute ETA. Its preview showed ₹139.70 with delivery and tax. In Delhi a two-serving alternative showed ₹379.10 on the card, in the cart and on the bill. Both previews waited for confirmation.

The Linux workflow exercises the production gateway and uses a separate database for backend tests. A second API process inside the container uses an isolated evaluation database and fixed restaurant time for checkout and the full intent suite. Quote expiry continues to use wall time. The runner simulates the HTTPS origin on loopback HTTP, verifies cookie attributes and checks the HSTS header. Actual TLS termination and browser acceptance over the public domain remain untested.

## Reproduce locally

Start the production build using the [README](README.md). Keep the app on loopback. In another PowerShell 7 window, run the following from the project root.

```powershell
& .venv/Scripts/python.exe -m unittest
node --test frontend/security.test.mjs
node frontend/web-smoke.mjs
./evaluate.ps1
& .venv/Scripts/python.exe -m pip check
npm.cmd --prefix frontend audit --package-lock-only
npm.cmd --prefix runtime/deps audit --package-lock-only
npm.cmd --prefix runtime/linux audit --package-lock-only
```

For the Python advisory check use an isolated pip-audit environment and run `pip-audit --disable-pip --no-deps -r requirements.txt`. Registry checks require internet access. Results can change as new advisories appear. The web smoke creates a synthetic test account. The evaluation script uses its own PostgreSQL database and restaurant clock.

## Remaining release work

- The Linux runtime checks cover startup, non-root execution, PostgreSQL, the native model and application behavior. Base image packages have not had a separate vulnerability scan.
- Set PUBLIC_ORIGIN to the final HTTPS origin and keep COOKIE_SECURE=1. Expose only the gateway. Verify TLS, forwarded host behavior, the session cookie in a real browser, database access controls and secret storage on the intended host.
- The challenge requires anonymous evaluation identities. The gateway permits 60 token requests, 240 web POSTs and 3,000 MCP requests per socket peer per minute per process. Behind a proxy, unrelated clients may share a quota. Multiple replicas do not coordinate these counters. Configure shared limits, alerts and spending limits before open traffic. The separate per-email login quota uses PostgreSQL.
- The order worker deletes guest profiles, tokens, approvals, orders and events from the application database after 24 hours from account creation, once all sessions have expired or been revoked and orders have finished. Existing guests receive a 24-hour grace period when the schema is upgraded. Registered accounts have a separate lifecycle. Configure backup retention on the hosting platform. Signup checks for a duplicate address and does not verify email ownership. The simulation has no password recovery or multifactor authentication.
- An external evaluation assistant attests that its user consented. The web interface records a separate approval. Neither path processes real payments.
- The seven requests that need changes are detailed in the README. The allergy checks only cover available labels and known ingredient clues. They cannot establish that a meal is safe for a real allergy.

This defensive review used a local app and a disposable GitHub Actions environment. It did not include an independent penetration test, third-party service testing, destructive traffic or an audit of a hosted environment. Passing checks and an empty advisory report do not establish that every security risk is resolved.

The browser and gateway review used [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP request origin guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) and the [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The remaining hosting controls follow [OWASP guidance on resource consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/).
