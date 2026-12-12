// Renderer contract checks: app.js against index.html and the dev fake transport. Run: node --test tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mountInspector } from "../jev_ultrafast/static/app.js";

import { createFakeTransport } from "../jev_ultrafast/static/dev-transport.mjs";

const html = readFileSync(new URL("../jev_ultrafast/static/index.html", import.meta.url), "utf8");
const source = readFileSync(new URL("../jev_ultrafast/static/app.js", import.meta.url), "utf8");
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

class Element {
  constructor(id) {
    Object.assign(this, { id, textContent: "", innerHTML: "", hidden: false, disabled: false, value: "",
      checked: false, placeholder: "", className: "", src: "", dataset: {}, classList: { toggle() {} } });
    this.listeners = new Map();
  }
  append(...items) {
    this.children = items;
  }
  setAttribute(key, value) {
    this[key] = value;
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  removeEventListener(type, listener) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== listener));
  }
  dispatch(type) {
    for (const listener of this.listeners.get(type) || []) listener({ preventDefault() {}, target: this });
  }
}

async function boot(transport, options) {
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, new Element(id)]));
  elements.get("scenario").value = "flights";
  elements.get("overlays").checked = true;
  elements.get("stop").hidden = true;
  elements.get("error").hidden = true;
  const document = {
    querySelector(selector) {
      const id = selector.slice(1);
      if (!elements.has(id)) throw new Error(`app.js reads #${id}, which index.html does not define`);
      return elements.get(id);
    },
    querySelectorAll: () => [],
    createElement: tag => new Element(tag),
  };
  elements.dispose = mountInspector(document, transport, options);
  await settle();
  return elements;
}

