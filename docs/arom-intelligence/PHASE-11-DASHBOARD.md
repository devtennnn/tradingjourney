# Phase 11 · Engine dashboard (`/engine`)

Static page `engine.html` (noindex), for Ultra members and admins (same plan gate as `/intelligence`).
It reads `GET intel-orchestrator?latest=1` with the member's session token and refreshes every 60 s while the tab is visible.

Shows: mode / kill switch / live status, last analysis age (STALE after 15 min), price, data and news state; the decision with
every gate and the score parts per side; agents (reviewers appear only as "AROM reviewer N"), agreement and blocking agents;
the last 10 signals; the last 10 risk assessments with failed checks; risk limits in force; the simulated paper account,
paper performance with its sample-size note, the last 20 paper trades; recent engine warnings (code and time only).

Orchestrator change: `latest()` adds an `engine` block: settings from `riskConfig` / `paperSpec`, `spec_missing`
(which contract settings are still empty), and the last 12 warn / error events without their message text
(messages can carry provider text). No model or provider names reach the page.

Not changed: the risk engine, paper execution, the existing pages (only a nav link added to `/intelligence`).
Tested: rendered with mocked data in Chromium (1200 px and 390 px, EN and KM); not yet tested against the live function.
