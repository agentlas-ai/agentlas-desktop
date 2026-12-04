#!/usr/bin/env node
"use strict";
// Measures, without any model call, the text one turn sends to the model: turn kind (Work chat, One orchestrator, One seat,
// Goal, graph node) x runtime (claude-code, codex, byok). The real compiled runMcpInvocation runs in a scratch HOME/store with
// two fake agents; the provider transport is replaced at the adapter entry (withHostNativeWriter for CLI runtimes, the byok
// runner) so the request is captured after every host wrapper, then laid out the way each adapter lays it out, and every MCP
// server in the run's config is asked for tools/list while the run is live. No real CLI is started (spawn guard below).
// The Goal row is the shaping call (judgeGoalShape with its model call captured) plus the Goal blocks' builders.
// Not counted: the CLIs' own built-in system prompt and tools. Tool schemas are an upper bound: Claude Code and Codex may keep
// MCP schemas behind their own tool search, and the byok host loop's lazy menu is not applied.
// Run after a build of dist/electron:  ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/measure-turn-input.cjs [out.json]
// MEASURE_DUMP=<file> also writes every captured request and its layout.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), cp = require("node:child_process");
const { randomUUID } = require("node:crypto");
const root = path.resolve(__dirname, "..");
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "measure-turn-")));
Object.assign(process.env, { HOME: home, AGENTLAS_STORE_PATH: path.join(home, "agentlas.sqlite"), AGENTLAS_DISABLE_RUNTIME_PROBES: "1",
  AGENTLAS_DISABLE_CLI_AUTO_UPDATE: "1", AGENTLAS_RUNTIME_DETECT_CACHE_MS: "0" });
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));
const BLOCKED = /(^|[\\/])(claude|codex|agy|antigravity|grok|kimi|cursor-agent|copilot|gemini|npx|npm)(\.cmd|\.exe)?$/;
for (const api of ["spawn", "spawnSync", "execFile", "execFileSync"]) {
  const real = cp[api];
  cp[api] = function (file, ...rest) { if (typeof file === "string" && BLOCKED.test(file)) throw Object.assign(new Error(`blocked ${file}`), { code: "ENOENT" }); return real.call(this, file, ...rest); };
}
const load = (name) => require(path.join(root, "dist", "electron", `${name}.js`));
const loadShared = (name) => require(path.join(root, "dist", "shared", `${name}.js`));

// ---- capture at the adapter entry ----------------------------------------------------------------------------
const captured = [];
const listTools = (server) => new Promise((resolve) => {
  if (!server.command) return resolve({ error: "remote" });
  const child = cp.spawn(server.command, server.args ?? [], { env: { ...process.env, ...(server.env ?? {}) }, stdio: ["pipe", "pipe", "ignore"] });
  let buf = "", out = {}; const timer = setTimeout(() => { child.kill(); resolve({ ...out, error: "timeout" }); }, 90_000);
  child.stdout.on("data", (chunk) => { buf += chunk; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1);
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id === 1) { out.instructions = msg.result?.instructions ?? ""; child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n" + JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n"); }
    if (msg.id === 2) { clearTimeout(timer); child.kill(); resolve({ ...out, tools: msg.result?.tools ?? [], error: msg.error?.message }); } } });
  child.on("error", (error) => { clearTimeout(timer); resolve({ error: error.message }); });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "measure", version: "1" } } }) + "\n");
});
let currentLabel = "";
const capture = (kind) => async (req) => {
  const entry = { label: currentLabel, kind, req: { ...req, signal: undefined, env: undefined, agentContext: undefined }, servers: {} };
  captured.push(entry);
  if (!req.judgmentOnly && req.mcpConfigPath) {
    const surface = load("mcp-tools/hephaestus-tool-surface");
    const config = JSON.parse(fs.readFileSync(req.mcpConfigPath, "utf8"));
    for (const [name, server] of Object.entries(config.mcpServers ?? {})) {
      const listed = await listTools(server);
      const visible = (listed.tools ?? []).filter((tool) => !surface.mcpToolSurfaceHides(req.mcpConfigPath, name, tool.name));
      entry.servers[name] = { listed: (listed.tools ?? []).length, visible: visible.length, error: listed.error,
        chars: JSON.stringify(visible.map(({ name: n, description, inputSchema }) => ({ name: n, description, inputSchema }))).length,
        instructions: (listed.instructions ?? "").length, names: visible.map((tool) => tool.name), raw: { tools: visible, instructions: listed.instructions ?? "" } };
    }
  }
  return { text: "ok", tokens: 3 };
};
load("runtime/native-writer-host").withHostNativeWriter = async (kind, req) => capture(kind)(req);
load("runtime/byok").runAnthropicByok = capture("byok");

