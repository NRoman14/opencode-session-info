import test from "node:test";
import assert from "node:assert/strict";
import { createRateEstimate, outputSample, sessionMetrics } from "../lib/metrics.ts";
import { activityFixture, assistant } from "./fixture.ts";
const tokens = { input: 1000, output: 200, reasoning: 100, cache: { read: 300, write: 0 } };

test("contexto confirmado de la última llamada, límite del modelo registrado y deshacer", () => {
  const f = activityFixture();
  f.state.messages.root = [assistant("a", [], { tokens }), assistant("b", [], { tokens: {...tokens, input:2000} })];
  let m = sessionMetrics(f.data, "root"); assert.equal(m.total, 2600); assert.equal(m.limit, 65536);
  Object.assign(f.root, {revert:{messageID:"b"}});
  m = sessionMetrics(f.data, "root"); assert.equal(m.total, 1600); assert.equal(m.cache, 23);
  f.state.models = []; m = sessionMetrics(f.data, "root"); assert.equal(m.percent, undefined);
});

test("media confirmada usa solo el último turno y tiempo de generación, no herramientas ni espera inicial", () => {
  const f = activityFixture();
  const step = assistant("a", [{type:"reasoning",text:"x".repeat(100)}], { tokens, time:{created:2000,firstToken:3000,streamed:6000,completed:6500} });
  f.state.messages.root = [{id:"old",type:"user",time:{created:0}},assistant("old-a", [], {tokens}), {id:"idle-old",type:"idle",time:{created:1000}},
    {id:"user",type:"user",time:{created:1500}},step,{id:"idle",type:"idle",time:{created:7000}}];
  Object.assign(f.root.time, {idle:7000});
  assert.equal(sessionMetrics(f.data, "root").rate, 100); assert.equal(sessionMetrics(f.data, "root").elapsed, 5500);
  f.state.statuses.root = "running"; assert.equal(sessionMetrics(f.data, "root").rate, undefined);
  f.state.statuses.root = "idle"; delete step.time.streamed;
  assert.equal(sessionMetrics(f.data, "root").rate, undefined);
});

test("razonamiento oculto y ráfagas usan la ventana desde la petición como OpenCode", () => {
  const f = activityFixture();
  f.state.messages.root = [assistant("a", [], {tokens,time:{created:1000,firstToken:3900,streamed:4000,completed:4100}})];
  assert.equal(sessionMetrics(f.data, "root").rate, 100);
});

test("estimación necesita muestras, se reinicia por sesión/paso y no interpreta fragmentos como tokens", () => {
  const estimate = createRateEstimate();
  assert.equal(estimate("a", 100, 0), undefined); assert.equal(estimate("a", 300, 500), 100);
  assert.equal(estimate("b", 300, 1000), undefined); assert.equal(estimate("b", 300, 4000), undefined);
  assert.equal(estimate("b", 10, 4500), undefined);
  const f = activityFixture(); Object.assign(f.root.time,{busy:3000});
  f.state.messages.root = [assistant("a", [{type:"text",text:"hello"}], {time:{created:3000,firstToken:3100}})];
  assert.equal(outputSample(f.data,"root")?.chars,5);
  f.state.messages.root[0].time.completed = 4000; assert.equal(outputSample(f.data,"root"),undefined);
  assert.ok(f.calls.every(name => /\.(get|list|status|cost)$/.test(name)));
});
