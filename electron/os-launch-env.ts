/**
 * The environment for a process that only asks the OS to open an app, a page or a settings pane (open, osascript, xdg-open,
 * gtk-launch, explorer.exe). macOS hands the caller's whole environment to the app it starts, so there it is empty and the
 * app gets the login session's own. Linux launchers need the display and session bus variables and Windows ones the system
 * folders, so those keep this process's environment, without the background service's Node mode: an Electron app started
 * with it runs as Node and opens no window. No Electron import: the service loads this too.
 */
export function osLauncherEnv(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (platform === "darwin") return {};
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== "ELECTRON_RUN_AS_NODE"));
}