load("runtime-paths").setUserDataDir(path.join(home, "user-data"));
const identity = load("install-identity");
identity.configureInstallIdentity(identity.resolveInstallIdentity({ packaged: false, qaUserDataDir: path.join(home, "user-data"), allowQaOverride: true }));
load("store/db").initStore();
const db = load("store/db").getDb();
const chats = load("store/chats");
const RUNTIMES = [
  { kind: "claude-code", backend: "anthropic", source: "claude", version: "2.1.0", active: false, model: "sonnet", availableModels: ["sonnet"] },
  { kind: "codex", backend: "openai", source: "codex", version: "0.163.0", active: false, model: "gpt-5", availableModels: ["gpt-5"] },
  { kind: "byok", backend: "anthropic", source: "byok", version: null, active: false, model: "claude-sonnet-4-5", availableModels: ["claude-sonnet-4-5"], credentialAccess: { status: "available" } },
];
load("runtime/detect").detectRuntimes = async () => JSON.parse(JSON.stringify(RUNTIMES));
load("system-agents/judgment").callConnectedModel = async () => null;
const client = load("mcp/client");
const runner = load("runtime/runner");
const { claimInvocationRunOwner, invocationRunOwners } = load("store/invocation-run-owners");
const AGENT_PROMPT = "You are a careful research assistant for a small online shop. Answer with sources, keep numbers exact, and say when you are unsure.";
// One fake agent per turn: the agent-context journal is keyed by the agent, so turns must not share one.
const seedAgent = (id) => db.prepare(`INSERT INTO installed_agents(id,slug,name,tagline,system_prompt,mcp_servers_json,trust_grade,installed_at,tone) VALUES(?,?,?,?,?,?,?,?,?)`)
  .run(id, id, id, "", AGENT_PROMPT, "[]", "verified", new Date().toISOString(), "neutral");

// ---- adapter layouts (the same exported functions each adapter calls) -----------------------------------------
const continuity = load("runtime/continuity");
const wrap = (req, kind) => runner.wrapSystemPrompt(req.systemPrompt, req.locale, req.permission, req.userPrompt, req.forceSurface, req.restrictedReadBoundary,
  req.untrustedNoTools, req.untrustedAllowedMcpTools, req.workforceRuntimeToolGrant, undefined, req.surfaceGate, kind,
  req.judgmentOnly ? "host-judgment" : undefined, undefined, req.systemPromptComposition, req.unattendedNoAsk, req.uiPresentationDecided);
const historyBlock = (req, kind) => req.history.length
  ? continuity.renderConversationContext(req.history, req.locale, continuity.cliHistoryContextTokens(kind, req.model)).block : "";
function layout(entry) {
  const { req, kind } = entry;
  const tc = req.turnContext?.trim() ?? "";
  if (kind === "claude-code") {
    const notices = load("runtime/mcp-outage").toolOutageGuidance(req.locale) + (req.permission === "write" ? `\n\n${load("runtime/claude-code").claudeWriteRunNotice()}` : "");
    return { system: wrap(req, kind), notices, turnContext: tc, history: historyBlock(req, kind), user: req.userPrompt };
  }
  if (kind === "codex") return { system: wrap(req, kind), notices: "", turnContext: tc, history: historyBlock(req, kind), user: req.userPrompt };
  // byok: the host loop sends the system text and the turn context framed in front of the owner's message (serving-prefix.ts).
  return { system: wrap(req, undefined), notices: "", turnContext: "", history: req.history.map((m) => m.text).join("\n"), user: req.userPrompt };
}

