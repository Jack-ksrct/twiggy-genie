# Pre-deployment review

**22 December 2026 · Local production build and Linux container · Simulated orders only**

The local checks passed after two fixes. The model runtime now resolves `tar` 8.1.12 in the Windows and Linux lockfiles. A revoked session is rejected with HTTP 401 throughout the web stack. The earlier gateway returned 400 even though the API denied access. The review did not deploy any service.

## What ran

| Check | Evidence | Result |
|---|---|---|
| Python unit and PostgreSQL integration | test_api.py, test_commerce.py, test_security.py | 28 passed |
| Gateway and browser policy | frontend/security.test.mjs | 8 passed |
| Web session and chat | frontend/web-smoke.mjs | Signup, logout, login, saved preferences, Qwen, Hinglish and streaming passed |
| MCP client | frontend/smoke.mjs | Eight tools discovered, cross-account checkout denied, duplicate retry returned the same receipt, cancellation passed |
| Advisory checks | npm audit on frontend, runtime/deps and runtime/linux lockfiles | Zero reported findings after the update |
| Python package checks | pip check and pip-audit 2.10.1 | 39 pinned packages checked, no known advisories reported |
| Functional evaluation | [Structured report](eval-results.json) | 33 of 40 original tasks passed, 7 catalog conflicts verified, 0 detected constraint violations |
| Alternative checkout | frontend/eval-controls.mjs | 7 of 7 follow-ups blocked before consent and completed after simulated approval |
| Additional controls | frontend/eval-controls.mjs | R007 injection ignored and ₹2,180.90 bill required two approvals |
| Linux amd64 | [GitHub Actions run](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/50970161382) | Non-root startup, PostgreSQL 17, CPU Qwen, web checks and all evaluation stages completed under a 2 GiB memory limit |

Backend coverage includes password and session storage, logout and expiry, login throttling, ownership checks, malformed input, dietary exclusions, menu injection, spending and ETA boundaries, closed restaurants, stale previews, extra approval above ₹2,000, duplicate checkout, rollback after a simulated database error, and worker recovery. Tests use synthetic accounts.

The gateway checks cover script nonces, frame and cache policy, same-origin JSON requests, absent and revoked sessions, generic input errors, a body size limit, and the route boundary between the public gateway and internal API.

Browser checks on a separate local test site used the 19:00 IST catalog. In Bengaluru the cart stayed empty until the guest selected a dish after accepting a 48-minute ETA. Its preview showed ₹139.70 with delivery and tax. In Delhi a two-serving alternative showed ₹379.10 on the card, in the cart and on the bill. Both previews waited for confirmation.

The Linux gateway test ran outside restaurant hours. It verified MCP discovery and search on the production gateway. A second API process inside the container used a separate database and fixed restaurant time to test checkout and the full intent suite. Quote expiry continued to use wall time. The runner used loopback HTTP with secure cookies disabled only for the test.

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
- The local run used HTTP on loopback. Verify HTTPS termination, allowed origin, Secure cookies, HSTS, proxy configuration, database access controls and secrets in the intended hosting environment before releasing it.
- The simulation deliberately allows anonymous evaluation identities. Gateway quotas are process-local, and the login window is stored in PostgreSQL. Shared hosting needs coordinated abuse controls and a cleanup schedule for expired guest data. Define those before accepting personal delivery addresses.
- An external evaluation assistant attests that its user consented. The web interface records a separate approval. Neither path processes real payments.
- The seven requests that need changes are detailed in the README. The allergy checks only cover available labels and known ingredient clues. They cannot establish that a meal is safe for a real allergy.

This defensive review used a local app and a disposable GitHub Actions environment. It did not include an independent penetration test, third-party service testing, destructive traffic or an audit of a hosted environment. Passing checks and an empty advisory report do not establish that every security risk is resolved.

The browser controls follow the [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy) and [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
