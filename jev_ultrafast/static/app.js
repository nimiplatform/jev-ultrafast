// App-owned inspector. Each mounted view captures its own transport and DOM;
// reconnect creates a new view and only reads the existing PC worker state.
export function mountInspector(root, transport, { saveTrace, readDraft, shell } = {}) {
const document = root.ownerDocument || root;
const $ = (id) => root.querySelector('#' + id);
let disposed = false;
const cleanup = [];
const on = (element, name, callback) => {
  element.addEventListener(name, callback);
  cleanup.push(() => element.removeEventListener(name, callback));
};
let state = null,
  workspaceStatus = null,
  busy = null,
  stopping = false,
  customUrl = "";
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const percent = (value) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${(value * 100).toFixed(value < 0.01 ? 1 : 0)}%`
    : "—";
const callCount = (n) => `${n ?? 0} call${n === 1 ? "" : "s"}`;
const targetText = (decision, probability) =>
  decision?.target_decision === "single_candidate" ? "only option" : percent(probability);
async function call(name, body = {}) {
  if (disposed) throw Object.assign(new Error("This view has closed."), {code:"canceled"});
  const data = await transport.command(name, body);
  if (disposed) throw Object.assign(new Error("This view has closed."), {code:"canceled"});
  state = data;
  render();
  return data;
}
function isWebAddress(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}
let failedModelSlot;
if (shell) {
  on(shell, "nimi:slot-change", ({ detail }) => {
    if (detail.slotId !== failedModelSlot) return;
    failedModelSlot = undefined;
    $("error").hidden = true;
    $("status").textContent = "Model changed. Review the page before continuing.";
  });
}
function showError(message) {
  failedModelSlot = undefined;
  $("error").textContent = message;
  $("error").hidden = false;
}
function applyScenario() {
  const scenario = $("scenario").value;
  const preset = state?.presets?.[scenario];
  if (scenario === "custom") {
    $("start-url").value = customUrl;
    $("start-url").placeholder = "https://example.com/";
    return;
  }
  $("start-url").value = preset?.url || "";
  $("start-url").placeholder = preset?.fixture ? "Built-in practice page" : "";
  if (preset) $("goal").value = preset.goal;
}
function controls() {
  const locked = Boolean(busy || state?.busy);
  const sessionUnavailable = typeof transport.workspaceStatus === 'function' && workspaceStatus?.session !== 'ready';
  const live = state?.page && !["done", "blocked"].includes(state.status);
  $("start").disabled = locked || sessionUnavailable;
  $("scenario").disabled = locked;
  $("goal").disabled = locked;
  $("start-url").disabled = locked || $("scenario").value !== "custom";
  $("choose").disabled = locked || sessionUnavailable || !live;
  $("execute").disabled = locked || sessionUnavailable || !state?.decision || !live;
  $("auto").disabled = locked || sessionUnavailable || !live;
  $("auto").hidden = (busy || state?.busy) === "auto";
  $("stop").hidden = !locked;
  $("stop").disabled = stopping;
  $("download").disabled = !state?.history?.length;
  if (transport.permittedOperations) {
    const operations = {start: $("scenario").value === "custom" ? "start" : "preset", choose: "predict", execute: "act", auto: "auto", stop: "stop"};
    for (const [control, operation] of Object.entries(operations)) {
      const permitted = transport.permittedOperations.includes(operation);
      if (!permitted) $(control).disabled = true;
      $(control).title = permitted ? "" : "This action needs permission in Nimi Home → Integrations.";
    }
  }
}
async function perform(name, fn, label) {
  if (busy || state?.busy) return;
  busy = name;
  failedModelSlot = undefined;
  stopping = false;
  $("error").hidden = true;
  controls();
  $("status").textContent = label;
  let failure = null;
  try {
    await fn();
  } catch (error) {
    failure = error;
    try {
      state = await transport.command("state");
    } catch {
      /* Preserve the original failure if the worker disconnected. */
    }
  }
  busy = null;
  stopping = false;
  if (state) render();
  else controls();
  // A stop or a canceled request is not a failure: pending results were discarded and nothing executed.
  if (failure && !["stopped", "canceled"].includes(failure.code)) {
    showError(failure.message || String(failure));
    if (failure.code === "decide_model_required") failedModelSlot = "decide";
    if (failure.code === "generate_text_model_required") failedModelSlot = "main";
    if (shell && failedModelSlot) {
      const model = document.createElement("nimi-model-pill");
      model.setAttribute("slot-id", failedModelSlot);
      $("error").append(" ", model);
    }
    $("status").textContent = "Paused · needs attention";
  }
}
function render() {
  if (disposed || !state) return;
  // A DONE goal gets a check mark only when the independent check passed; otherwise it stays the model's claim.
  const doneMark = state.status === "done" && state.verification?.passed === true ? "✓" : "?";
  $("plan").innerHTML = (state.plan || [])
    .map(
      (goal, i) =>
        `<div class="plan-step ${i === state.plan_index ? "current" : ""}"><span>${i < state.plan_index ? doneMark : i + 1}</span>${escape(goal)}</div>`,
    )
    .join("");
  const page = state.page,
    d =
      state.decision ||
      (state.status === "done" ? state.decisions?.at(-1) : null);
  const check = state.status === "done" ? state.verification : null;
  const outcome =
    check?.passed === true
      ? "independent check passed"
      : check?.passed === false
        ? "independent check failed"
        : "not independently verified";
  const labels = {
    idle: "Browser idle · no task",
    ready: "Page observed · ready for a decision",
    predicted: "Choice ready · inspect or execute",
    stopped: "Stopped · choose next or run again to observe afresh",
    done: `Model reports DONE · ${outcome}`,
    blocked: state.blocked_reason ? `Blocked · ${state.blocked_reason}` : "Stopped · no supported next action",
  };
  // While a command runs, keep its progress label; a reloaded inspector shows the worker's busy command.
  if (!busy)
    $("status").textContent = !$("error").hidden ? "Paused · needs attention" : state.busy ? `Working · ${state.busy}…` : labels[state.status] || state.status;
  $("verification").hidden = !check;
  $("verification").className = `verification ${check?.passed === true ? "passed" : check?.passed === false ? "failed" : ""}`;
  $("verification").textContent = check
    ? check.passed === null
      ? "DONE is the model's claim"
      : `Independent check ${check.passed ? "passed" : "failed"}`
    : "";
  if (!page) {
    controls();
    return;
  }
  $("empty").hidden = true;
  $("screenshot").hidden = !page.screenshot;
  if (page.screenshot) $("screenshot").src = `data:image/jpeg;base64,${page.screenshot}`;
  $("url").textContent = page.url;
  $("page-title").textContent = page.title;
  $("action-count").textContent = `${state.elements.length} element${state.elements.length === 1 ? "" : "s"}`;
  const chosen = page.actions.find((a) => a.id === d?.choice);
  $("choice-title").textContent = d
    ? chosen?.label || d.choice
    : "Choose an action";
  $("latency").textContent = d ? `${d.latency_ms} ms` : "—";
  $("confidence").textContent = d ? targetText(d, d.target_probability) : "—";
  $("completion").textContent = d ? d.operation : "—";
  $("ranking-note").textContent = d ? `Ranked · ${callCount(d.calls)}` : "Unranked";
  const op = Object.entries(d?.operation_probabilities || {}).sort((a,b)=>b[1]-a[1]);
  $("operation-choices").innerHTML = op.map(([name,p]) =>
    `<span class="operation-choice ${name === d.operation ? 'best' : ''}">${escape(name)} <b>${percent(p)}</b></span>`).join('');
  const probabilities = d?.target_probabilities || {};
  const probability = e => probabilities[e.index] ??
    Math.max(-1, ...(e.options || []).map(o=>probabilities[o.index] ?? -1));
  const selectedIndex = d?.target?.split(':')[0];
  const elements = [...state.elements];
  if (d) elements.sort((a,b)=>probability(b)-probability(a));
  $("choices").innerHTML = elements.map(e => {
    const p = probability(e);
    return `<div class="choice ${selectedIndex === e.index ? 'best' : ''}" data-action="${escape(e.index)}"><span class="choice-id">[${escape(e.index)}]</span><div class="choice-label">${escape(e.label)}<small>${escape(e.role)} · ${escape(e.operations.join(' / '))}${e.value ? ' · '+escape(e.value) : ''}${e.checked !== undefined ? ' · checked '+escape(e.checked) : ''}</small>${p >= 0 ? `<div class="bar" style="--probability:${p*100}%"></div>` : ''}</div><span class="probability">${p >= 0 ? percent(p) : '—'}</span></div>`;
  }).join('');
  const targets = new Map();
  for (const a of page.actions) if (a.rect && !targets.has(a.node)) targets.set(a.node, a);
  $("targets").innerHTML = [...targets.values()].map((a,i) => {
    const index=String(i+1);
    return `<div class="target ${index === selectedIndex ? 'selected' : ''}" data-action="${index}" style="left:${100*a.rect.x/page.w}%;top:${100*a.rect.y/page.h}%;width:${100*a.rect.w/page.w}%;height:${100*a.rect.h/page.h}%"><span>${index}</span></div>`;
  }).join('');
  $("targets").hidden = !$("overlays").checked;
  $("history").innerHTML = state.history.length
    ? state.history
        .map(
          (h) =>
            `<div class="trace-row"><span class="number">${String(h.step).padStart(2, "0")}</span><div>${escape(h.action)}${h.text ? ` <b>“${escape(h.text)}”</b><small>${escape(h.text_helper)}</small>` : ""}</div><span class="time">${h.latency_ms} ms · ${callCount(h.decision_calls)} · ${targetText(h, h.probability)}</span><span class="effect">${h.page_changed === true ? "Page changed" : h.page_changed === false ? "No change observed" : "Result not observed"}</span></div>`,
        )
        .join("")
    : '<p class="muted">Each executed action leaves an observed result.</p>';
  const count = state.history.length;
  $("step-count").textContent = `${count} action${count === 1 ? "" : "s"} · ${(state.elapsed_ms / 1000).toFixed(2)} s elapsed`;
  $("model-state").textContent = JSON.stringify(
    d?.request || {
      goal: state.goal,
      url: page.url,
      text: page.text,
      actions: page.actions.map(({ rect, node, ...rest }) => rest),
    },
    null,
    2,
  );
  controls();
}
on($("task-form"), "submit", (event) => {
  event.preventDefault();
  const scenario = $("scenario").value,
    goal = $("goal").value;
  if (scenario !== "custom") {
    perform("preset", () => call("preset", { scenario, goal }), "Opening a fresh automation tab…");
    return;
  }
  const url = $("start-url").value.trim();
  if (!isWebAddress(url)) {
    showError("Enter a start URL that begins with http:// or https://.");
    return;
  }
  perform("start", () => call("start", { url, goal }), "Opening the start URL in the automation browser…");
});
on($("scenario"), "change", () => {
  applyScenario();
  controls();
});
on($("start-url"), "input", () => {
  if ($("scenario").value === "custom") customUrl = $("start-url").value;
});
on($("choose"), "click", () =>
  perform("predict", () => call("predict"), "Choosing the operation, then its element…"),
);
on($("execute"), "click", () =>
  perform(
    "act",
    () => call("act", { fingerprint: state.page.fingerprint }),
    "Executing the choice…",
  ),
);
on($("auto"), "click", () =>
  perform("auto", () => call("auto", { pace: $("pace").checked }), "Running…"),
);
on($("stop"), "click", () => {
  if (stopping) return;
  stopping = true;
  $("status").textContent = "Stopping · a late model result will be discarded…";
  controls();
  transport.command("stop").then(
    (next) => {
      if (!busy) {
        stopping = false;
        state = next;
        render();
      }
    },
    (error) => showError(error?.message || String(error)),
  );
});
on($("overlays"), "change", () => {
  $("targets").hidden = !$("overlays").checked;
});
on($("choices"), "pointerover", (event) => {
  const id = event.target.closest("[data-action]")?.dataset.action;
  root
    .querySelectorAll(".target")
    .forEach((t) =>
      t.classList.toggle(
        "selected",
        t.dataset.action === id || t.dataset.action === state?.decision?.target?.split(':')[0],
      ),
    );
});
on($("choices"), "pointerleave", () =>
  root
    .querySelectorAll(".target")
    .forEach((t) =>
      t.classList.toggle(
        "selected",
        t.dataset.action === state?.decision?.target?.split(':')[0],
      ),
    ),
);
on($("download"), "click", () => {
  const { page, ...rest } = state;
  const text = JSON.stringify({ ...rest, page: { ...page, screenshot: undefined } }, null, 2);
  // Native saving owns this completed snapshot across a system picker and a
  // Runtime reconnect. It never reads from a later inspector or submits work.
  if (saveTrace) { void saveTrace(text); return; }
  const blob = new Blob(
    [text],
    { type: "application/json" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "jev-browser-trace.json";
  a.click();
  URL.revokeObjectURL(url);
});
if (!transport) {
  $("status").textContent = "Could not connect to the browser";
} else {
  if (typeof transport.workspaceStatus === 'function') {
    const renderWorkspaceStatus = (value) => {
      if (disposed) return;
      workspaceStatus = value;
      $("workspace-status-panel").hidden = value.session === 'ready' && value.provider === 'ready';
      $("workspace-status").textContent = value.session === 'ready' ? 'Browser ready'
        : value.session === 'preparing' ? 'Connecting to Nimi…' : 'Nimi connection unavailable';
      $("workspace-provider").textContent = value.provider === 'ready' ? 'You can use this browser from an authorized device.'
        : value.provider === 'preparing' ? 'Preparing remote access…' : 'Remote access is unavailable. Retry to connect another device.';
      $("workspace-retry").disabled = value.preparing;
      $("workspace-retry").textContent = value.preparing ? 'Connecting…' : 'Retry connection';
      $("workspace-failure").hidden = !value.lastFailure;
      $("workspace-failure-reason").textContent = value.lastFailure
        ? `${value.lastFailure.stage}: ${value.lastFailure.reasonCode}` : '';
      controls();
    };
    const workspaceError = error => renderWorkspaceStatus({ session: 'unavailable', provider: 'unavailable', preparing: false,
      lastFailure: { stage: 'workspace-status', reasonCode: error?.reasonCode || error?.code || 'workspace-unavailable' } });
    cleanup.push(transport.onWorkspaceStatus(renderWorkspaceStatus));
    on($("workspace-retry"), 'click', () => {
      $("workspace-retry").disabled = true;
      transport.prepareWorkspace().then(renderWorkspaceStatus, workspaceError);
    });
    transport.workspaceStatus().then(renderWorkspaceStatus, workspaceError);
  }
  cleanup.push(transport.onState((next) => {
    if (disposed) return;
    state = next;
    render();
  }));
  transport.command("state").then(
    (initial) => {
      if (disposed) return;
      state = initial;
      const draft = readDraft?.();
      if (draft) {
        $("scenario").value = draft.scenario;
        $("goal").value = draft.goal;
        $("start-url").value = draft.url;
        if (draft.scenario === "custom") customUrl = draft.url;
      } else if (state.goal) {
        $("scenario").value = state.scenario || "custom";
        $("goal").value = state.goal;
        customUrl = state.start_url || "";
        $("start-url").value = customUrl;
      } else {
        applyScenario();
      }
      render();
    },
    () => {
      $("status").textContent = "Could not connect to the browser";
    },
  );
}

return () => { disposed = true; for (const off of cleanup) off(); };
}
