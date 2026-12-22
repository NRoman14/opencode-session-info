import {test, expect} from "bun:test";
import {createTestRenderer} from "@opentui/core/testing";
import {render} from "@opentui/solid";
import {createSignal, For, Show} from "solid-js";
import type {Context} from "@opencode/plugin/tui/context";
import infoPlugin from "../tui.tsx";
import metricsPlugin from "../../chat-metrics/tui.tsx";
import compactPlugin from "../../compact-editor/tui.tsx";
import {activityFixture} from "./fixture.ts";

test("plugins independientes: Información conserva Context y restaura ruta; Métricas restaura el pie sin compactar",async()=>{
  const terminal=await createTestRenderer({width:120,height:30});
  const f=activityFixture();
  const [claims,setClaims]=createSignal<any[]>([]);
  const layers:any[]=[];
  const context={renderer:terminal.renderer,app:{version:"2.6.4"},data:f.data,
    client:new Proxy({}, {get(){throw new Error("No se permiten llamadas al cliente");}}),
    storage:new Proxy({}, {get(){throw new Error("No se modifican preferencias o plantillas");}}),
    theme:{text:{base:"#ffffff",muted:"#888888",feedback:{warning:{base:"#ffbb00"}}}},
    ui:{format:{path:(value:string)=>value},model:{current:()=>({modelID:"qwen",providerID:"ollama"})},
      slot:(claim:any)=>{setClaims(items=>[...items,claim]);return()=>setClaims(items=>items.filter(item=>item!==claim));}},
    keymap:{layer:(factory:any)=>layers.push(factory)},
  } as unknown as Context;
  let stopInfo:any,stopMetrics:any,stopCompact:any;
  const contribution=(path:string)=> <For each={claims().filter(item=>(item.prepend??item.append??item.replace)===path)}>{claim=>claim.render({sessionID:"root",mode:"normal",showDetails:true})}</For>;
  const settle=async()=>{await terminal.renderOnce();await terminal.renderOnce();await terminal.renderOnce();};
  try{
    await render(()=><box width="100%" height="100%" flexDirection="row">
      <box id="session-pane" flexGrow={1} minWidth={0}>
        <scrollbox flexGrow={1}><text>Chat</text></scrollbox>
        <box width="100%">
          <box border={["left"]}><box id="content" flexShrink={0} flexGrow={1} paddingTop={1}>
            <textarea id="editor" minHeight={1} placeholder="Mensaje" />
            <box id="metadata" flexDirection="row" paddingTop={1}><text>Build · Qwen Ollama</text></box>
          </box></box>
          <box height={1}><text>Sombra nativa</text></box>
          <box><Show when={claims().some(item=>item.replace==="prompt.footer")} fallback={<text>Pie nativo original</text>}>{contribution("prompt.footer")}</Show></box>
        </box>
      </box>
      <box id="native-sidebar" width={40} height="100%" padding={1}>
        <box><text>Título nativo</text></box>
        <scrollbox flexGrow={1} minHeight={0}>
          {contribution("sidebar.content")}
          <box id="native-context"><text>Context</text><text>100 tokens</text></box>
          <box><text>MCP original</text></box>
        </scrollbox>
        <box><box id="sidebar.footer.location"><text>Carpeta nativa original</text></box>{contribution("sidebar.footer")}</box>
      </box>
    </box>,terminal.renderer);
    await settle();
    const native=()=>terminal.renderer.root.findDescendantById("native-context")!;
    const folder=()=>terminal.renderer.root.findDescendantById("sidebar.footer.location")!;
    const metadata=()=>terminal.renderer.root.findDescendantById("metadata")!;
    expect(native().visible).toBe(true);expect(folder().visible).toBe(true);
    stopInfo=infoPlugin.setup(context);stopMetrics=metricsPlugin.setup(context);await settle();
    expect(native().visible).toBe(true);expect(folder().visible).toBe(false);
    expect(metadata().visible).toBe(true); // Métricas no activa el editor compacto.
    expect(terminal.renderer.root.findDescendantById("session-info-panel")).toBeDefined();expect(terminal.captureCharFrame()).toContain("Contexto: sin datos confirmados");
    await stopInfo();stopInfo=undefined;await settle();
    expect(native().visible).toBe(true);expect(folder().visible).toBe(true);
    expect(terminal.renderer.root.findDescendantById("session-info-panel")).toBeUndefined();expect(terminal.captureCharFrame()).toContain("Contexto: sin datos confirmados");
    stopMetrics();stopMetrics=undefined;await settle();
    expect(terminal.captureCharFrame()).toContain("Pie nativo original");expect(metadata().visible).toBe(true);
    stopCompact=compactPlugin.setup(context);await settle();expect(metadata().visible).toBe(false);
    stopCompact();stopCompact=undefined;await settle();expect(metadata().visible).toBe(true);
    expect(terminal.renderer.root.findDescendantById("native-sidebar")!.width).toBe(40);
    expect(f.calls.every(name=>/\.(get|list|status|family|cost|info)$/.test(name))).toBe(true);
  }finally{await stopInfo?.();stopMetrics?.();stopCompact?.();await terminal.dispose();}
});
