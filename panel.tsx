import type { Context } from "@opencode/plugin/tui/context";
import { measureEditText } from "@opentui/core";
import { createMemo, createSignal, For, Show } from "solid-js";
import { quickInfo } from "../shared/session-data.ts";
import { number, sessionMetrics } from "../shared/metrics.ts";

export function Activity(props: { context: Context; sessionID: string; width?: number; expanded: boolean; toggle: () => void; openPath?: (path: string) => void }) {
  const context = props.context;
  const theme = context.theme;
  const info = createMemo(() => {
    const selected = context.ui.model.current();
    return quickInfo(context.data, props.sessionID, selected && { id: selected.modelID, providerID: selected.providerID });
  });
  const session = () => context.data.session.get(props.sessionID);
  const project = () => { const id = session()?.projectID; return id ? context.data.project.get(id) : undefined; };
  const folder = () => session()?.location.directory ?? "";
  const projectName = () => project()?.name ?? project()?.canonical.split(/[\\/]/).filter(Boolean).at(-1) ?? "No disponible";
  const branch = () => context.data.location.vcs.info(session()?.location)?.branch.current ?? "Sin rama conocida";
  const metrics = createMemo(() => sessionMetrics(context.data, props.sessionID));
  const [consumption, showConsumption] = createSignal(false);
  const activeAgents = () => info().agents.filter(item => item.state === "activo").length;
  const Row = (row: { label: string; value: string; click?: () => void }) => {
    const [width, setWidth] = createSignal(36);
    const measure = (text: string) => measureEditText(text, { widthMethod: context.renderer.widthMethod });
    const prefix = () => {
      const label = `${row.label}:`;
      return (props.width ?? width()) < 30 ? `${label} ` : label.padEnd(12);
    };
    const value = () => {
      const available = props.width ?? width();
      const room = Math.max(0, available - measure(prefix()));
      let value = row.value;
      if (measure(value) > room) {
        const chars = Array.from(value);
        let keep = chars.length;
        do { keep--; value = keep > 0 ? chars.slice(0, Math.ceil(keep / 2)).join("") + "…" + chars.slice(chars.length - Math.floor(keep / 2)).join("") : room > 0 ? "…" : ""; }
        while (keep > 0 && measure(value) > room);
      }
      return value;
    };
    return <text width="100%" fg={theme.text.base} wrapMode="none" truncate onMouseUp={row.click}
      onSizeChange={function () { setWidth(this.width); }}><span style={{fg: theme.text.muted}}>{prefix()}</span>{value()}</text>;
  };
  return <box id="session-info-panel" width={props.width ?? "100%"} flexShrink={0} gap={1}>
    <box gap={0}>
    <text fg={theme.text.base}><b>Proyecto</b></text>
    <Row label="Nombre" value={projectName()} />
    <Row label="Rama" value={branch()} />
    <Row label="Carpeta" value={context.ui.format.path(folder())} click={() => props.openPath?.(folder())} />
    </box>
    <box gap={0}>
    <text fg={theme.text.base}><b>Modelo</b></text>
    <Row label="Nombre" value={info().model} />
    <Row label="Proveedor" value={info().provider} />
    <Row label="Conexión" value={info().connection} />
    <Row label="Servidor" value={info().server} />
    </box>
    <box gap={0}>
    <text fg={theme.text.base}><b>Actividad</b></text>
    <Show when={info().attention.length}>
      <text fg={theme.text.feedback.warning.base} wrapMode="none" truncate>{info().attention.join(" · ")}</text>
    </Show>
    <Row label="Estado" value={info().activity} />
    <Row label="Agente" value={info().agent} />
    <Show when={info().agents.length}><Row label="Subagentes" value={`${activeAgents()}/${info().agents.length} activos`} /></Show>
    <Show when={info().steps}>{steps => <Row label="Pasos" value={
      (steps().total ? `${steps().done}/${steps().total} · ${steps().percent}%` : "Sin pasos activos") + (steps().cancelled ? ` · ${steps().cancelled} cancelados` : "")
    } />}</Show>
    <Show when={info().files}>
      <Row label="Archivos" value={`${info().files} registrados`} />
    </Show>
    <Show when={info().checks.length}>
      <For each={info().checks}>{check => <Row label={check.name} value={check.state} />}</For>
    </Show>
    <text id="session-info-activity-toggle" fg={theme.text.muted} onMouseUp={props.toggle}>{props.expanded ? "▾" : "▸"} Más detalles</text>
    <Show when={props.expanded}>
      <For each={info().attention}>{item => <text fg={theme.text.feedback.warning.base}>{item}</text>}</For>
      <Row label="Memoria" value="Carga no disponible" />
      <For each={info().agents.slice(0, 3)}>{agent => <text fg={theme.text.muted} wrapMode="none" truncate>{agent.name} · {agent.state}</text>}</For>
      <Show when={info().agents.length > 3}><text fg={theme.text.muted}>Y {info().agents.length - 3} agentes más</text></Show>
      <For each={info().checks}>{check => <text fg={theme.text.muted}>{check.name}: {check.state}</text>}</For>
      <Show when={!info().checks.length}><text fg={theme.text.muted}>Verificaciones: sin datos registrados</text></Show>
      <text fg={theme.text.muted}>Datos del historial cargado.</text>
      <text fg={theme.text.muted}>% de pasos, sin estimar tiempo.</text>
    </Show>
    </box>
    <box gap={0}>
    <text id="session-info-consumption-toggle" fg={theme.text.base} onMouseUp={() => showConsumption(value => !value)}><b>{consumption() ? "▾" : "▸"} Consumo</b></text>
    <Show when={consumption()}>
      <Row label="Entrada" value={metrics().tokens ? number(metrics().tokens!.input) : "Sin datos"} />
      <Row label="Salida" value={metrics().tokens ? number(metrics().tokens!.output) : "Sin datos"} />
      <Row label="Razonamiento" value={metrics().tokens ? number(metrics().tokens!.reasoning) : "Sin datos"} />
      <Row label="Caché" value={metrics().cache !== undefined ? `${metrics().cache}%` : "Sin datos"} />
      <Row label="Coste sesión" value={`$${metrics().cost.toFixed(4)}`} />
      <text fg={theme.text.muted}>Tokens: última llamada confirmada.</text>
    </Show>
    </box>
  </box>;
}
