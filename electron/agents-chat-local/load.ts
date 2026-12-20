// The one way to load the real host (host.ts). The runtime modules import each other in a circle that only resolves when it is
// entered through mcp/client (entered through runtime/selection or runtime/detect first, selection.ts reads claude-code.ts
// before it is initialised: "Cannot access 'runClaudeCode' before initialization"). The window host has
// that module loaded long before the first friend is asked for; a background host or a test that starts here gets the same
// order from this function. Loaded on first use, so importing the Agents Chat bridge never changes the app's load order.
export async function loadFriendHost(): Promise<typeof import("./host")> {
  await import("../mcp/client");
  return import("./host");
}
