import test from "node:test";
import assert from "node:assert/strict";
import { checkName, elapsed, endpointLabel, quickInfo } from "../lib/session-data.ts";
import { activityFixture, assistant, tool } from "./fixture.ts";

test("consulta solo caché; no confunde proveedor configurado con modelo cargado ni expone credenciales", () => {
  const f = activityFixture();
  const info = quickInfo(f.data, "root");
  assert.equal(info.model, "Qwen"); assert.equal(info.provider, "Ollama");
  assert.equal(info.endpoint, "Local al servidor · localhost:11434");
  assert.equal(info.connection, "Local (loopback)"); assert.equal(info.server, "localhost:11434");
  assert.equal(info.activity, "En espera"); assert.equal(info.steps, undefined);
  assert.equal(info.files, 0); assert.deepEqual(info.checks, []);
  assert.doesNotMatch(JSON.stringify(info), /password|secret|key=|user:|cargado|conectado/i);
  assert.ok(f.calls.every(name => /\.(?:get|list|status|family)$/.test(name)));
  assert.equal(endpointLabel(undefined, { settings: { baseURL: "https://u:p@api.example.com/v1/token?key=s" } } as any), "Servidor · api.example.com");
  assert.equal(endpointLabel(), "Ubicación no disponible");
});

test("actividad y modelo pertenecen a la ejecución actual, con reintentos y tiempo real", () => {
  const f = activityFixture(); f.state.statuses.root = "running";
  Object.assign(f.root.time, { busy: 3000 });
  f.state.messages.root = [assistant("old", [tool("edit", "running")], { model: { id: "old", providerID: "old" } })];
  assert.equal(quickInfo(f.data, "root").activity, "Esperando al proveedor");
  assert.equal(quickInfo(f.data, "root").model, "Qwen");
  f.state.messages.root.push(assistant("new", [], { time: { created: 3100, firstToken: 3200 } }));
  assert.equal(quickInfo(f.data, "root").activity, "Generando respuesta");
  f.state.messages.root[1].retry = { attempt: 2, at: 4000, error: { message: "secret" } };
  assert.equal(quickInfo(f.data, "root").activity, "Reintentando · intento 2");
  assert.equal(elapsed(3000, 68000), "1 min 5 s"); assert.equal(elapsed(3000, 2000), "0 s");
});

test("destaca permisos y preguntas de descendientes, sin incluir chats hermanos", () => {
  const f = activityFixture();
  f.state.sessions.push({ id: "parent" }, { id: "sibling", parentID: "parent" }, { id: "child", parentID: "root", agent: "review", outcome: "succeeded" }, { id: "nested", parentID: "child", agent: "explore" });
  f.state.permissions.child = [{}]; f.state.permissions.sibling = [{}, {}]; f.state.forms.nested = [{}];
  f.state.statuses.nested = "running";
  f.state.jobs = [{ kind: "subagent", childSessionID: "uncached", agent: "build", status: "running" }, { kind: "subagent", childSessionID: "child", agent: "review", status: "completed" }];
  const info = quickInfo(f.data, "root");
  assert.deepEqual(info.attention, ["1 permiso pendiente", "1 pregunta pendiente"]);
  assert.equal(info.activity, "Esperando tu intervención");
  assert.deepEqual(info.agents.map(item => item.state), ["terminado", "activo", "activo"]);
  assert.equal(info.agents.some(item => item.id === "sibling"), false);
});

test("el progreso usa el último todowrite completado y respeta cancelar y deshacer", () => {
  const f = activityFixture();
  const todos = [{ content: "A", status: "completed" }, { content: "B", status: "pending" }, { content: "C", status: "cancelled" }];
  f.state.messages.root = [assistant("a", [tool("todowrite", "completed", { todos })]), assistant("b", [tool("todowrite", "running", { todos: [] })])];
  assert.deepEqual(quickInfo(f.data, "root").steps, { done: 1, total: 2, cancelled: 1, percent: 50 });
  f.state.messages.root.push(assistant("c", [tool("todowrite", "completed", { todos: [] })]));
  assert.equal(quickInfo(f.data, "root").steps, undefined);
  Object.assign(f.root, { revert: { messageID: "c" } });
  assert.equal(quickInfo(f.data, "root").steps?.percent, 50);
  Object.assign(f.root, { revert: { messageID: "a" } });
  assert.equal(quickInfo(f.data, "root").steps, undefined);
});

test("cuenta archivos únicos registrados; no inventa líneas ni cuenta mensajes deshechos", () => {
  const f = activityFixture();
  f.state.messages.root = [assistant("a", [], { snapshot: { files: ["a.ts", "b.ts"] } }), assistant("b", [], { snapshot: { files: ["a.ts"] } }), assistant("c", [], { snapshot: { files: ["c.ts"] } })];
  Object.assign(f.root, { revert: { messageID: "c" } });
  assert.equal(quickInfo(f.data, "root").files, 2);
});

test("solo declara verificaciones correctas con código de salida, conserva el último resultado por tipo", () => {
  const f = activityFixture();
  f.state.messages.root = [assistant("a", [tool("shell", "completed", { command: "npm test" }), tool("shell", "completed", { command: "npm run typecheck" }, { exit: 0 }, 2200)]),
    { type: "shell", id: "s", command: "npm test", status: "exited", exit: 1, time: { created: 2300 } }];
  let info = quickInfo(f.data, "root");
  assert.deepEqual(info.checks, [{ name: "Pruebas", state: "error (1)" }, { name: "Tipos", state: "correcto" }]);
  f.state.messages.root.pop();
  assert.equal(quickInfo(f.data, "root").checks[0].state, "sin código de salida");
  f.state.messages.root[0].content[0].state.metadata = { shellID: "s" };
  f.state.shells.s = { status: "exited", exit: 0 };
  assert.equal(quickInfo(f.data, "root").checks[0].state, "correcto");
  f.state.messages.root[0].content[0].state.status = "error";
  assert.equal(quickInfo(f.data, "root").checks[0].state, "error/interrumpido");
  assert.equal(checkName("echo npm test"), undefined); assert.equal(checkName("npm test; echo ok"), undefined);
  assert.equal(checkName("npm test -- --help"), undefined); assert.equal(checkName("pytest --collect-only"), undefined);
  assert.equal(checkName("node --test test/*.test.ts"), "Pruebas");
});

test("errores de proveedor se resumen sin mostrar cuerpos ni mensajes sensibles", () => {
  const f = activityFixture();
  f.state.messages.root = [assistant("a", [], { error: { status: 429, message: "token=secret", response: { body: "secret" } } })];
  assert.deepEqual(quickInfo(f.data, "root").attention, ["Límite del proveedor alcanzado"]);
  assert.doesNotMatch(JSON.stringify(quickInfo(f.data, "root")), /secret/);
  Object.assign(f.root.time, { busy: 3000 });
  assert.deepEqual(quickInfo(f.data, "root").attention, []);
});
