> **Independent Nimi adaptation** of [browser-use/jev-ultrafast](https://github.com/browser-use/jev-ultrafast)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/jev-ultrafast/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Jev Ultrafast for Nimi

Jev Ultrafast indexes the controls on a page and proposes a browser action. The desktop app owns the Python worker and a dedicated Chrome profile. You can inspect the same task on the PC, in the browser or on Android.

Adapted from [browser-use/jev-ultrafast](https://github.com/browser-use/jev-ultrafast) (MIT), synchronized through commit `86e0096bf0`.

> [!NOTE]
> Upstream [browser-use/jev-ultrafast](https://github.com/browser-use/jev-ultrafast) notes that Jev Ultrafast is now built in as ultrafast mode in [Browser Use](https://github.com/browser-use/browser-use) (`pip install browser-use`, `Agent(task, mode='ultrafast')`) and as the hosted `bu-ultrafast` model in [Browser Use Cloud](https://browser-use.com/ultrafast), while keeping the original Browser Use × TypeSafe repository online. This fork adapts the indexed-element browser agent to Nimi's `text.decide` / `text.generate` runtime, dedicated local Chrome, and `jev.browser.v1` PC workspace.

Give the browser a goal and review each proposed operation and target. The text model supplies the input for `TYPE_TEXT`. Choose both models with the Nimi button at the window edge. [Try a task](NIMI_APP.md).

## The action space

Every observation produces a new element table:

```text
[1] button    Change ticket type · Round trip
[2] combobox  Where from?        · San Francisco
[3] combobox  Where to?          · empty
[4] textbox   Departure          · empty
...
```

The operations are `CLICK`, `TYPE_TEXT`, `SELECT`, `SCROLL_UP`, `SCROLL_DOWN`, `WAIT`, `DONE`, and
`BLOCKED`. Only supported operations and targets are offered.

```text
page → element table → text.decide: which operation?
                          │
                          ├─ WAIT · DONE · BLOCKED · SCROLL_* ─────────────→ browser   (1 call)
                          │
                          └─ CLICK · TYPE_TEXT · SELECT
                               ↓ same observation, rest of the same budget
                             text.decide: which element for that operation?          (2nd call)
                               ↓ skipped when only one element qualifies
                             CLICK [7] / SELECT [5:2] ──────────────────────→ browser
                             TYPE_TEXT [3] → text.generate {"text": …} ──────→ browser
```

A decision is **one or two `text.decide` calls** on one observation. The target question uses the same
candidate descriptions and instructions as upstream, and each target question contains only compatible
elements. A single qualifying element is taken without a model question and carries no probability. Before
the second call and before any browser input the worker checks that the run is still active. Each decision
records `calls`, `operation_latency_ms`, `target_latency_ms` and `latency_ms`; each executed step records
`decision_calls`.

There are no site-specific action scripts or prepared field strings in the policy. Model output never
becomes selectors, coordinates, shell commands or executable JavaScript. Probabilities are validated
(submitted ids exactly, finite, summing to 1, the selected one is the most probable) and never invented.

## How it runs in Nimi

- **Worker**: `python -m jev_ultrafast.worker` (or the `jev-worker` script) speaks newline-delimited JSON on
  stdin/stdout in strict UTF-8. stderr carries logs only.
- **AI through the Host**: the worker sends bounded `ai_request` messages; the Host runs `text.decide` or
  `text.generate` (structured output) with Nimi and answers with `ai_result`. Python holds no credentials,
  runs no model, never sees Runtime endpoints and cannot ask for any other Runtime method.
- **Dedicated Chrome**: the worker launches its own Chrome with its own `--user-data-dir` and
  `--remote-debugging-port=0`, reads `DevToolsActivePort`, and points Browser Harness at it with
  `BU_CDP_URL` and a unique `BU_NAME`. It never attaches to your Chrome, refuses personal profile
  directories, and needs no "Allow remote debugging" prompt. On Windows, Chrome and the harness daemon run
  in one kill-on-close job: `close`, or the worker exiting for any reason, ends exactly that tree.
- **Fixtures**: the travel and research presets load `static/fixture.html` from a loopback-only server the
  worker owns (random port, that one page, no API).
- **Inspector**: `static/index.html`, `style.css` and `app.js` retain the App’s browser-task interface. A mounted inspector captures its own DOM and business transport; retiring the view removes its listeners without replaying or stopping PC work.
- **Electron Host** (`src-electron/`): binds the Nimi Host profile first, then registers Kit's App bridge with
  one fixed App command, `jev.worker.command` (`{name, body}`: only the worker's command names, a JSON body of
  at most 64 KiB), and forwards the worker's state events to the window as `jev.worker.state`. `decide`
  requests run with the SDK client's `ai.scenario.execute` (the spec already is a `text-decide` spec);
  `generate_text` becomes a `text-generate` turn (a system message, the user messages, a strict json-schema
  response format, `maxTokens`). The worker receives `{type, answers, traceId}` or the completed text; a
  failure is answered with `{code: reasonCode ?? code ?? name, message}`, with Kit's kebab-case AI reason codes
  restored to the Runtime spelling (for example `AI_INPUT_LIMIT_EXCEEDED`). Stop and a protected-session change
  abort every in-flight AI request.
- **Worker process**: development runs the project `.venv` Python with `-m jev_ultrafast.worker` from the App
  root; the packaged App runs the PyInstaller build at `resources/jev-worker/jev-worker.exe`. The worker gets
  an explicit environment (no Nimi Host variables, credentials or proxies) and a per-run directory under the
  Host profile's temp directory for its automation profile, runtime files and `TEMP`; the Host removes it after
  the worker exits and removes directories an earlier Host left behind. Worker output is framed strictly:
  invalid UTF-8, a line over 4 MiB or a message outside the protocol stops the worker. After that or a crash,
  only Start launches a new worker, and nothing is replayed. Quitting sends `close` and ends the worker's
  process tree if it does not exit.
- **Renderer** (`renderer/`): Vite serves the inspector template. The native entry mounts it with Kit’s renderer bridge (`invoke`, `listenShell`); the Web entry mounts the same UI with a captured public Integration scope. The desktop App loads no web font; the stylesheet’s system UI fallback applies.

| Worker environment | Meaning |
| --- | --- |
| `JEV_CHROME_PATH` | Chrome executable. Default: the standard Google Chrome install location. The Nimi Host passes it through when it is set. |
| `JEV_BROWSER_PROFILE_DIR` | Automation profile directory, kept by the worker. The Nimi Host sets a per-run directory and removes it after the worker exits. Default: a temporary profile removed on close. |
| `JEV_RUNTIME_DIR` | Parent for the worker's temporary runtime files. The Nimi Host uses the same per-run directory. Default: the system temp directory. |
| `JEV_CHROME_HEADLESS=1` | Run the automation Chrome headless. The Nimi Host passes it through. |

## Worker protocol

One JSON object per line, at most 4 MiB. Unknown message types or fields, duplicate keys, `NaN`, invalid
UTF-8 and unpaired surrogate escapes are rejected; a rejected command with a valid id gets an
`invalid_command` error, anything else is logged to stderr and ignored.

```text
Host → worker
{"type":"command","id":N,"name":NAME,"body":{…}}
{"type":"ai_result","id":M,"ok":true,"result":{…}}
{"type":"ai_result","id":M,"ok":false,"error":{"code":"…","message":"…"}}

Worker → Host
{"type":"response","id":N,"ok":true,"state":{…}}
{"type":"response","id":N,"ok":false,"error":{"code":"…","message":"…"}}
{"type":"ai_request","id":M,"kind":"decide"|"generate_text","spec":{…},"timeoutMs":T}
{"type":"event","name":"state","state":{…}}
```

| Command | Body | Effect |
| --- | --- | --- |
| `start` | `{"url","goal"}` | Open an http(s) start URL (a navigation target only) with a 1–2,000 character goal. |
| `preset` | `{"scenario","goal"?}` | `travel` or `research` (local fixture) or `flights` (Google Flights, a date 30 days ahead, stops at visible results, never books). |
| `predict` | `{}` | Observe if needed, then decide (one or two `text.decide` calls). |
| `act` | `{"fingerprint"}` | Execute the current decision on the page it was made for. |
| `tick` | `{}` | `predict` then `act`; a stale page is observed again without acting. |
| `auto` | `{"pace"?}` | Repeat until DONE, BLOCKED, a stop, an error or 120 decisions (at most 60 executed actions); a state event after each step. |
| `stop` | `{}` | Answered at once, even while another command waits for a model. |
| `state` | `{}` | Answered at once. While busy, `state.busy` names the running command. |
| `close` | `{}` | Stop, close the tab, daemon, Chrome and fixture server, reply, exit. |

Commands run one at a time; another command meanwhile gets `busy`. **Stop** invalidates the running
decision or auto loop: a pending wait ends immediately, an `ai_result` that arrives later is discarded and
never executed, browser input that already started is not rolled back, and the next `predict`/`tick`/`auto`
observes the page again before deciding.

`decide` specs mirror the Nimi SDK `TextDecideScenarioSpec` with exactly one choice question:

```json
{"type":"text-decide","state":{"json":{"page":{…},"elements":[…],"recent_actions":[…]}},
 "questions":[{"id":"operation","kind":"choice","instructions":{"json":{"goal":"…","rules":"…"}},
   "candidates":[{"id":"CLICK","description":{"text":"…"}},{"id":"WAIT","description":{"text":"…"}}]}]}
```

The result is `{"type":"text-decide","answers":[{"questionId","kind":"choice","selectedCandidateId",
"probabilities":[{"candidateId","probability"}]}],"traceId"?}`. `generate_text` specs are
`{"type":"text-generate","systemPrompt","input":[{"role":"user","content"}],"responseFormat":{"kind":
"json_schema","schemaName","strict":true,"jsonSchema"},"maxTokens"}` for `{"text": string|null}`
(at most 2,000 characters); the result is `{"type":"text-generate","text":"<model output>","traceId"?}`,
and anything but one non-empty string types nothing. A decision shares a 60-second budget; the target
question gets what remains of it.

Command error codes: `invalid_command`, `busy`, `stopped`, `canceled`, `stale_page`, `ai_error`,
`ai_timeout`, `ai_request_rejected`, `decision_contract`, `browser_unavailable`, `browser_error`,
`rejected`, `internal_error`. Host error codes are handled generically and all fail closed:
`OPERATION_ABORTED` is a cancel (discarded, never executed), `OPERATION_TIMEOUT` a timeout,
`AI_INPUT_INVALID`/`SDK_LOCAL_APP_INPUT_INVALID` a rejected request, `AI_INPUT_LIMIT_EXCEEDED` a blocked
step whose reason is shown (the command itself succeeds), and every other code an `ai_error` naming it.

## Development

```bash
python -m venv .venv && .venv/Scripts/python -m pip install uv   # or use an installed uv
uv sync
uv run ruff check .
uv run pytest
node --test tests/renderer.test.mjs
node --check jev_ultrafast/static/app.js
node --check jev_ultrafast/snapshot.js
uv build
```

The offline tests use a scripted worker and decision responses. Use a dedicated browser for page interaction checks.

### Desktop, Web and Android

Use Node.js 24.24.0 or later in the 24.x series, pnpm 10.34.9, Google Chrome and Nimi Home with Developer Mode enabled. The desktop app owns the worker. To connect from Web or Android, leave the desktop workspace open, grant the required permissions in Home and run `pnpm dev:web` or `pnpm dev:mobile --realm local` in a second terminal.

```bash
pnpm install --frozen-lockfile
pnpm setup:worker                # pinned Python 3.12.13, locked worker/test/build environment
pnpm dev                         # Nimi Home supervises the Host; renderer: dev:renderer on http://127.0.0.1:1533
pnpm test                        # nimi-app test: ruff, pytest, Node tests, syntax checks
pnpm typecheck
pnpm build:electron              # dist-electron/main.js + preload.cjs
pnpm check                       # nimi-app check
pnpm build:electron:production   # renderer, Host, PyInstaller worker -> dist-electron-package/jev-ultrafast-shell-win32-x64
pnpm test:packaged-worker        # packaging/connection check of the packaged worker (scripted AI answers)
```

`build:worker` installs PyInstaller 6.22.3 into the project `.venv` if needed (build tooling, not an App
dependency). Work files stay under `.nimi/local/`.

Two scripts use a real, dedicated Chrome and no model:

- `uv run python scripts/check_guards.py` runs the freshness, occlusion and execution guards on real controls.
- `uv run python scripts/worker_smoke.py` is a connection test: it drives the real worker over its
  protocol, answers every decision with a fixed `WAIT` (not a model result), and checks launch, attach,
  observation, stop, cleanup and that your own Chrome is untouched (Windows).

The upstream live examples, measurement and recording scripts and the HTTP inspector server needed model
keys inside Python and are not part of this adaptation; they remain in the upstream history.

A completed automation run reports the model’s decision to stop. Check the resulting page and exported trace to verify whether the goal was actually met.

## Support

Report problems in [Nimi Issues](https://github.com/nimiplatform/jev-ultrafast/issues) with the App version and the step that failed. Leave out
credentials and any page content you do not want to share.

---

[Browser Use](https://github.com/browser-use/browser-use) · [Browser Harness](https://github.com/browser-use/browser-harness)
