# Jev Ultrafast (Nimi adaptation)

Read README.md before editing. Keep the loop small: page -> indexed elements -> operation, then its target -> execution.

- The input is one natural-language goal. Do not add site-specific plans or hardcoded field values.
- A decision asks one text.decide question for the operation, then one for that operation's target only for CLICK, TYPE_TEXT or SELECT with more than one candidate, on the same observation and the remaining budget. Never invent probabilities.
- The Host runs every model call (text.decide, text.generate) through the worker protocol. Python never holds credentials, runs a model, sees Runtime endpoints, or branches on which backend answered.
- Targets must map to observed elements and supported operations. Never let the model emit selectors or executable code.
- TYPE_TEXT invokes text.generate. Cache a stale retry's value only while its entire helper input is identical.
- Never retry a browser mutation. Log execution before observing its result. Check that the run is still active before the second call and before any mutation; a stop discards late results.
- Automate only the worker's dedicated Chrome and profile, never the user's browser. Terminate only what the worker started.
- Screenshots are optional; the model does not consume them. Keep demonstration footage at its original speed.
- Tests must not call models or paid APIs.
- Verify actual final outcomes independently. A DONE choice is not proof of success.
- Keep README claims, raw evidence, and model-call counts consistent. Upstream measurements are upstream history, not Nimi metrics.
- Do not commit or push unless the user requests it.

Checks: uv run ruff check ., uv run pytest, node --test tests/, node --check jev_ultrafast/static/app.js, node --check jev_ultrafast/snapshot.js, uv build.
Nimi desktop App: pnpm test (all of the above but uv build), pnpm typecheck, pnpm build:electron, pnpm check; packaging: pnpm build:electron:production, then pnpm test:packaged-worker (a packaging/connection check, not a model result).

<!-- nimicoding:managed:agents:start -->
# Nimi Coding Managed Block

- Canonical product authority lives under `.nimi/spec/**` (`*.authority.yaml` or `*.authority.md` only). Keep derived and local verification output under `.nimi/local/**`; it is never product authority.
- Invoke the pinned project-local CLI as `pnpm exec nimicoding` from the repository root (never a global `nimicoding` binary in `PATH`). Routine implementation against settled contracts needs no authority call; query on demand when editing `.nimi/spec/**` or resolving an authority, ownership, static-dependency, or explicit-link question.
- Before editing authority, running authority or code queries, or adding `@nimi-authority` markers, read `.nimi/methodology/authority-authoring.yaml` on demand for full commands, budgets, boundaries, and examples.
- After editing `.nimi/spec/**`, run `pnpm exec nimicoding authority fmt` on each changed file, then `pnpm exec nimicoding authority check .nimi/spec` on the complete canonical root. Refused, missing, or incomplete results supply no usable context; pause only decisions that depend on them.
<!-- nimicoding:managed:agents:end -->

<!-- nimi-app:managed:start -->
## Nimi App development

- For Nimi feasibility, integration, upgrades, Home introductions, verification or release, use the [App lifecycle guide](.agents/skills/nimi-app-lifecycle/SKILL.md) and the relevant scenario. Follow this App's own guides for business tasks.
- Keep the user's scope and decisions. Audits and plans deliver evidence and recommendations. Implement only when authorized. Recheck earlier assumptions if inputs change.
- `nimi.app.yaml` v2 declares intent. `package.json` supplies the version. Preserve the App's Host, product logic, accounts, registry ranges and licenses. Use the public SDK and App Shell for Nimi access.
- **Keep integration non-intrusive and ownership clear**: Nimi Center (`<nimi-shell>`) owns sign-in, PC connection status, transient reconnect notices and model selection. Mount `<nimi-shell>` as an empty sibling (never wrap the App root) and gate Nimi actions on demand with `requireNimiRuntime()`. Do not add persistent Nimi status bars, connection badges or optional-slot nags to App headers, sidebars or onboarding. Unauthenticated usage, draft lifecycle and local/managed storage strategy belong strictly to the App, not Nimi.
- Keep the English Home introduction in `NIMI_APP.md` and translations in `NIMI_APP.<lang>.md` for other languages. Keep App-specific instructions outside this managed block and the lifecycle skill directory.
- Verify the actual user outcome. Report command checks separately and mark relevant unrun paths `NOT-VERIFIED` with their impact.
<!-- nimi-app:managed:end -->
