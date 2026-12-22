import { Plugin } from "@opencode/plugin/tui";
import type { BoxRenderable } from "@opentui/core";
import { createSignal, onCleanup } from "solid-js";
import { getPanelRegistry } from "../shared/panels/registry.ts";
import { createPathDialog } from "../shared/path-dialog.tsx";
import { Activity } from "./panel.tsx";
import { maskNativeInfo } from "./native-mask.ts";

export default Plugin.define({ id: "session-info", setup(context) {
  const registry = getPanelRegistry(context.renderer), path = createPathDialog(context);
  const [expanded, expand] = createSignal(false);
  const [revision, update] = createSignal(0);
  const stop = registry.subscribe(() => update(value => value + 1));
  let own: BoxRenderable | undefined, marker: BoxRenderable | undefined;
  let binding: ReturnType<typeof maskNativeInfo> | undefined;
  const restore = () => { binding?.restore(); binding = undefined; };
  const removeContent = context.ui.slot({ prepend: "sidebar.content", render: props => {
    onCleanup(() => { restore(); own = undefined; });
    const width = () => { revision(); const bounds = registry.available() ? registry.bounds("host.sidebar") : undefined; return bounds ? Math.max(1, bounds.width - 5) : undefined; };
    return <box ref={value => { own = value; }} width={width() ?? "100%"}>
      <Activity context={context} sessionID={props.sessionID} width={width()} expanded={expanded()}
        toggle={() => expand(value => !value)} openPath={path.open} />
    </box>;
  } });
  const removeMarker = context.ui.slot({ append: "sidebar.footer", render: () => {
    onCleanup(() => { restore(); marker = undefined; });
    return <box id="session-info-native-marker" position="absolute" width={0} height={0} ref={value => { marker = value; }} />;
  } });
  const frame = async () => {
    if (!own || !marker || own.isDestroyed || marker.isDestroyed) return;
    if (!binding?.applied) binding = maskNativeInfo(marker, own, context.app.version);
    binding.refresh();
  };
  context.renderer.setFrameCallback(frame);
  context.keymap.layer(() => ({mode:"global",commands:[{
    id:"personal.session-info.activity",title:"Desplegar/plegar información de actividad",group:"Información",palette:true,
    slash:{name:"actividad"},run:()=>{expand(value=>!value);},
  }]}));
  return async () => { context.renderer.removeFrameCallback(frame); restore(); removeContent(); removeMarker(); stop(); await path.dispose(); };
} });
