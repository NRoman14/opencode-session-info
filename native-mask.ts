import type { Renderable } from "@opentui/core";

const contains = (root: Renderable, child: Renderable): boolean => root === child || root.getChildren().some(node => contains(node, child));
/** Scoped, reversible 2.6.4 presentation. No plugin directives or host preferences are changed. */
export function maskNativeInfo(marker: Renderable, own: Renderable, version: string) {
  const noop = { applied: false, refresh() {}, restore() {} };
  if (version !== "2.6.4") return noop;
  let root: Renderable | null = marker.parent;
  for (let depth = 0; depth < 9 && root; depth++, root = root.parent) {
    const children = root.getChildren();
    if (children.length !== 3 || !contains(children[2], marker) || !contains(children[1], own)) continue;
    const sidebar = root;
    const prior = new Map<Renderable, boolean>();
    let disposed = false;
    const hide = (node: Renderable) => { if (!prior.has(node)) prior.set(node, node.visible); node.visible = false; };
    const refresh = () => {
      if (disposed || sidebar.isDestroyed) return;
      for (const node of prior.keys()) if (node.isDestroyed) prior.delete(node);
      const visit = (node: Renderable) => {
        if (node === own || node.isDestroyed) return;
        if (node.id === "sidebar.footer.location") { hide(node); return; }
        const items = node.getChildren();
        for (const child of items) visit(child);
      };
      visit(sidebar);
    };
    refresh();
    return { applied: true, refresh, restore() { if (disposed) return; disposed = true;
      for (const [node, visible] of prior) if (!node.isDestroyed) node.visible = visible;
      prior.clear();
    } };
  }
  return noop;
}