function measure(entry) {
  const parts = layout(entry);
  const agent = entry.req.systemPromptComposition?.parts?.find((p) => p.id === "main.system.host.agent-definition");
  const agentChars = agent ? agent.end - agent.start : entry.req.systemPrompt.length;
  const tools = Object.fromEntries(Object.entries(entry.servers).map(([name, s]) => [name, s.chars + s.instructions]));
  let builtin = 0;
  if (entry.kind === "byok" && !entry.req.judgmentOnly) builtin = JSON.stringify(loadShared("builtin-tools").builtinToolsAsOpenAi(entry.req.permission ?? "read", { canAskUser: true })).length;
  const sections = { "system.agentlas": parts.system.length - agentChars, "system.agent": agentChars, notices: parts.notices.length,
    turnContext: parts.turnContext.length, history: parts.history.length, user: parts.user.length,
    ...Object.fromEntries(Object.entries(tools).map(([k, v]) => [`tools.${k}`, v])), ...(builtin ? { "tools.builtin": builtin } : {}) };
  const total = Object.values(sections).reduce((a, b) => a + b, 0);
  // The same sentence or line (>= 40 chars) twice anywhere in one request: text channels, tool descriptions, server instructions.
  const sources = [["system", parts.system], ["notices", parts.notices], ["turnContext", parts.turnContext], ["history", parts.history], ["user", parts.user],
    ...Object.entries(entry.servers).flatMap(([k, s]) => [[`instructions:${k}`, s.raw.instructions], ...s.raw.tools.map((t) => [`tool:${k}/${t.name}`, t.description ?? ""])])];
  const seen = new Map();
  for (const [where, text] of sources) for (const piece of String(text).split(/(?<=[.;!?])\s+|\n+/)) {
    const p = piece.trim(); if (p.length >= 40) seen.set(p, [...(seen.get(p) ?? []), where]);
  }
  const duplicates = [...seen].filter(([, at]) => at.length > 1).map(([p, at]) => ({ chars: p.length, at, head: p.slice(0, 70) }));
  const blocks = parts.turnContext ? parts.turnContext.split(/\n{2,}/).map((b) => ({ chars: b.length, head: b.slice(0, 50) })) : [];
  return { label: entry.label, kind: entry.kind, judgment: Boolean(entry.req.judgmentOnly), sections, total, duplicates, turnContextBlocks: blocks,
    servers: Object.fromEntries(Object.entries(entry.servers).map(([k, s]) => [k, { listed: s.listed, visible: s.visible, chars: s.chars, instructions: s.instructions, error: s.error }])) };
}

// ---- the five turn kinds --------------------------------------------------------------------------------------
async function turn(label, kind, { surface = "work", chatKind, request = {}, executionContext, purpose, history = 3, setup } = {}) {
  const agentId = `measure-${label}-${kind}`;
  seedAgent(agentId);
  const chat = chats.createChat({ agentId, title: label, originSurface: surface, ...(chatKind ? { kind: chatKind } : {}) });
  chats.setChatWorkingFolder(chat.id, home);
  for (let i = 0; i < history; i++) { chats.appendChatMessage(chat.id, "user", `[${label}] Earlier question ${i}: what does item ${i} cost?`); chats.appendChatMessage(chat.id, "assistant", `Item ${i} costs ${i + 1}0 dollars (catalog, 2026-11).`); }
  if (setup) setup(chat);
  const runId = randomUUID(), sel = RUNTIMES.find((r) => r.kind === kind);
  const lease = claimInvocationRunOwner(chat.id, runId);
  currentLabel = label;
  try {
    await client.runMcpInvocation({ runId, chatId: chat.id, userPrompt: `[${label}] Compare the three items and recommend one in three bullets.`, locale: "en",
      taskIntent: "conversation", permissions: "write", runtimeSelection: { kind, backend: sel.backend, model: sel.model, longContext: false, inherit: false }, ...request },
      () => {}, new AbortController().signal, undefined, executionContext, undefined, purpose);
  } catch (error) { console.error(`[${label}/${kind}] ${error?.message}`); }
  finally { try { invocationRunOwners.release(lease); } catch {} }
}

