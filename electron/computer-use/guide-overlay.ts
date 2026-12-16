// Guide ink for computer use: `point`, `circle`, `arrow`, `highlight` and `clear`
// lines from `act` are drawn on a transparent, click-through window over the display the points are on. Nothing is pressed or typed:
// the person follows the marks. Points arrive already mapped to screen coordinates (control-server mapPoint from the measured capture).
// Electron is required on use: control-server (and so this file) is reachable from the daemon, which runs without Electron.
import type { BrowserWindow, Display } from "electron";
const electron = (): typeof import("electron") => require("electron") as typeof import("electron");

export type GuideShape =
  | { kind: "point"; x: number; y: number; label?: string }
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "arrow"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "highlight"; x: number; y: number; w: number; h: number }
  | { kind: "clear" };

let overlay: BrowserWindow | null = null;
let fadeTimer: NodeJS.Timeout | null = null;
const FADE_MS = 12_000;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}
svg{position:fixed;inset:0;width:100%;height:100%}
.ink{fill:none;stroke:#ff5a36;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 3px rgba(0,0,0,.45))}
.fill{fill:rgba(255,90,54,.16)}
.dot{fill:#ff5a36;stroke:#fff;stroke-width:3}
.label{font:600 15px -apple-system,system-ui,sans-serif;fill:#fff;paint-order:stroke;stroke:#ff5a36;stroke-width:6px}
</style></head><body><svg id="s"><defs><marker id="h" markerWidth="10" markerHeight="10" refX="6" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#ff5a36"/></marker></defs><g id="g"></g></svg>
<script>
const NS="http://www.w3.org/2000/svg";
function el(n,a){const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);return e;}
window.drawGuide=function(shapes){const g=document.getElementById("g");
for(const s of shapes){
 if(s.kind==="clear"){g.textContent="";continue;}
 if(s.kind==="point"){g.appendChild(el("circle",{cx:s.x,cy:s.y,r:9,class:"dot"}));if(s.label){const t=el("text",{x:s.x+16,y:s.y-12,class:"label"});t.textContent=s.label;g.appendChild(t);}}
 if(s.kind==="circle")g.appendChild(el("circle",{cx:s.x,cy:s.y,r:s.r,class:"ink"}));
 if(s.kind==="arrow")g.appendChild(el("line",{x1:s.x1,y1:s.y1,x2:s.x2,y2:s.y2,class:"ink","marker-end":"url(#h)"}));
 if(s.kind==="highlight"){g.appendChild(el("rect",{x:s.x,y:s.y,width:s.w,height:s.h,rx:8,class:"ink fill"}));}
}};
</script></body></html>`;

function displayFor(shapes: GuideShape[]): Display {
  const { screen } = electron();
  const first = shapes.find((shape) => shape.kind !== "clear") as Exclude<GuideShape, { kind: "clear" }> | undefined;
  const anchor = !first ? null : "x1" in first ? { x: first.x1, y: first.y1 } : { x: first.x, y: first.y };
  return anchor ? screen.getDisplayNearestPoint({ x: Math.round(anchor.x), y: Math.round(anchor.y) }) : screen.getPrimaryDisplay();
}

/** Draws the shapes (screen coordinates). The marks fade after a while; `clear` removes what is there. */
export async function drawGuide(shapes: GuideShape[]): Promise<void> {
  if (shapes.length === 0) return;
  const display = displayFor(shapes);
  const { x: ox, y: oy, width, height } = display.bounds;
  const local = shapes.map((shape): GuideShape => {
    switch (shape.kind) {
      case "point": return { ...shape, x: shape.x - ox, y: shape.y - oy };
      case "circle": return { ...shape, x: shape.x - ox, y: shape.y - oy };
      case "arrow": return { ...shape, x1: shape.x1 - ox, y1: shape.y1 - oy, x2: shape.x2 - ox, y2: shape.y2 - oy };
      case "highlight": return { ...shape, x: shape.x - ox, y: shape.y - oy };
      default: return shape;
    }
  });
  if (!overlay || overlay.isDestroyed()) {
    const { BrowserWindow } = electron();
    overlay = new BrowserWindow({
      x: ox, y: oy, width, height, transparent: true, frame: false, hasShadow: false, focusable: false, resizable: false, movable: false,
      skipTaskbar: true, alwaysOnTop: true, show: false, enableLargerThanScreen: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true },
    });
    overlay.setIgnoreMouseEvents(true);
    overlay.setAlwaysOnTop(true, "screen-saver");
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    overlay.setContentProtection(true); // the ink never shows up in the agent's own captures
    await overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`);
  } else {
    overlay.setBounds({ x: ox, y: oy, width, height });
  }
  await overlay.webContents.executeJavaScript(`window.drawGuide(${JSON.stringify(local)})`);
  overlay.showInactive();
  if (fadeTimer) clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => { if (overlay && !overlay.isDestroyed()) overlay.hide(); void overlay?.webContents.executeJavaScript("window.drawGuide([{kind:'clear'}])").catch(() => {}); }, FADE_MS);
}
