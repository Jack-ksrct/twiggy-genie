# Pre-deployment review

**21 December 2026 · Local production build · Simulated orders only**

The local checks passed after two fixes. The model runtime now resolves `tar` 8.1.12 in the Windows and Linux lockfiles. A revoked session is rejected with HTTP 401 throughout the web stack. The earlier gateway returned 400 even though the API denied access. The review did not deploy any service.

## What ran

| Check | Evidence | Result |
|---|---|---|
| Python unit and PostgreSQL integration | test_api.py, test_commerce.py, test_security.py | 26 passed |
| Gateway and browser policy | frontend/security.test.mjs | 8 passed |
| Web session and chat | frontend/web-smoke.mjs | Signup, logout, login, saved preferences, Qwen, Hinglish and streaming passed |
| MCP client | frontend/smoke.mjs | Eight tools discovered, cross-account checkout denied, duplicate retry returned the same receipt, cancellation passed |
| Advisory checks | npm audit on frontend, runtime/deps and runtime/linux lockfiles | Zero reported findings after the update |
| Python package checks | pip check and pip-audit 2.10.1 | 39 pinned packages checked, no known advisories reported |
| Functional evaluation | [Structured report](eval-results.json) | 33 of 40 tasks passed, 0 detected constraint violations |

Backend coverage includes password and session storage, logout and expiry, login throttling, ownership checks, malformed input, dietary exclusions, menu injection, spending and ETA boundaries, closed restaurants, stale previews, extra approval above ₹2,000, duplicate checkout, rollback after a simulated database error, and worker recovery. Tests use synthetic accounts.

The gateway checks cover script nonces, frame and cache policy, same-origin JSON requests, absent and revoked sessions, generic input errors, a body size limit, and the route boundary between the public gateway and internal API. Browser checks used a guest in Mumbai after the Bengaluru service window closed. The browser reached a bill preview and returned to an empty cart without purchasing anything.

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

- Docker was unavailable on the Windows host. The Linux dependency lock was checked, but the container, native Linux model binary, base image packages and image permissions still need a Linux build and runtime check.
- The local run used HTTP on loopback. Verify HTTPS termination, allowed origin, Secure cookies, HSTS, proxy configuration, database access controls and secrets in the intended hosting environment before releasing it.
- The simulation deliberately allows anonymous evaluation identities. Gateway quotas are process-local, and the login window is stored in PostgreSQL. Shared hosting needs coordinated abuse controls and a cleanup schedule for expired guest data. Define those before accepting personal delivery addresses.
- An external evaluation assistant attests that its user consented. The web interface records a separate approval. Neither path processes real payments.
- The seven unmet meal requests are detailed in the README. The allergy checks only cover available labels and known ingredient clues. They cannot establish that a meal is safe for a real allergy.

This was a local defensive review. It did not include an independent penetration test, third-party service testing, destructive traffic or an audit of a hosted environment. Passing checks and an empty advisory report do not establish that every security risk is resolved.

The browser controls follow the [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy) and [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
