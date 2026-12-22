# Release notes

## 0.1.5

- Browser tasks check the current workspace when a connection changes. A revoked session can no longer start a new action.

## 0.1.4

- Switch the decision or text-entry model in Nimi Center without replaying a browser action.
- Updates the browser integration through upstream revision `86e0096bf0` and uses the published Nimi SDK, App Shell and Kit 0.26.0, App Tools 0.17.0 and Electron 45.7.0.
- Adds bilingual English/Chinese storefront presentation (`metadata.storefront`, `NIMI_APP.zh.md`, cover, and gallery screenshots from the live desktop UI) alongside the updated release workflow for `storefront-media.zip`.
- Exposes the nine-operation `jev.browser.v1` PC browser workspace (`integration.provide`) so admitted Web and Android clients (`integration.consume`) can inspect, step, run, stop and export tasks while the PC App retains the dedicated Chrome, model requests and mutation guards. Web use requires PC App `0.1.4` or later (`0.1.3` only declares `runtime.consume`).
- Shows Nimi connection and PC workspace provider readiness independently of idle browser state, retains the original start URL across navigation and reconnection, and waits up to five seconds for read-only post-action page observation without repeating browser input.
- Adds hosted Web bundle configuration (`public_slug: jev-ultrafast`, `build:web:release`, and managed `nimi-web-release.yml`).

Model decision quality remains a separate, deferred issue. A model's DONE response is not proof of task completion, and the existing browser-surface limitations remain.

## 0.1.3

- Uses published Nimi SDK/Kit 0.21.0 and App Tools 0.13.1 with Electron 44 on Windows.
- Prepares the protected technical session before new worker commands, preserving Stop and avoiding replay after a failed preparation.
- Distinguishes an unobserved browser result from an observed unchanged page.
- Sets up pinned Python 3.12.13 and locked worker/build dependencies for clean CI runners. The App still uses only its dedicated Chrome profile.

Model decision quality remains a separate, deferred issue. A model's DONE response is not proof of task completion, and the existing browser-surface limitations remain.

## 0.1.2

- Reaching the run's action or decision budget ends the run and says which budget; the controls no longer
  stay enabled while every retry fails.
- A page that changes during the slow-motion pause is observed again instead of ending the automatic run.
- A goal the model calls done gets a check mark only when the independent check passed.
- Text with an unpaired surrogate is refused at once instead of leaving the inspector waiting.
- The App exits if it cannot finish starting, instead of running without a window.

## 0.1.1

- The installed App now finds Google Chrome from the location Chrome's installer registers; it no longer
  depends on environment variables that installed Apps do not receive.
- A run stops and says why when the page keeps changing before the chosen action can run, or when three
  actions in a row change nothing, instead of repeating the same choice until its decision budget is used up.
  An automatic run never ends without an outcome.
- Downloads started in the automation Chrome stay in its temporary profile and are removed with the run.

## 0.1.0

First Nimi desktop version of Jev Ultrafast, adapted from
[browser-use/jev-ultrafast](https://github.com/browser-use/jev-ultrafast) (MIT) at commit `1231850`.

- Give it one goal and a start page, or pick a preset: two local practice pages and Google Flights
  (stops at visible results and never books).
- Each step is chosen with Nimi `text.decide`: first the operation, then its element when more than one
  qualifies. Text for a field comes from Nimi `text.generate`. You choose the models for both in Nimi;
  the App holds no model keys.
- The App drives its own automation Chrome, which it starts and closes itself with a temporary profile.
  Your own Chrome and its profiles are never used. Google Chrome must be installed.
- Stop takes effect at once: a pending decision is discarded and nothing more runs.
- A DONE choice is the model's claim. Only the unedited presets are checked independently.

Known limits: runs with real models through Nimi have not been measured yet, so there is no speed or
reliability figure for this version. Frames, shadow roots, canvas, uploads, pop-up tabs and complex
keyboard widgets can block a run.
