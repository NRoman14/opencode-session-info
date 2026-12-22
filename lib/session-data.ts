import type { ModelInfo, ModelRef, ProviderInfo, SessionInfo, SessionMessageAssistant, SessionMessageAssistantTool, SessionMessageInfo, ShellInfo } from "@opencode/client";
import type { Data } from "@opencode/plugin/tui/context";

type Tool = SessionMessageAssistantTool;
export type QuickInfo = {
  model: string; provider: string; endpoint: string; connection: string; server: string; agent: string;
  activity: string; since?: number; running: boolean; attention: string[];
  agents: Array<{ id: string; name: string; state: string }>;
  steps?: { done: number; total: number; cancelled: number; percent: number };
  files: number; checks: Array<{ name: string; state: string }>;
};
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
// Never render URL credentials, paths, query strings, headers, command arguments or error bodies.
export function endpointInfo(model?: ModelInfo, provider?: ProviderInfo): {connection: string; server: string} | undefined {
  const value = model?.settings?.baseURL ?? model?.settings?.baseUrl ?? provider?.settings?.baseURL ?? provider?.settings?.baseUrl;
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname.toLowerCase());
    return {connection: local ? "Local (loopback)" : "Servidor de red", server: url.host};
  } catch { return; }
}
export function endpointLabel(model?: ModelInfo, provider?: ProviderInfo): string {
  const info = endpointInfo(model, provider);
  return info ? `${info.connection === "Local (loopback)" ? "Local al servidor" : "Servidor"} · ${info.server}` : "Ubicación no disponible";
}

export function visibleMessages(messages: readonly SessionMessageInfo[], boundary?: string): readonly SessionMessageInfo[] {
  const index = boundary ? messages.findIndex(message => message.id === boundary) : -1;
  return index < 0 ? messages : messages.slice(0, index);
}

function progress(tools: Tool[]): QuickInfo["steps"] {
  const tool = tools.findLast(item => item.name === "todowrite" && item.state.status === "completed");
  if (!tool || tool.state.status !== "completed" || !Array.isArray(tool.state.input.todos)) return;
  const todos = tool.state.input.todos.flatMap(value => {
    const item = record(value);
    return item && typeof item.content === "string" && item.content ? [item] : [];
  });
  const cancelled = todos.filter(item => item.status === "cancelled").length;
  const total = todos.length - cancelled;
  if (!total && !cancelled) return;
  const done = todos.filter(item => item.status === "completed").length;
  return { done, total, cancelled, percent: total ? Math.round(done / total * 100) : 0 };
}

