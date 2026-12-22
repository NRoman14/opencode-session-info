import type { Data } from "@opencode/plugin/tui/context";
import type { SessionMessageAssistant } from "@opencode/client";
import { visibleMessages } from "./session-data.ts";

export const number = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(1).replace(".", ",")}k` : String(Math.round(value));
/** Same confirmed token total as OpenCode 2.6.4; never sums the session's lifetime usage into its context. */
export function sessionMetrics(data: Data, sessionID: string) {
  const session = data.session.get(sessionID);
  const messages = visibleMessages(data.session.message.list(sessionID), session?.revert?.messageID);
  const assistants = messages.filter((item): item is SessionMessageAssistant => item.type === "assistant");
  const lastUsage = assistants.findLast(item => item.tokens && Object.values(item.tokens).length &&
    item.tokens.input + item.tokens.output + item.tokens.reasoning + item.tokens.cache.read + item.tokens.cache.write > 0);
  const tokens = lastUsage?.tokens;
  const total = tokens ? tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write : undefined;
  const model = lastUsage && data.location.model.list(session?.location)?.find(item => item.providerID === lastUsage.model.providerID && item.id === lastUsage.model.id);
  const limit = model?.limit?.context;
  const percent = total !== undefined && limit && limit > 0 ? Math.round(total / limit * 100) : undefined;
  const prompt = tokens ? tokens.input + tokens.cache.read + tokens.cache.write : 0;
  const cache = tokens && prompt > 0 ? Math.round(tokens.cache.read / prompt * 100) : undefined;
  const running = data.session.status(sessionID) === "running";
  // An idle marker ends a turn; metadata after it must not select an older user prompt.
  let end = messages.length;
  if (!running) {
    const idle = messages.findLastIndex(item => item.type === "idle");
    if (idle >= 0) end = idle;
  }
  let start = -1;
  const legacy = !messages.some(item => item.type === "idle");
  for (let i = end - 1; i >= 0; i--) {
    if (messages[i].type === "idle") break;
    if (messages[i].type === "user" || messages[i].type === "synthetic") { start = i; if (legacy) break; }
  }
  const steps = messages.slice(start + 1, end).filter((item): item is SessionMessageAssistant => item.type === "assistant");
  const last = steps.at(-1);
  let output = 0, duration = 0;
  let measured = steps.length > 0;
  for (const step of steps) {
    if (step.time.streamed === undefined || !step.tokens) { measured = false; break; }
    const count = step.tokens.output + step.tokens.reasoning;
    const reasoningChars = step.content.reduce((sum, part) => sum + (part.type === "reasoning" ? part.text.length : 0), 0);
    let origin = step.time.firstToken ?? step.time.created;
    if (reasoningChars < step.tokens.reasoning || count > Math.max(0, step.time.streamed - origin) / 1000 * 3000) origin = step.time.created;
    duration += Math.max(0, step.time.streamed - origin); output += count;
  }
  const rate = !running && measured && duration > 0 && output > 0 ? output / (duration / 1000) : undefined;
  const turnStart = start >= 0 ? messages[start].time.created : session?.time.busy ?? last?.time.created;
  const turnEnd = session?.time.idle ?? last?.time.completed;
  return { total, limit, percent, cache, tokens, cost: data.session.cost(sessionID), running, rate,
    since: running ? session?.time.busy : undefined,
    elapsed: !running && turnStart !== undefined && turnEnd !== undefined ? Math.max(0, turnEnd - turnStart) : undefined };
}

/** Text-only heuristic: 4 UTF-16 code units/token, rolling two seconds. Not provider telemetry. */
export function createRateEstimate() {
  let key = "", samples: Array<{ at: number; chars: number }> = [];
  return (id: string, chars: number, now: number): number | undefined => {
    if (key !== id || chars < (samples.at(-1)?.chars ?? 0) || now < (samples.at(-1)?.at ?? 0)) { key = id; samples = []; }
    samples.push({ at: now, chars });
    while (samples.length > 2 && samples[1].at <= now - 2000) samples.shift();
    const first = samples[0], ms = now - first.at, delta = chars - first.chars;
    return ms >= 500 && delta > 0 ? delta / 4 / (ms / 1000) : undefined;
  };
}

export function outputSample(data: Data, sessionID: string) {
  const session = data.session.get(sessionID);
  const messages = visibleMessages(data.session.message.list(sessionID), session?.revert?.messageID);
  const last = messages.findLast((item): item is SessionMessageAssistant => item.type === "assistant");
  if (!last || last.time.completed !== undefined || last.time.firstToken === undefined || last.retry ||
    session?.time.busy !== undefined && last.time.created < session.time.busy ||
    last.content.some(item => item.type === "tool" && item.state.status === "running")) return;
  return { id: `${sessionID}:${last.id}`, chars: last.content.reduce((sum, part) => sum + (part.type === "text" || part.type === "reasoning" ? part.text.length : 0), 0) };
}
