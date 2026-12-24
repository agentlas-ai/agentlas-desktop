// Browser 승인 서버 — agentlas-browser 런처(.mjs)가 되돌릴 수 없는 행동(전송/게시/결제/삭제)을
// 실행하기 전에 이 로컬 엔드포인트를 때려 사용자 승인을 받는다. webhook-server.ts 선례를 따라
// 127.0.0.1의 임의 포트에만 바인딩하고, 포트+토큰을 현재 앱 인스턴스의
// userData/browser/approval.json에 써서 런처가 찾게 한다. 설치본과 개발본이 같이 떠도
// 서로의 포트·DB·승인 창을 덮어쓰지 않는 인스턴스별 capability이다.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { browserRequestApproval } from "./connect";
import { BROWSER_SOCIAL_ENGAGE_ACTION, browserApprovalInfoPath } from "./approval-channel";
import { resolveBrowserApprovalAuthority } from "./approval-authority";
import { registerSlotLeaseSignal } from "../runtime/run-slot-lease";
import { logBrowserAction } from "../store/browser-vault";


function boundedEngageState(value: unknown): Record<string, string | boolean | null> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const out: Record<string, string | boolean | null> = { found: row.found === true };
  for (const key of ["pressed", "checked", "label", "inner", "text"]) {
    const item = row[key];
    out[key] = typeof item === "string" ? item.slice(0, 120) : null;
  }
  return out;
}

/**
 * The launcher's post-click state check for a one-click engagement. Bound to the run's chat
 * through the same opaque authority as approvals — a request without a live authority is refused,
 * so a stray process cannot manufacture an outward effect for a run.
 */
function recordSocialEngage(body: string, res: http.ServerResponse): void {
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(body) as Record<string, unknown>; } catch { res.writeHead(400).end("bad json"); return; }
  const authority = parsed && typeof parsed === "object" ? resolveBrowserApprovalAuthority(parsed.authority) : null;
  if (!authority) { res.writeHead(403).end(JSON.stringify({ ok: false, error: "browser_authority_unavailable" })); return; }
  authority.release?.();
  const intent = typeof parsed.intent === "string" ? parsed.intent.slice(0, 40) : "";
  if (!intent) { res.writeHead(400).end(JSON.stringify({ ok: false, error: "intent_required" })); return; }
  const verified = parsed.verified === true;
  try {
    logBrowserAction({
      site: typeof parsed.site === "string" ? parsed.site : null,
      action: BROWSER_SOCIAL_ENGAGE_ACTION,
      target: intent,
      result: verified ? "changed" : "unchanged",
      approval: "host-verified",
      meta: {
        schemaVersion: "agentlas.browser-social-engage.v1",
        chatId: authority.owner.chatId,
        sessionKey: authority.owner.sessionKey,
        surface: authority.owner.surface,
        intent,
        verified,
        before: boundedEngageState(parsed.before),
        after: boundedEngageState(parsed.after),
      },
    });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
  } catch (error) {
    res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ ok: false, error: String(error) }));
  }
}

let server: http.Server | null = null;
let boundPort = 0;
let token = "";

