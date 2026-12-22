import { test, expect } from "bun:test";
import { createTestRenderer } from "@opentui/core/testing";
import { render } from "@opentui/solid";
import { createSignal } from "solid-js";
import type { Context } from "@opencode/plugin/tui/context";
import { Activity } from "../panel.tsx";
import { activityFixture, assistant, tool } from "./fixture.ts";

test("Actividad en 80×24: compacta, reactiva, desplegable y sin desplazar el editor", async () => {
  const terminal = await createTestRenderer({ width: 80, height: 24 });
  const [revision, update] = createSignal(0);
  const f = activityFixture(() => { revision(); });
  const [expanded, expand] = createSignal(false), [infoWidth, setInfoWidth] = createSignal<number>();
  const toggle = () => { expand(value => !value); };
  f.state.messages.root = [assistant("a", [tool("todowrite", "completed", { todos: [{content:"A",status:"completed"}, {content:"B",status:"pending"}] })], { snapshot: { files: ["a.ts"] } })];
  f.state.permissions.root = [{}];
  const context = {
    renderer: terminal.renderer,
    data: f.data,
    client: new Proxy({}, { get() { throw new Error("La interfaz no puede llamar al cliente"); } }),
    ui: { format: {path: (value: string) => value}, model: { current: () => ({ modelID: "qwen", providerID: "ollama" }) } },
    theme: { text: { base: "#ffffff", muted: "#888888", feedback: { warning: { base: "#ffaa00" } } } },
  } as unknown as Context;
  async function settle() { await terminal.renderOnce(); await terminal.renderOnce(); }
  try {
    await render(() => <box width="100%" height="100%" flexDirection="row">
      <box flexGrow={1} minWidth={0}><scrollbox flexGrow={1}><text>Chat</text></scrollbox><textarea id="activity-composer" height={3} placeholder="Escribir mensaje" /></box>
      <box id="activity-sidebar" width={32} height="100%" padding={1}>
        <text>Título de sesión</text>
        <scrollbox flexGrow={1} minHeight={0}>
          <Activity context={context} sessionID="root" width={infoWidth()} expanded={expanded()} toggle={toggle} />
          <text>Context</text><text>123 tokens</text><text>MCP</text>
        </scrollbox>
        <text>Ruta del proyecto</text>
      </box>
    </box>, terminal.renderer);
    await settle();
    let frame = terminal.captureCharFrame();
    expect(frame).toContain("Actividad"); expect(frame).toContain("1 permiso pendiente");
    expect(frame).toContain("Nombre:     Qwen"); expect(frame).toContain("Proveedor:  Ollama"); expect(frame).toContain("1/2 · 50%");
    expect(frame).toContain("Conexión:"); expect(frame).toContain("Servidor:");
    expect(frame).toContain("Estado:"); expect(frame).toContain("Agente:");
    expect(frame).toContain("Proyecto"); expect(frame).toContain("Modelo");
    expect(frame).toContain("Escribir mensaje");
    expect(frame).not.toContain("Carga no disponible"); expect(frame).not.toContain("password");
    const section = terminal.renderer.root.findDescendantById("session-info-panel")!;
    expect(section.height).toBeLessThanOrEqual(22);
    const heading = terminal.renderer.root.findDescendantById("session-info-activity-toggle")!;
    await terminal.mockMouse.click(heading.x + 1, heading.y); await settle();
    expect(section.height).toBeGreaterThan(20);
    toggle(); await settle();
    expect(terminal.captureCharFrame()).not.toContain("Carga no disponible");
    f.state.permissions.root = [];
    f.state.statuses.root = "running";
    const busy = Date.now() - 1000;
    Object.assign(f.root.time, { busy });
    f.state.messages.root.push(assistant("b", [tool("read", "running", {}, {}, busy + 100)], { time: { created: busy } }));
    update(value => value + 1); await settle();
    frame = terminal.captureCharFrame();
    expect(frame).toContain("Leyendo archivos"); expect(frame).not.toContain("1 permiso pendiente");
    f.state.statuses.root = "idle"; Object.assign(f.root, { outcome: "succeeded" }); update(value => value + 1); await settle();
    expect(terminal.captureCharFrame()).toContain("Terminado");
    setInfoWidth(15); await settle();
    frame = terminal.captureCharFrame();
    expect(frame).toContain("Nombre: Ope…ode"); expect(frame).toContain("Proveedor: Ol…a");
    terminal.resize(60, 18); await settle();
    const composer = terminal.renderer.root.findDescendantById("activity-composer")!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(18);
    expect(terminal.captureCharFrame()).toContain("Escribir mensaje");
    expect(f.calls.every(name => /\.(?:get|list|status|family|info|cost)$/.test(name))).toBe(true);
  } finally { await terminal.dispose(); }
});