test("app.js uses only the injected transport, never an HTTP API or token", () => {
  assert.doesNotMatch(source, /fetch\(|\/api\/|X-Demo-Token|demo-token/);
  assert.match(source, /export function mountInspector/);
});

for (const [reason, slot] of [["decide_model_required", "decide"], ["generate_text_model_required", "main"]]) {
  test(`the inspector offers ${slot} and never replays a failed command`, async () => {
    const shell = new EventTarget();
    const transport = createFakeTransport();
    let attempts = 0;
    const view = await boot({
      ...transport,
      async command(name, body) {
        if (name !== "preset") return transport.command(name, body);
        attempts++;
        throw Object.assign(new Error("Configuration required"), { code: reason });
      },
    }, { shell });
    view.get("task-form").dispatch("submit");
    await settle();
    const notice = view.get("error");
    const pill = notice.children.at(-1);
    assert.equal(pill.id, "nimi-model-pill");
    assert.equal(pill["slot-id"], slot);
    const change = slotId => shell.dispatchEvent(new CustomEvent("nimi:slot-change", { detail: { slotId } }));
    change(slot === "main" ? "decide" : "main");
    assert.equal(notice.hidden, false);
    change(slot);
    assert.equal(notice.hidden, true);
    assert.equal(attempts, 1);
    view.dispose();
  });
}

test("the initial state supplies the presets; flights uses a future date", async () => {
  const transport = createFakeTransport();
  const el = await boot(transport);
  assert.equal(transport.calls[0].name, "state");
  assert.equal(el.get("goal").value, transport.state.presets.flights.goal);
  assert.equal(el.get("start-url").value, "https://www.google.com/travel/flights?hl=en");
  assert.equal(el.get("status").textContent, "Browser idle · no task");
});

test("presets start through the preset command; a custom start needs an http(s) URL", async () => {
  const transport = createFakeTransport();
  const el = await boot(transport);
  el.get("scenario").value = "travel";
  el.get("scenario").dispatch("change");
  el.get("task-form").dispatch("submit");
  await settle();
  assert.deepEqual(transport.calls.at(-1), {
    name: "preset", body: { scenario: "travel", goal: transport.state.presets.travel.goal },
  });

  el.get("scenario").value = "custom";
  el.get("scenario").dispatch("change");
  assert.equal(el.get("start-url").disabled, false);
  el.get("goal").value = "打开 Wikipedia 首页并找到今日特色条目 🚀";
  el.get("start-url").value = "ftp://example.com/";
  el.get("task-form").dispatch("submit");
  await settle();
  assert.equal(el.get("error").hidden, false);
  assert.notEqual(transport.calls.at(-1).name, "start");

  el.get("start-url").value = "https://www.wikipedia.org/";
  el.get("start-url").dispatch("input");
  el.get("task-form").dispatch("submit");
  await settle();
  assert.deepEqual(transport.calls.at(-1), {
    name: "start", body: { url: "https://www.wikipedia.org/", goal: "打开 Wikipedia 首页并找到今日特色条目 🚀" },
  });
});

test("Stop reaches the worker while a decision waits; a stopped command is not an error", async () => {
  const transport = createFakeTransport();
  const el = await boot(transport);
  el.get("task-form").dispatch("submit");
  await settle();
  transport.hold("predict");
  el.get("choose").dispatch("click");
  await settle();
  assert.equal(el.get("stop").hidden, false);
  assert.equal(el.get("choose").disabled, true);
  el.get("stop").dispatch("click");
  await settle();
  assert.deepEqual(transport.calls.slice(-3).map((c) => c.name), ["predict", "stop", "state"]);
  assert.equal(el.get("error").hidden, true);
  assert.match(el.get("status").textContent, /^Stopped/);
  assert.equal(el.get("execute").disabled, true);
  assert.equal(el.get("choose").disabled, false);
});

test("a single-candidate target shows no invented probability", async () => {
  const transport = createFakeTransport({ singleCandidate: true });
  const el = await boot(transport);
  el.get("task-form").dispatch("submit");
  await settle();
  el.get("choose").dispatch("click");
  await settle();
  assert.equal(el.get("confidence").textContent, "only option");
  assert.match(el.get("ranking-note").textContent, /1 call$/);
  el.get("execute").dispatch("click");
  await settle();
  assert.match(el.get("history").innerHTML, /only option/);
  assert.match(el.get("step-count").textContent, /^1 action · [0-9.]+ s elapsed$/);
  assert.doesNotMatch(el.get("history").innerHTML + el.get("choices").innerHTML, /NaN/);
});

test("retiring a view removes controls and does not restart or stop its PC task", async () => {
  const transport = createFakeTransport();
  const view = await boot(transport);
  view.get("task-form").dispatch("submit");
  await settle();
  const before = transport.calls.length;
  view.dispose();
  view.get("auto").dispatch("click");
  view.get("stop").dispatch("click");
  await settle();
  assert.equal(transport.calls.length, before);
});

test("reopening a custom task preserves its original start URL without navigation", async () => {
  const base = createFakeTransport();
  await base.command('start', {url:'https://example.com/',goal:'Read the next page.'});
  const initial = {...base.state,start_url:'https://example.com/',page:{...base.state.page,url:'https://www.iana.org/help/example-domains'}};
  const commands=[];
  const view=await boot({onState:()=>()=>{},command:async name=>{commands.push(name);return initial;}});
  assert.equal(view.get('start-url').value,'https://example.com/');
  assert.equal(view.get('goal').value,'Read the next page.');
  assert.deepEqual(commands,['state']);
  view.dispose();
});

test('system export captures the old trace before its inspector is retired', async () => {
  const transport = createFakeTransport();
  await transport.command('start', {url:'https://example.com/',goal:'Original trace 中文'});
  let captured, finish;
  const view = await boot(transport, {saveTrace: async text => {
    captured = JSON.parse(text);
    await new Promise(resolve => { finish = resolve; });
  }});
  const before = transport.calls.length;
  view.get('download').dispatch('click');
  view.dispose();
  assert.equal(captured.goal, 'Original trace 中文');
  assert.equal(captured.page.screenshot, undefined);
  assert.equal(transport.calls.length, before);
  finish();
  await settle();
  assert.equal(transport.calls.length, before);
});