function readBody(req: http.IncomingMessage, maxBytes = 64 * 1024): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (c: Buffer) => {
      total += c.length;
      if (total <= maxBytes) chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

/** Constant-time bearer check (same rule as computer-use/control-server.ts). */
function bearerMatches(header: string | undefined, expected: string): boolean {
  const actual = Buffer.from(typeof header === "string" ? header : "");
  const wanted = Buffer.from(`Bearer ${expected}`);
  return Boolean(expected) && actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

export function startBrowserApprovalServer(): Promise<number> {
  if (server && boundPort) return Promise.resolve(boundPort);
  token = randomUUID();
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const isEffect = req.method === "POST" && (req.url ?? "") === "/effect";
      if (!isEffect && (req.method !== "POST" || !(req.url ?? "").startsWith("/approve"))) {
        res.writeHead(404).end("not found");
        return;
      }
      if (!bearerMatches(req.headers["authorization"], token)) {
        res.writeHead(401).end("unauthorized");
        return;
      }
      if (isEffect) {
        void readBody(req, 16 * 1024).then((body) => recordSocialEngage(body, res));
        return;
      }
      const controller = new AbortController();
      req.once("aborted", () => controller.abort());
      res.once("close", () => {
        if (!res.writableEnded) controller.abort();
      });
      void readBody(req).then(async (body) => {
        let parsed: { site?: string; actionType?: string; summary?: string; target?: string; authority?: string; exact?: string };
        try {
          parsed = JSON.parse(body);
        } catch {
          res.writeHead(400).end("bad json");
          return;
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          res.writeHead(400).end(JSON.stringify({ decision: "unavailable", error: "browser_approval_request_invalid" }));
          return;
        }
        let authority: ReturnType<typeof resolveBrowserApprovalAuthority> = null;
        let held = false;
        try {
          authority = resolveBrowserApprovalAuthority(parsed.authority);
          if (!authority) {
            res.writeHead(403).end(JSON.stringify({
              decision: typeof parsed.authority === "string" && parsed.authority ? "cancelled" : "unavailable",
              error: "browser_authority_unavailable",
            }));
            return;
          }
          // A publish in a session acting for a room-saved automation step publishes one checked, unpublished item
          // (one/graph-effect-items.ts). A refusal is typed and reaches the model as the tool's error; the click never runs.
          const admission = (require("../one/graph-effect-items") as typeof import("../one/graph-effect-items")).graphEffectPublishAdmission({
            chatId: authority.owner.chatId, actionType: parsed.actionType ?? "action", site: parsed.site ?? "",
          });
          if (admission.refused) {
            logBrowserAction({ site: parsed.site ?? null, action: parsed.actionType ?? "action", target: parsed.target, result: "blocked", approval: admission.code });
            res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ decision: "refused", code: admission.code, message: admission.message }));
            return;
          }
          const grantedAuthority = authority;
          const sheetSignal = AbortSignal.any([controller.signal, grantedAuthority.signal]);
          registerSlotLeaseSignal(sheetSignal, grantedAuthority.slotLease); // N0b: the sheet lets the minting turn's run slot go while the owner decides
          const decision = await browserRequestApproval({
            site: parsed.site ?? "",
            actionType: parsed.actionType ?? "action",
            summary: parsed.summary ?? "Approve browser action",
            target: parsed.target,
          }, {
            signal: sheetSignal,
            owner: grantedAuthority.owner,
            permission: grantedAuthority.permission,
            unattended: grantedAuthority.unattended,
            // The launcher names the very call (page, tool, arguments); a card for it may outlive the wait, never the run.
            ...(typeof parsed.exact === "string" && /^[a-f0-9]{64}$/.test(parsed.exact) ? { keep: {
              run: createHash("sha256").update(String(parsed.authority)).digest("hex"), exact: parsed.exact, signal: grantedAuthority.signal,
              retain: () => { held = true; return () => grantedAuthority.release?.(); } } } : {}),
          });
          if (controller.signal.aborted || res.destroyed) return;
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ decision }));
        } catch (err) {
          if (controller.signal.aborted || res.destroyed) return;
          res
            .writeHead(500, { "content-type": "application/json" })
            .end(JSON.stringify({ decision: "denied", error: String(err) }));
        } finally {
          if (!held) authority?.release?.();
        }
      });
    });

    srv.on("error", () => {
      server = null;
      boundPort = 0;
      resolve(0);
    });

    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      boundPort = typeof addr === "object" && addr ? addr.port : 0;
      server = srv;
      try {
        const infoPath = browserApprovalInfoPath();
        const infoDir = path.dirname(infoPath);
        fs.mkdirSync(infoDir, { recursive: true, mode: 0o700 });
        try { fs.chmodSync(infoDir, 0o700); } catch { /* best-effort */ }
        const temp = `${infoPath}.${process.pid}.${randomUUID()}.tmp`;
        fs.writeFileSync(temp, JSON.stringify({ port: boundPort, token }), { mode: 0o600 });
        try { fs.chmodSync(temp, 0o600); } catch { /* best-effort */ }
        fs.renameSync(temp, infoPath);
      } catch {
        /* best-effort */
      }
      resolve(boundPort);
    });
  });
}

export function stopBrowserApprovalServer(): void {
  if (server) {
    try {
      server.close();
    } catch {
      /* ignore */
    }
  }
  server = null;
  boundPort = 0;
  try {
    fs.rmSync(browserApprovalInfoPath(), { force: true });
  } catch {
    /* ignore */
  }
}