// Recognize only simple, known verification commands. A successful shell call alone proves nothing.
export function checkName(command: unknown): string | undefined {
  if (typeof command !== "string" || /[;&|`\n\r<>$#]/.test(command) || /(?:^|\s)(?:--help|--version|--listTests|--list|--collect-only|--dry-run|--watch)(?:\s|=|$)/i.test(command)) return;
  const text = command.trim();
  if (/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:typecheck|check:types)\b|(?:npx\s+)?tsc\s+--noEmit\b)/i.test(text)) return "Tipos";
  if (/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|node\s+--test\b|(?:npx\s+)?(?:vitest|jest)\b|(?:python\s+-m\s+)?pytest\b|cargo\s+test\b|go\s+test\b|dotnet\s+test\b)/i.test(text)) return "Pruebas";
  if (/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b|cargo\s+build\b|dotnet\s+build\b)/i.test(text)) return "Compilación";
}
function checkState(status: string, exit: unknown, stopped = false): string {
  if (status === "running" || status === "streaming") return "en curso";
  if (stopped || status === "error" || status === "timeout" || status === "killed") return "error/interrumpido";
  return typeof exit === "number" && Number.isFinite(exit) ? exit === 0 ? "correcto" : `error (${exit})` : "sin código de salida";
}
function checks(messages: readonly SessionMessageInfo[], shell: (id: string) => ShellInfo | undefined): QuickInfo["checks"] {
  const latest = new Map<string, { state: string; time: number }>();
  function add(command: unknown, status: string, exit: unknown, time: number, stopped = false) {
    const name = checkName(command);
    if (name && time >= (latest.get(name)?.time ?? -Infinity)) latest.set(name, { state: checkState(status, exit, stopped), time });
  }
  for (const message of messages) {
    if (message.type === "shell") add(message.command, message.status, message.exit, message.time.created);
    if (message.type !== "assistant") continue;
    for (const tool of message.content) {
      if (tool.type !== "tool" || !["shell", "bash"].includes(tool.name) || tool.state.status === "streaming") continue;
      const meta = tool.state.metadata;
      const knownShell = typeof meta?.shellID === "string" ? shell(meta.shellID) : undefined;
      add(tool.state.input.command, tool.state.status === "error" ? "error" : knownShell?.status ?? tool.state.status, knownShell?.exit ?? meta?.exit,
        tool.time.created, !!(meta?.timeout || meta?.killed || meta?.signal));
    }
  }
  return [...latest].map(([name, value]) => ({ name, state: value.state }));
}

function activity(last: SessionMessageAssistant | undefined, tools: Tool[], running: boolean, outcome?: SessionInfo["outcome"]): string {
  if (!running) return outcome === "failed" ? "Finalizó con error" : outcome === "interrupted" ? "Interrumpido" : outcome === "succeeded" ? "Terminado" : "En espera";
  if (last?.retry) return `Reintentando · intento ${last.retry.attempt}`;
  const active = tools.findLast(tool => tool.state.status === "running" || tool.state.status === "streaming");
  if (active) {
    const names: Record<string, string> = { read: "Leyendo archivos", glob: "Buscando archivos", grep: "Buscando texto", edit: "Editando archivos", write: "Escribiendo archivos", apply_patch: "Aplicando cambios", patch: "Aplicando cambios", shell: "Ejecutando comando", bash: "Ejecutando comando", task: "Trabajando con agentes", todowrite: "Actualizando tareas" };
    return names[active.name] ?? "Ejecutando herramienta";
  }
  if (last && !last.time.completed && last.time.firstToken !== undefined) return "Generando respuesta";
  return "Esperando al proveedor";
}

/** Only synchronous cache getters; no client, sync, invalidate, shell execution or generation. */
export function quickInfo(data: Data, sessionID: string, selected?: ModelRef): QuickInfo {
  const session = data.session.get(sessionID);
  const messages = visibleMessages(data.session.message.list(sessionID), session?.revert?.messageID);
  const assistants = messages.filter((message): message is SessionMessageAssistant => message.type === "assistant");
  const last = assistants.at(-1);
  const tools = assistants.flatMap(message => message.content.filter((item): item is Tool => item.type === "tool"));
  const running = data.session.status(sessionID) === "running";
  const current = last && (!session?.time.busy || last.time.created >= session.time.busy) ? last : undefined;
  const modelRef = running ? current?.model ?? session?.model ?? selected : selected ?? session?.model ?? last?.model;
  const model = data.location.model.list(session?.location)?.find(item => item.providerID === modelRef?.providerID && item.id === modelRef?.id);
  const provider = data.location.provider.list(session?.location)?.find(item => item.id === modelRef?.providerID);
  const childIDs = new Set(data.session.family(sessionID)); childIDs.delete(sessionID);
  // family() may include parents/siblings: restrict to actual descendants, including nested agents.
  const descendants = new Set([sessionID]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of childIDs) {
      const child = data.session.get(id);
      if (child?.parentID && descendants.has(child.parentID) && !descendants.has(id)) { descendants.add(id); changed = true; }
    }
  }
  const agents: QuickInfo["agents"] = [...descendants].filter(id => id !== sessionID).map(id => {
    const child = data.session.get(id)!;
    return { id, name: child.agent ?? "Agente", state: data.session.status(id) === "running" ? "activo" : child.outcome === "failed" ? "error" : child.outcome === "interrupted" ? "interrumpido" : child.outcome === "succeeded" ? "terminado" : "en espera" };
  });
  // Running jobs can identify children not yet cached; never fetch those sessions here.
  for (const job of data.job.list(sessionID)) {
    if (job.kind === "subagent" && !agents.some(item => item.id === job.childSessionID)) agents.push({ id: job.childSessionID, name: job.agent,
      state: job.status === "running" ? "activo" : job.status === "completed" ? "terminado" : job.status === "cancelled" ? "interrumpido" : "error" });
  }
  let permissions = 0, questions = 0;
  for (const id of descendants) {
    permissions += data.session.permission.list(id)?.length ?? 0;
    questions += data.session.form.list(id, data.session.get(id)?.location)?.length ?? 0;
  }
  const attention: string[] = [];
  if (permissions) attention.push(`${permissions} permiso${permissions === 1 ? "" : "s"} pendiente${permissions === 1 ? "" : "s"}`);
  if (questions) attention.push(`${questions} pregunta${questions === 1 ? "" : "s"} pendiente${questions === 1 ? "" : "s"}`);
  if (last?.error && (!session?.time.busy || last.time.created >= session.time.busy)) attention.push(last.error.status === 429 ? "Límite del proveedor alcanzado" : "Error del proveedor");
  const latestTool = tools.at(-1);
  if (latestTool?.state.status === "error" && (!session?.time.busy || latestTool.time.created >= session.time.busy)) attention.push("Error en la última herramienta");
  const files = new Set(assistants.flatMap(message => message.snapshot?.files ?? []));
  const state = permissions || questions ? "Esperando tu intervención" : activity(current, tools.filter(tool => !session?.time.busy || tool.time.created >= session.time.busy), running, session?.outcome);
  const location = endpointInfo(model, provider);
  return {
    model: model?.name ?? modelRef?.id ?? "Sin modelo seleccionado", provider: provider?.name ?? modelRef?.providerID ?? "Proveedor no disponible",
    endpoint: endpointLabel(model, provider), connection: location?.connection ?? "No disponible",
    server: location?.server ?? "No disponible", agent: (running ? current?.agent : undefined) ?? session?.agent ?? last?.agent ?? "Sin agente",
    activity: state, since: running ? session?.time.busy : undefined, running, attention, agents,
    steps: progress(tools), files: files.size, checks: checks(messages, id => data.shell.get(id)),
  };
}

export function elapsed(since: number | undefined, now: number): string {
  if (since === undefined) return "";
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