(async () => {
  for (const kind of RUNTIMES.map((r) => r.kind)) {
    await turn("a.work-chat", kind);
    // The personal One conversation: Main's One context (persona + supervisor guidance, invocation/service.ts) rides on the request.
    const oneProfileContext = loadShared("one-profile-context-trim").joinOneContextParts([{ kind: "persona", text: load("one/persona").ONE_PERSONA_DIRECTIVE },
      { kind: "guidance", text: loadShared("one-supervisor-context").personalSupervisorGuidance("Hope") }]);
    await turn("b.one-orchestrator", kind, { surface: "one", request: { oneMode: true, onePermissionMode: "write", oneProfileContext },
      setup: (chat) => { new (load("one/supervisor-store").OneSupervisorStore)(db); db.prepare("INSERT INTO one_supervisor_conversations(one_id, chat_id) VALUES(?,?)").run(`one-${chat.id}`, chat.id); } });
    // A One teammate (org member) working a brief One handed it (one/team-dispatch.ts invocationService.start shape).
    await turn("c.one-seat", kind, { surface: "one", history: 0, purpose: "one-dispatch-brief",
      setup: (chat) => { const now = new Date().toISOString(); db.prepare("INSERT INTO one_org_members(id,agent_slug,installed_agent_id,source,added_at,updated_at) VALUES(?,?,?,?,?,?)").run(`m-${chat.id}`, chat.agentId, chat.agentId, "local", now, now); },
      request: { promptOrigin: "system", oneMode: true, onePermissionMode: "write", userPrompt: "Brief from One: compare the three items in the shared sheet and report the cheapest with its source." } });
    // A graph agent node runs in a hidden session chat (kind division) with the automation execution context (workflow/run-graph.ts).
    await turn("e.graph-node", kind, { chatKind: "division", history: 0, executionContext: { source: "automation", nodeId: "n1" },
      request: { userPrompt: "[node n1] Read the inputs below and write a three-line summary.\n[declared inputs]\nitems: A 10, B 20, C 30" } });
  }
  // d. Goal: the shaping call (no tools, judgment pool) and the Goal blocks a Goal turn carries.
  const shaping = load("long-run/goal-shaping");
  let shapeInput = null;
  const objective = "Grow the shop's weekly orders from 40 to 60 by 2027-01-31 without paid ads.";
  await shaping.judgeGoalShape({ objective, ownerText: objective, createdAt: new Date().toISOString(), selectionPolicy: null,
    callModel: async (input) => { shapeInput = input; return { text: null }; } });
  const goalBlocks = { "goal.shape.system": shaping.goalShapeSystemPrompt("en").length, "goal.shape.input": shapeInput ? String(shapeInput.input).length : 0,
    "goal.shape.schema": JSON.stringify(loadShared("goal-shape").GOAL_SHAPE_OUTPUT_SCHEMA).length,
    "goal.lifecycle.text": load("hephaestus/loop-engineering").goalCompletionProtocol("en").length,
    // With goal_wait/goal_complete listed a finite Goal gets no lifecycle text; an ongoing Goal keeps this one.
    "goal.lifecycle.typed.ongoing": (load("turn-tools/goal-signals").typedGoalLifecycleProtocol("ongoing") ?? "").length,
    "goal.wait": load("long-run/wait-emitter").goalWaitProtocol().length };
  const turns = captured.map(measure);
  const report = { measuredAt: new Date().toISOString(), turns, goalBlocks, shapeInputHasObjectiveTwice: shapeInput ? String(shapeInput.input).split(objective).length - 1 : null };
  const out = process.argv[2];
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1));
  if (process.env.MEASURE_DUMP) fs.writeFileSync(process.env.MEASURE_DUMP, JSON.stringify(captured.map((e) => ({ label: e.label, kind: e.kind, layout: layout(e), servers: e.servers, req: e.req })), null, 1));
  const tok = (n) => `${Math.round(n / 4)}-${Math.round(n / 3)}`;
  for (const t of turns) {
    console.log(`${t.label.padEnd(20)} ${t.kind.padEnd(11)} ${t.judgment ? "judgment" : "main    "} total ${String(t.total).padStart(7)} chars (~${tok(t.total)} tok)  ` +
      Object.entries(t.sections).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(" ") + (t.duplicates.length ? `  DUP ${JSON.stringify(t.duplicates)}` : ""));
  }
  console.log("goal blocks", JSON.stringify(goalBlocks), "objective copies in shaping input:", report.shapeInputHasObjectiveTwice);
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
