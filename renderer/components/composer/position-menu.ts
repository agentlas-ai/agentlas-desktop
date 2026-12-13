import { autoUpdate, computePosition, flip, offset, shift, size, type Placement } from "@floating-ui/dom";

/** Position from the actual button, including a chip portalled into a different toolbar.
 * Keep absolute menus in their pane and body portals in viewport coordinates. */
export function positionComposerMenu(trigger: HTMLElement, panel: HTMLElement, placement: Placement = "top") {
  let revision = 0;
  const strategy = panel.parentElement === document.body ? "fixed" : "absolute";
  const padding = 10;
  const update = async () => {
    const current = ++revision;
    const result = await computePosition(trigger, panel, {
      strategy, placement,
      middleware: [
        offset(8),
        flip({ padding, crossAxis: false }),
        shift({ padding }),
        size({ padding, apply({ availableHeight, availableWidth }) {
          if (current !== revision) return;
          panel.style.setProperty("--menu-space-y", Math.max(0, Math.floor(availableHeight)) + "px");
          panel.style.setProperty("--menu-space-x", Math.max(0, Math.floor(availableWidth)) + "px");
        } }),
      ],
    });
    if (current !== revision) return;
    panel.style.left = result.x + "px";
    panel.style.top = result.y + "px";
    if (panel.hasAttribute("data-start-project-menu")) {
      panel.dataset.startProjectMenu = result.placement.startsWith("top") ? "up" : "down";
    }
  };
  const stop = autoUpdate(trigger, panel, update);
  return () => { ++revision; stop(); };
}
