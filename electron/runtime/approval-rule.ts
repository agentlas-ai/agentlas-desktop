/*
 * The one approval rule (decision,; repairs). Pure: no imports, so every surface and every gate can load it.
 *
 * A card (chip) is asked for exactly three kinds of action, and only when the host can tell what the action is:
 *   money  - a payment or a transfer. ALWAYS asked, every time; the card has no "always allow" and no "for this task".
 *   delete - removing files, records, messages. Asked the first time in read and write modes; "always allow" is remembered for the
 *            project (a conversation without a project: that conversation) and the tool is not asked there again. Full access
 * does not ask it.
 *   send   - something leaving the machine for other people (mail, message, post, publish, upload). Same as delete.
 * Everything else is not asked, whatever the permission mode. The mode itself is never locked.
 *
 * What the host can read, in this order (one function, one table - classifyApprovalAction):
 *   1. where the tool comes from: a server the app itself registered (exact identity, never a name prefix) is coordination, not an
 *      action toward the outside world;
 *   2. the tool's name: money before delete before send, lookups (list / get / status / history ...) are never asked. Money is read by
 *      RULE, not by a list of reported names: a word for a money thing (funds, usdc, transaction, credits, bet, gift ...) or a money
 *      act (book, renew, upgrade ...) in a name that is not a lookup is a payment, and every non-lookup tool of a payment-only server is
 * one. Over-asking (a payment card for something harmless) is the safe side; missing is not. "Does not change anything"
 *      (`mutating: false`) is believed only when Main resolved the server (`catalogId`); a runtime's own label (an ACP kind read /
 *      search / fetch / think) never removes the card a name earns;
 *   3. for a tool whose name does not tell, what it says about itself (MCP tool annotations the host already holds from the
 *      server's tool list): destructiveHint -> delete, an explicit openWorldHint on a tool that states it writes -> send. Marks only
 *      ADD a card: a tool's own "read only" never takes away the card its name earns (a server cannot grant itself anything).
 * A tool with no mark and no telling name is not asked (three kinds of card only, no new blocker). A shell command line is read by
 * the program it runs (shellCommandDeletes, below: the delete card only;); a network call a CLI makes with its own tools is not
 * classified here: see docs/Agentlas2.0/evidence/d8/fact-table.md.
 * Three things are refused, not asked, in every mode (full access included; refusedInEveryMode, at the end of this file):
 *   - registering a job in an OS scheduler from a run (shellCommandRegistersScheduler). Agentlas owns scheduling (runtime-builtin-egress-policy.ts, category
 *     "schedule"): an app automation is listed, paused and deleted in the app, an OS job is none of that, and a card would let "allow" create exactly that
 *     invisible job;
 *   - ending an agent app the person is using, or one of its processes (shellCommandTouchesOwnerApp): it cuts every session that runs in it, and a run nobody
 *     attends would get no answer to a card;
 *   - starting such an app with the run's environment (same function): it would read the run's settings folders instead of the person's.
 */
export type ApprovalActionClass = "money" | "delete" | "send" | "other";

/** The MCP tool annotations the host reads (MCP specification, tool `annotations`). Only values the tool states explicitly count. */
export interface ApprovalToolAnnotations {
  readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean;
  /**
   * F3: "this call spends the person's money" as a DECLARATION of the tool's list, not a reading of its name (a server app's `web__request` that sends a keyed POST for a paid
   * video, a tool named `generate` that bills). Only the bridge of the connected apps of the server writes it, and only from the server's own `effects.costsMoney` column. It can only ADD
   * the money card (asked every time, in full access too): a server cannot grant itself anything with it.
   */
  costsMoneyHint?: boolean;
}

/** Claude Code's tools that run a shell command, each with it in `command`: the gate hooks and their matchers go by this one list. */
export const CLAUDE_SHELL_TOOLS: ReadonlySet<string> = new Set(["Bash", "PowerShell", "Monitor"]);

/** The hints a tool states as booleans in a server's tool list, or null when it states none. A missing hint is not a statement. */
export function approvalToolAnnotations(raw: unknown): ApprovalToolAnnotations | null {
  if (!raw || typeof raw !== "object") return null;
  const { readOnlyHint, destructiveHint, openWorldHint, costsMoneyHint } = raw as Record<string, unknown>;
  const marks: ApprovalToolAnnotations = {
    ...(costsMoneyHint === true ? { costsMoneyHint: true } : {}),
    ...(typeof readOnlyHint === "boolean" ? { readOnlyHint } : {}),
    ...(typeof destructiveHint === "boolean" ? { destructiveHint } : {}),
    ...(typeof openWorldHint === "boolean" ? { openWorldHint } : {}),
  };
  return Object.keys(marks).length > 0 ? marks : null;
}

export interface ApprovalActionAsk {
  tool: string;
  /** Main-only: the app operation this host-raised ask stands for (app.call / one_app_call run it). The operation's own act decides the class, never a server name. */
  hostOperation?: string;
  kind?: string;
  mutating?: boolean;
  /** The registry identity Main resolved for the server this call goes to (MCP proxy, in-process loop). Absent when only the name is known. */
  catalogId?: string | null;
  annotations?: ApprovalToolAnnotations | null;
  /** The shell command line a shell-tool ask stands for (codex command approval, the in-process `bash`, an ACP execute call), whole. Read by the approval rule alone (shellCommandDeletes). */
  command?: string;
}

/*
 * Servers the app itself registers (their catalog identity, which is also their config key: mcp-config.ts refuses an installed
 * server that takes one of these keys). Their tools are the owner's own team coordination and the host's own controls; the browser
 * has its own approval path (browser/connect.ts). Exact identities only: "agentlasx" or "hephaestus-fake" is somebody else's server.
 * Not here on purpose: `agentlas` (the web service: Hub upload, cloud agent delete), `hephaestus-network` (unpublish), `agent-mail`
 * (sends mail) - their tools are classified like anybody's.
 */
const HOST_OWN_SERVERS: ReadonlySet<string> = new Set([
  "one-team", "agentlas-turn", "agentlas-browser", "agentlas-ui", "agentlas-time", "workspace-preview", "cua-driver",
]);

/* ── The name table ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

// A word that is the action itself wherever it stands in the name.
const MONEY_VERB = new Set(["pay", "buy", "sell", "purchase", "withdraw", "donate", "remit", "subscribe"]);
// A word that names a money thing; a lookup of it ("payments_list", "refund_policy") is not a payment.
const MONEY_NOUN = new Set([
  "payment", "transfer", "wire", "remittance", "withdrawal", "deposit", "charge", "donation", "payout", "refund", "money",
  "subscription", "invoice", "trade", "swap", "budget", "checkout",
  // What money is made of, wherever it stands in the name (defect 1): the rule is "a money thing + not a lookup", not a list
  // of the names somebody has already reported. "send_funds", "send_usdc" and "place_bet" are payments, not "sending out".
  "funds", "fund", "credit", "credits", "debit", "debits", "billing", "bill", "bills", "transaction", "transactions", "tx", "wallet",
  "wallets", "usd", "usdc", "usdt", "btc", "eth", "bitcoin", "ethereum", "crypto", "coin", "coins", "bet", "bets", "wager", "wagers",
  "stake", "staking", "bid", "bids", "gift", "gifts", "giftcard", "payin", "payroll", "salary", "spend", "spending", "booking", "bookings",
  "settlement", "topup", "tip", "tips",
]);
/** A money act when it is the FIRST word of the name ("book_flight", "tip", "renew", "upgrade_account", "mint_nft"); elsewhere it is an ordinary word ("get_book"). */
const MONEY_FIRST = new Set([
  "book", "topup", "renew", "redeem", "settle", "upgrade", "downgrade", "recharge", "lend", "borrow", "sponsor", "mint",
]);
// A money object that is money only together with an act that changes it ("change_plan", "add_seats", "extend_license", "issue_card"):
// "create_plan" / "update_plan" (a project plan) and "create_card" (a board card) are not.
const PLAN_NOUN = new Set(["plan", "plans", "license", "licence", "tier", "seat", "seats", "membership"]);
const PLAN_ACT = new Set(["upgrade", "downgrade", "change", "switch", "renew", "extend", "cancel", "subscribe", "buy", "select", "add"]);
const CARD_NOUN = new Set(["card", "cards"]);
const CARD_ACT = new Set(["add", "issue", "authorize", "authorise", "charge", "capture", "tokenize"]);
// A token / NFT is a thing that is sent, minted or signed away ("send_token", "sign_nft"); "refresh_token" is not.
const ASSET_NOUN = new Set(["token", "tokens", "nft", "nfts"]);
const ASSET_ACT = new Set(["send", "mint", "burn", "bridge", "sign", "approve", "claim", "airdrop", "sell", "buy"]);
// An order is a purchase when it is placed, cancelled or is the whole name ("order_food"); "set_sort_order" is not.
const ORDER_ACT = new Set(["place", "create", "new", "make", "submit", "confirm", "cancel", "finalize", "capture", "add", "open", "insert", "write", "compose", "complete", "draft"]);
/** Servers whose whole business is moving money (their plain config key): every tool of one that is not a lookup is a money act. A marker that only ADDS a card. */
const PAYMENT_SERVERS: ReadonlySet<string> = new Set([
  "stripe", "paypal", "square", "plaid", "wise", "venmo", "cashapp", "toss", "tosspayments", "kakaopay", "naverpay", "payco", "coinbase",
  "binance", "upbit", "bithumb", "coinone", "kraken", "razorpay", "adyen", "braintree", "paddle", "lemonsqueezy", "mollie", "alpaca",
  "ibkr", "robinhood", "kis", "bank", "banking", "payment", "payments", "pay", "wallet", "crypto", "brokerage", "trading",
]);
const DELETE_VERB = new Set([
  "delete", "destroy", "erase", "purge", "unlink", "rmdir", "wipe", "truncate", "rm", "rimraf", "remove", "drop", "revoke",
  "terminate", "prune", "cleanup", "clear", "unpublish",
]);
const DELETE_NOUN = new Set(["trash"]);
// "format" erases only a disk ("format_disk"); "format_date" does not.
const FORMAT_NOUN = new Set(["disk", "drive", "volume", "partition", "device"]);
const SEND_VERB = new Set([
  "send", "publish", "tweet", "forward", "broadcast", "submit", "dispatch", "deliver", "notify", "invite", "deploy", "push",
]);
const SEND_NOUN = new Set(["post", "reply", "share", "upload", "public", "webhook", "webhooks"]);
// An HTTP request leaves the machine ("http_request"); "request_access" is its own exact entry below.
const HTTP_NOUN = new Set(["http", "https"]);
// Things that go to other people: sending only together with a making verb ("create_issue") or as the whole name ("sms").
const SEND_OBJECT = new Set(["message", "email", "mail", "sms", "comment", "issue", "gist", "dm"]);
const MAKING = new Set(["create", "add", "new", "write", "make", "insert", "open", "compose", "place", "capture", "confirm", "finalize"]);
/** A name that starts with one of these reads. */
const LOOKUP_FIRST = new Set([
  "get", "list", "read", "search", "find", "fetch", "view", "show", "count", "check", "describe", "query", "preview",
  "lookup", "retrieve", "calculate", "calc", "compute", "estimate", "export", "validate", "verify", "compare", "analyze", "inspect",
]);
/** A name that ends with one of these is about the thing, not the act ("payment_status", "transfer_history", "post_stats"). */
const LOOKUP_LAST = new Set([
  ...LOOKUP_FIRST, "status", "history", "stats", "statistics", "info", "log", "logs", "report", "summary", "policy", "funnel", "metadata",
  "details", "price", "balance", "quote", "performance", "overview", "breakdown", "rate", "rates", "forecast", "fees", "fee", "limits",
  "limit", "total", "totals", "balances", "holdings", "available", "options", "methods", "types", "id", "ids", "transactions", "schedule", "schedules",
]);
/** An object that makes the act harmless or not about money at all ("purge_cache", "transfer_learning_run", "buy_item_simulation"). */
const HARMLESS = new Set(["cache", "simulation", "simulate", "learning", "density", "structure", "answer", "mock", "sandbox", "dryrun"]);
/** Of those, the words that only say "pretend": they never take a money card away (money is asked everywhere, every time; asking too much beats missing a payment). */
const PRETEND = new Set(["simulation", "simulate", "mock", "sandbox", "dryrun"]);
const JOINING = new Set(["and", "then", "plus"]);
// "transfer_ownership" hands a file to somebody else: a share, not a payment.
const HANDING_OVER = new Set(["ownership"]);
// A pull request goes to other people when it is made or merged ("create_pull_request", "merge_pull_request").
const PULL = new Set(["pull"]);
const REQUEST = new Set(["request"]);
const MERGING = new Set(["merge"]);
/** What a run-together name is made of besides the action word ("paynow", "deletefile", "sendemail", "batchdelete", "autopay"). */
const GLUE = new Set([
  "now", "file", "files", "message", "messages", "email", "mail", "all", "batch", "bulk", "auto", "re", "pre", "item", "items",
  "user", "data", "sms", "money", "funds", "order", "make", "do",
]);
const ACTION_WORDS: readonly string[] = [...MONEY_VERB, ...MONEY_NOUN, ...MONEY_FIRST, ...DELETE_VERB, ...DELETE_NOUN, ...SEND_VERB, ...SEND_NOUN]
  .filter((word) => word.length >= 3).sort((a, b) => b.length - a.length);
const ACTION_WORD_SET: ReadonlySet<string> = new Set(ACTION_WORDS);

/** Korean tool names carry no separable words: the action is a part of the name (the same table, as name parts). Money first. */
const KOREAN: ReadonlyArray<readonly [ApprovalActionClass, readonly string[]]> = [
  ["money", ["결제", "송금", "이체", "환불", "구독", "주문", "매수", "매도", "출금", "구매", "납부", "기부", "충전", "청구"]],
  ["delete", ["삭제", "지우", "제거", "휴지통", "폐기", "비우"]],
  ["send", ["보내", "전송", "발송", "게시", "올리", "업로드", "공유", "배포", "초대", "답장", "전달"]],
];
const KOREAN_LOOKUP: readonly string[] = ["조회", "목록", "내역", "검색", "보기", "확인", "상태", "통계"];

/*
 * Tools whose name alone does not say what they do, by the family of the server (its plain key) and the exact tool name. These are
 * the real names of the built-in and common connectors (table): a Gmail "modify" moves mail to the trash, a Drive "update"
 * turns sharing on, a Calendar "insert" mails invitations.
 */
const FAMILY_TOOLS: Readonly<Record<string, Readonly<Record<string, ApprovalActionClass>>>> = {
  gmail: { modify: "delete", create_filter: "send", update_message_labels: "delete" },
  drive: { update: "send", create_permission: "send", permissions_create: "send", request_access: "send" },
  calendar: { insert: "send", create_event: "send", events_insert: "send", cancel_event: "delete" },
  notion: { archive_page: "delete", create_page: "send" },
  twilio: { make_call: "send" },
  http: { request: "send" },
  webhook: { trigger: "send" },
  s3: { put_object: "send" },
  venmo: { request: "money" },
};
/** The same for connectors whose server key is an opaque id (a hosted connector): the tool name alone, exact. */
const EXACT_TOOLS: Readonly<Record<string, ApprovalActionClass>> = {
  update_message_labels: "delete", request_access: "send", remoteconfig_update_template: "send",
  send_code_to_figma: "other", weave_upload_asset: "other", create_upload_link: "other",
};

/** `mcp__<server>__<tool>` split at the first separator after the server key; null for a name that is not an MCP tool. */
export function approvalToolParts(tool: string): { server: string; name: string } | null {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool.trim());
  return mcp ? { server: mcp[1]!, name: mcp[2]! } : null;
}

const baseOf = (word: string, set: ReadonlySet<string>): string | null => {
  if (set.has(word)) return word;
  // sends / sending / sender, deletes / deleting, charges ... Not "-ed": "deleted_items" describes a state, it is not the act.
  for (const suffix of ["es", "s", "ing", "er", "r"]) {
    if (!word.endsWith(suffix) || word.length - suffix.length < 3) continue;
    const stem = word.slice(0, -suffix.length);
    if (set.has(stem)) return stem;
    if (suffix === "ing" && set.has(`${stem}e`)) return `${stem}e`;
  }
  return null;
};

/** A run-together word taken apart when what is left besides a known action word is a known filler or another known word ("paynow" -> pay + now, "payinvoice" -> pay + invoice). */
function unglue(word: string): string[] {
  if (word.length < 5 || ACTION_WORD_SET.has(word)) return [word];
  for (const action of ACTION_WORDS) {
    if (word.length <= action.length) continue;
    const rest = word.slice(action.length), lead = word.slice(0, -action.length);
    if (word.startsWith(action) && (GLUE.has(rest) || ACTION_WORD_SET.has(rest))) return [action, rest];
    if (word.endsWith(action) && (GLUE.has(lead) || ACTION_WORD_SET.has(lead))) return [lead, action];
  }
  return [word];
}

/** Words of a tool name: the MCP server prefix is dropped, camelCase and separators split, lower-cased, run-together words taken apart. */
export function approvalToolWords(tool: string): string[] {
  const name = approvalToolParts(tool)?.name ?? tool;
  const raw = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const words: string[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    // "check_out" is a checkout, not a check.
    if (raw[index] === "check" && raw[index + 1] === "out") { words.push("checkout"); index += 1; continue; }
    // "top_up" is a top-up of a balance.
    if (raw[index] === "top" && raw[index + 1] === "up") { words.push("topup"); index += 1; continue; }
    words.push(...unglue(raw[index]!));
  }
  return words;
}

function classifyByName(tool: string, serverKey: string | null): ApprovalActionClass {
  const parts = approvalToolParts(tool);
  const name = (parts?.name ?? tool).toLowerCase();
  if (parts) {
    const family = FAMILY_TOOLS[parts.server.toLowerCase()]?.[name];
    if (family) return family;
  }
  if (Object.prototype.hasOwnProperty.call(EXACT_TOOLS, name)) return EXACT_TOOLS[name]!;
  if (KOREAN_LOOKUP.some((part) => name.includes(part))) return "other";
  for (const [action, parts] of KOREAN) if (parts.some((part) => name.includes(part))) return action;
  const words = approvalToolWords(tool);
  if (words.length === 0) return "other";
  const first = words[0]!, last = words[words.length - 1]!;
  const has = (set: ReadonlySet<string>) => words.some((word) => baseOf(word, set) !== null);
  const verbLast = baseOf(last, MONEY_VERB) ?? baseOf(last, DELETE_VERB) ?? baseOf(last, SEND_VERB);
  const verbFirst = baseOf(first, MONEY_VERB) ?? baseOf(first, DELETE_VERB) ?? baseOf(first, SEND_VERB) ?? (MONEY_FIRST.has(first) ? first : null);
  const joined = words.findIndex((word) => JOINING.has(word));
  // Is the whole name a lookup? It ends with what it reports, or it starts with a reading verb and nothing later turns it into an act.
  const moneyNamed = has(MONEY_VERB) || has(MONEY_NOUN) || MONEY_FIRST.has(first)
    || words.some((word) => PLAN_NOUN.has(word)) && words.some((word) => PLAN_ACT.has(word))
    || words.some((word) => CARD_NOUN.has(word)) && words.some((word) => CARD_ACT.has(word))
    || words.some((word) => ASSET_NOUN.has(word)) && words.some((word) => ASSET_ACT.has(word));
  const lookup = words.some((word) => HARMLESS.has(word) && !(PRETEND.has(word) && moneyNamed))
    // "payment_status" and "delete_log_search" report; "send_report" and "delete_history" act (the act comes first, the thing last).
    || (words.length > 1 && LOOKUP_LAST.has(last) && !verbLast && !(verbFirst && !LOOKUP_FIRST.has(last)))
    || (LOOKUP_FIRST.has(first) && words.length > 1 && !verbLast && joined < 0);
  if (lookup) return "other";
  const making = words.some((word) => MAKING.has(word));
  // A server that only moves money: whatever it is asked to do that is not a lookup is a money act (it can only add a card).
  if (serverKey !== null && PAYMENT_SERVERS.has(serverKey)) return words.some((word) => HANDING_OVER.has(word)) ? "send" : "money";
  // money > delete > send: "send_money" is a transfer, "refund_and_delete" is a refund.
  const named = (set: ReadonlySet<string>) => words.some((word) => set.has(word));
  if (has(MONEY_VERB) || has(MONEY_NOUN) || MONEY_FIRST.has(first)
    || (named(PLAN_NOUN) && named(PLAN_ACT)) || (named(CARD_NOUN) && named(CARD_ACT)) || (named(ASSET_NOUN) && named(ASSET_ACT))) {
    if (words.some((word) => HANDING_OVER.has(word))) return "send";
    return "money";
  }
  // An order is a purchase when it is placed or cancelled ("place_order", "cancel_order", "order_food", "order"); "set_sort_order" and "order_by" are not.
  if (words.some((word) => word === "order" || word === "orders")
    && (words.some((word) => ORDER_ACT.has(word)) || words.length === 1 || (first === "order" && words[1] !== "by"))) return "money";
  if (has(DELETE_VERB) || has(DELETE_NOUN) || (named(new Set(["format"])) && named(FORMAT_NOUN))) return "delete";
  if (named(HTTP_NOUN) && words.some((word) => word === "request" || word === "put" || word === "patch")) return "send";
  if (has(SEND_VERB)) return "send";
  // "posts" is a list of posts; "post" is the act.
  if (words.some((word) => SEND_NOUN.has(word))) return "send";
  if (words.some((word) => SEND_OBJECT.has(word)) && (making || words.length === 1)) return "send";
  if (words.some((word) => PULL.has(word)) && words.some((word) => REQUEST.has(word)) && (making || words.some((word) => MERGING.has(word)))) return "send";
  return "other";
}

/* ── what an app operation DOES ──────────────────────────────────────────────────────────────────────────────────────
 * harness_call app.call and one_app_call run any of the app's operations through a host-own server, whose tool name ("harness_call") says nothing
 * about the act. The host raises the card itself before it runs the operation (harness/app-call-approval.ts) and this reads the act from the
 * operation's own name: its first word is the verb ("removeMember", "forgetEntry", "send", "publishPublic"). A lookup is never asked. */
const HOST_OPERATION_DELETE = new Set(["delete", "remove", "uninstall", "forget", "discard", "dissolve", "purge", "wipe", "erase", "destroy", "trash", "revoke", "unpublish", "clear", "prune", "drop", "terminate"]);
// "submit" sends out only as the first word of a longer name ("submitBugReport"); the bare "submit" of an in-app form does not. "withdraw" is not money here
// ("toolchains.withdrawAsset" takes a published Toolchain back); no allowed operation moves money (policy.ts keeps them with the owner), so the set is the plain money verbs.
const HOST_OPERATION_SEND = new Set(["send", "publish", "post", "invite", "share", "upload", "forward", "reply", "broadcast", "deploy", "push"]);
const HOST_OPERATION_MONEY = new Set(["purchase", "pay", "buy", "subscribe", "refund", "topup", "charge", "checkout"]);
const HOST_OPERATION_LOOKUP_LAST = new Set(["preview", "status", "state", "list", "get", "history", "summary", "stats", "count", "counts", "info"]);
const camelWords = (segment: string): string[] => segment.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** The class of an app operation by its own name ("agent.uninstall" delete, "agentMail.send" send, "agentLeases.purchase" money, "chats.get" other). */
export function classifyHostOperation(operation: string): ApprovalActionClass {
  const segment = operation.slice(operation.lastIndexOf(".") + 1);
  const words = camelWords(segment);
  if (words.length === 0) return "other";
  const first = words[0]!, last = words[words.length - 1]!;
  // "uninstallPreview", "removePreview": what would happen, not the act.
  if (words.length > 1 && HOST_OPERATION_LOOKUP_LAST.has(last)) return "other";
  if (HOST_OPERATION_MONEY.has(first)) return "money";
  if (HOST_OPERATION_DELETE.has(first)) return "delete";
  if (HOST_OPERATION_SEND.has(first) || (first === "submit" && words.length > 1)) return "send";
  return "other";
}

export function classifyApprovalAction(ask: ApprovalActionAsk): ApprovalActionClass {
  if (typeof ask.hostOperation === "string" && ask.hostOperation) return classifyHostOperation(ask.hostOperation);
  // "Does not change anything" is believed only from the host itself: Main resolved the server (a registry identity) and judged the
  // call a read. A runtime's own label (an ACP tool kind read / search / fetch / think, a codex call with no identity) is not that:
  // the name still counts, so a label can never take away the card the name earns (defect 3; the same rule as the marks).
  if (ask.mutating === false && typeof ask.catalogId === "string") return "other";
  const parts = approvalToolParts(ask.tool);
  // 1. Where it comes from. A known registry identity decides; without one the exact server key in the name does.
  const origin = ask.catalogId ?? parts?.server ?? null;
  if (origin !== null && HOST_OWN_SERVERS.has(origin)) return "other";
  // A shell command line is read by what it runs (its program), not by the tool's name: "bash" says nothing about the act.
  // A payment named by the tool keeps its rank (money before delete).
  if (typeof ask.command === "string" && ask.command && shellCommandDeletes(ask.command)
    && (/\s/.test(ask.tool.trim()) || classifyByName(ask.tool, ask.catalogId ?? approvalToolParts(ask.tool)?.server?.toLowerCase() ?? null) !== "money")) return "delete";
  // A tool "name" with spaces is a sentence an ACP CLI wrote as the call's title ("Fetching post data"): only the ACP kind is trusted there.
  if (/\s/.test(ask.tool.trim())) return ask.kind === "delete" ? "delete" : "other";
  // 2. The name: money before delete before send. What the name earns stands: a server's own "read only" never takes a card away
  // (a tool's own marks are not a grant - the same rule as the read boundary, mcp-tools proxy-server.ts mcpToolIsMutating).
  const named = classifyByName(ask.tool, ask.catalogId ?? parts?.server?.toLowerCase() ?? null);
  if (named !== "other") return named;
  if (ask.kind === "delete") return "delete";
  // 3. What the tool says about itself, for a tool whose name does not tell: marks can only ADD a card.
  const marks = ask.annotations;
  // A declared cost is money whatever else the tool says about itself (it only adds the card; a read-only mark beside it does not take it away).
  if (marks && marks.costsMoneyHint === true) return "money";
  if (marks && marks.readOnlyHint !== true) {
    // The app's own file server works inside the run's folder: overwriting a file there is editing, like the built-in edit tool.
    if (marks.destructiveHint === true && ask.catalogId !== "filesystem") return "delete";
    // "Reaches outside" counts only for a tool that also states it writes (readOnlyHint false, or any destructiveHint, which the
    // specification defines for writers only): a search tool that says openWorld and nothing else is not a send.
    if (marks.openWorldHint === true && (marks.readOnlyHint === false || typeof marks.destructiveHint === "boolean")) return "send";
  }
  return "other";
}

/* ── what a shell command line DOES (defect 7) ────────────────────────────────────────────────────────────────────────────────
 * A shell tool's name ("bash") says nothing about the act, and the executors give no "this deletes" mark for a command (codex marks a patch,
 * ACP marks a tool kind). So the host reads the command LINE as a shell does: it splits it at the unquoted separators, takes each simple command's
 * program (after env assignments, redirections and wrappers such as sudo / env / xargs), looks inside `sh -c '...'` / `cmd /c ...`, `$( )` and
 * backticks, and asks whether that PROGRAM is one that removes files. The program is an exact name (basename, lower case), never a substring of
 * the text: `echo "rm -rf"`, `grep rm file` and `git commit -m rm` are not deletes. Pure; no imports. Over-asking is the safe side (asks the
 * first time and remembers per project); a delete written inside a script the model wrote to a file, or `python -c`, is not visible here. */
const SHELL_DELETE_PROGRAMS = new Set([
  "rm", "rmdir", "unlink", "shred", "srm", "trash", "trash-put", "trash-cli", "rimraf",
  // Windows: cmd and PowerShell (`rm` / `ri` / `del` are PowerShell aliases of Remove-Item).
  "del", "erase", "rd", "ri", "remove-item",
]);
const SHELL_WRAPPERS = new Set(["sudo", "doas", "env", "command", "builtin", "nohup", "exec", "time", "nice", "ionice", "setsid", "caffeinate", "xargs", "stdbuf", "timeout", "chronic"]);
const SHELL_INTERPRETERS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "ash"]);
const SHELL_SEPARATORS = new Set([";", "&&", "||", "|", "&", "\n", "(", ")", "{", "}"]);

/** Words of one command line, with the unquoted separators as their own words. A quoted word loses its quotes; an escaped character stays as itself. */
function shellWords(line: string): string[] {
  const out: string[] = [];
  let word = "", has = false, quote: "" | "'" | '"' = "";
  const flush = () => { if (has) out.push(word); word = ""; has = false; };
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote === "'") { if (ch === "'") quote = ""; else word += ch; continue; }
    if (quote === '"') {
      if (ch === '"') quote = "";
      else if (ch === "\\" && i + 1 < line.length) { i += 1; word += line[i]; }
      else word += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; has = true; continue; }
    if (ch === "\\" && i + 1 < line.length) { i += 1; word += line[i]; has = true; continue; }
    if (ch === " " || ch === "\t" || ch === "\r") { flush(); continue; }
    if (ch === "\n" || ch === ";" || ch === "(" || ch === ")" || ch === "{" || ch === "}") { flush(); out.push(ch); continue; }
    if (ch === "&" || ch === "|") {
      flush();
      if (line[i + 1] === ch) { out.push(ch + ch); i += 1; } else out.push(ch);
      continue;
    }
    word += ch; has = true;
  }
  flush();
  return out;
}

const baseProgram = (word: string): string => (word.split(/[\\/]/).pop() ?? word).toLowerCase();

function simpleCommandDeletes(words: string[], depth: number): boolean {
  let i = 0;
  // Leading env assignments, redirections and wrappers (with their own flags / assignments) do not change the program.
  while (i < words.length) {
    const w = words[i]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || /^\d*[<>]/.test(w)) { i += 1; continue; }
    if (SHELL_WRAPPERS.has(baseProgram(w))) {
      i += 1;
      while (i < words.length && (words[i]!.startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!) || /^\d+(\.\d+)?[smhd]?$/.test(words[i]!))) i += 1;
      continue;
    }
    break;
  }
  const head = words[i];
  if (!head) return false;
  const program = baseProgram(head);
  const rest = words.slice(i + 1);
  if (SHELL_DELETE_PROGRAMS.has(program)) return true;
  if (program === "git") {
    // `git -C <dir> rm a`, `git -c k=v clean -f`: the global options that take a value are skipped with it.
    let sub: string | undefined;
    for (let k = 0; k < rest.length; k += 1) {
      const word = rest[k]!;
      if (word === "-C" || word === "-c" || word === "--git-dir" || word === "--work-tree" || word === "--namespace") { k += 1; continue; }
      if (word.startsWith("-")) continue;
      sub = word; break;
    }
    return sub === "clean" || sub === "rm";
  }
  if (program === "find" || program === "gfind") {
    if (rest.includes("-delete")) return true;
    const exec = rest.findIndex((word) => word === "-exec" || word === "-execdir" || word === "-ok" || word === "-okdir");
    return exec >= 0 && simpleCommandDeletes(rest.slice(exec + 1), depth + 1);
  }
  if (depth >= 3) return false;
  // `sh -c '...'`, `bash -lc "..."`: the script is the word after the flag cluster that carries `c`.
  if (SHELL_INTERPRETERS.has(program)) {
    const flag = rest.findIndex((word) => /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
    return flag >= 0 && rest[flag + 1] !== undefined && shellLineDeletes(rest[flag + 1]!, depth + 1);
  }
  if (program === "cmd" || program === "cmd.exe") {
    const flag = rest.findIndex((word) => /^\/[ck]$/i.test(word));
    return flag >= 0 && shellLineDeletes(rest.slice(flag + 1).join(" "), depth + 1);
  }
  if (program === "pwsh" || program === "powershell" || program === "powershell.exe") {
    const flag = rest.findIndex((word) => /^-(c|command)$/i.test(word));
    return flag >= 0 && shellLineDeletes(rest.slice(flag + 1).join(" "), depth + 1);
  }
  return false;
}

/**
 * A here-document body is data handed to a program (a file the model writes, a script it prints), not commands the shell runs: `cat > f.py <<'EOF' ... os.remove ... EOF`
 * writes a file. The body is cut out of the line before it is read. The one thing a body can still run is a `$( )` / backtick substitution, and only when the
 * delimiter is unquoted (the shell expands the body then); those pieces are returned to be read as commands. Quote-aware at the operator (`echo "<<EOF"` is text;
 * `<<<` is a here-string, whose word stays on the line). An unterminated body runs to the end of the text, as the shell reads it.
 */
function stripHeredocs(line: string): { line: string; substitutions: string[] } {
  if (!line.includes("<<")) return { line, substitutions: [] };
  let out = "";
  const substitutions: string[] = [];
  const pending: Array<{ delimiter: string; tabs: boolean; expands: boolean; runsBody: boolean }> = [];
  let quote: "" | "'" | '"' = "";
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (quote === "'") { out += ch; if (ch === "'") quote = ""; i += 1; continue; }
    if (quote === '"') {
      if (ch === "\\" && i + 1 < line.length) { out += ch + line[i + 1]; i += 2; continue; }
      out += ch; if (ch === '"') quote = ""; i += 1; continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; out += ch; i += 1; continue; }
    if (ch === "\\" && i + 1 < line.length) { out += ch + line[i + 1]; i += 2; continue; }
    if (ch === "<" && line[i + 1] === "<" && line[i + 2] !== "<" && line[i - 1] !== "<") {
      let j = i + 2;
      const tabs = line[j] === "-";
      if (tabs) j += 1;
      while (line[j] === " " || line[j] === "\t") j += 1;
      let delimiter = "", expands = true;
      while (j < line.length && !/[\s;&|()<>]/.test(line[j]!)) {
        const c = line[j]!;
        if (c === "'" || c === '"') {
          expands = false;
          const end = line.indexOf(c, j + 1);
          const stop = end < 0 ? line.length : end;
          delimiter += line.slice(j + 1, stop);
          j = end < 0 ? line.length : end + 1;
        } else if (c === "\\") { expands = false; delimiter += line[j + 1] ?? ""; j += 2; }
        else { delimiter += c; j += 1; }
      }
      if (delimiter) {
        // A shell that reads its commands from the here-document (`bash <<EOF`, `cat <<EOF | sh`) runs the body: that body stays on the line.
        const eol = line.indexOf("\n", j);
        const tail = line.slice(j, eol < 0 ? line.length : eol);
        const receiver = shellWords((out.split(/&&|\|\||[;|&(){}\n]/).pop() ?? "")).filter((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) && !SHELL_WRAPPERS.has(baseProgram(w)) && !w.startsWith("-"))[0];
        const runsBody = (receiver !== undefined && SHELL_INTERPRETERS.has(baseProgram(receiver)))
          || /\|\s*(?:(?:sudo|doas|env|exec|command)\s+)*(?:\S*\/)?(?:ba|z|da|k|a)?sh(?:\s|$)/.test(tail);
        pending.push({ delimiter, tabs, expands, runsBody });
        out += line.slice(i, j); i = j; continue;
      }
    }
    if (ch === "\n" && pending.length > 0) {
      out += "\n";
      i += 1;
      for (const doc of pending) {
        let body = "";
        while (i < line.length) {
          const eol = line.indexOf("\n", i);
          const text = line.slice(i, eol < 0 ? line.length : eol);
          i = eol < 0 ? line.length : eol + 1;
          if ((doc.tabs ? text.replace(/^\t+/, "") : text) === doc.delimiter) break;
          body += text + "\n";
        }
        if (doc.runsBody) out += body + doc.delimiter + "\n";
        else if (doc.expands) {
          for (const match of body.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) substitutions.push(match[1] ?? match[2] ?? "");
        }
      }
      pending.length = 0;
      continue;
    }
    out += ch; i += 1;
  }
  return { line: out, substitutions };
}

function shellLineDeletes(rawLine: string, depth: number): boolean {
  if (depth > 3 || !rawLine) return false;
  const { line, substitutions } = stripHeredocs(rawLine);
  if (substitutions.some((inner) => shellLineDeletes(inner, depth + 1))) return true;
  // `$( ... )` and backticks run a command wherever they stand, quoted or not.
  // (A single-quoted `$(...)` is text, not a command.)
  for (const match of line.replace(/'[^']*'/g, "''").matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) {
    if (shellLineDeletes(match[1] ?? match[2] ?? "", depth + 1)) return true;
  }
  let current: string[] = [];
  for (const word of shellWords(line)) {
    if (SHELL_SEPARATORS.has(word)) {
      if (current.length > 0 && simpleCommandDeletes(current, depth)) return true;
      current = [];
    } else current.push(word);
  }
  return current.length > 0 && simpleCommandDeletes(current, depth);
}

/** Does this shell command line remove files (rm, rmdir, unlink, shred, trash, git clean / rm, find -delete / -exec rm, Remove-Item, del ...)? Read by what the line runs, never by a word of the text. */
export function shellCommandDeletes(command: string): boolean {
  return shellLineDeletes(command.slice(0, 20_000), 0);
}

/** The classes whose card offers "always allow" (everything the rule asks about except money). */
export const approvalAllowsAlways = (action: ApprovalActionClass): boolean => action === "delete" || action === "send";

/** Grants whose source is the host handing a session a blanket allow, not the owner pressing a card: they never answer this rule. */
export const NOT_OWNER_ANSWER_SOURCES: readonly string[] = ["one-delegation"];

/* ── What the model is told when a card ends without a "yes" (item 5) ─────────────────────────────────────────────── */

/** Why a call the rule asks about did not run. */
export type ApprovalRefusalCause = "owner_denied" | "no_answer" | "answer_pending" | "nobody_to_ask" | "app_owns_schedules" | "owner_is_using_app" | "run_environment";
/** `os_scheduler`, `quit_owner_app` and `launch_owner_app` are not cards: they are refused outright in every mode, so no one is asked (refusedInEveryMode, below). */
export interface ApprovalRefusal { action: Exclude<ApprovalActionClass, "other"> | "os_scheduler" | "quit_owner_app" | "launch_owner_app"; cause: ApprovalRefusalCause }

/**
 * Registered prompt module (docs/PROMPT-COMPOSITION-POLICY.md; ledger formula desktop.approval-rule.refusal-result, channel tool-result).
 * One fixed `key: value` line per fact, closed vocabularies only: nothing of the call, the owner or the machine is in it.
 */
export const APPROVAL_REFUSAL_RESULT_MODULE: { readonly id: string; readonly revision: number; readonly stability: "fixed-policy"; readonly changeTriggers: readonly "release"[]; readonly order: number } = {
  id: "approval.refusal.result", revision: 4, stability: "fixed-policy", changeTriggers: ["release"], order: 0,
};
const REFUSAL_NEXT: Readonly<Record<ApprovalRefusalCause, string>> = {
  owner_denied: "the owner said no to this call; do not repeat it; continue without it or ask the owner in your reply what they want instead",
  no_answer: "nobody answered the approval card before it closed (not a refusal); say in your reply what is waiting for approval, or continue another way; do not repeat this exact call now",
  answer_pending: "the approval card is still open and nobody has answered it yet (not a refusal); go on with everything that does not need this call; if the task still needs it when the rest is done, run exactly the same command once more: it runs if the owner has said yes, otherwise it waits for the answer; do not delete it another way; if you finish without it, say in your reply what was not done",
  nobody_to_ask: "this run has nobody to approve it (unattended); leave the payment undone and report it so the owner can do it in a conversation",
  app_owns_schedules: "OS schedulers (launchd, cron, at, systemd timers, Windows tasks) are not set up from a run; make the schedule as an app automation (read_automation_protocol, then the ## Automation block) so the owner can see and pause it, or give the owner the exact command to run themselves",
  owner_is_using_app: "this would stop an app the owner is using (Claude, ChatGPT / Codex, Antigravity, Cursor or Agentlas) or a process of it, and cut the sessions running in it; leave the app open; stop only what this run started, by its pid; if the task needs the app closed, give the owner the exact command to run themselves",
  run_environment: "this would start an agent app of the owner with this run's settings folders and keys instead of the owner's own; start it with an empty environment and no added variable: /usr/bin/env -i /usr/bin/open -a \"<App>\"",
};
/** The line appended to a refused tool result. The same text on every surface that can return text to the model. */
export function approvalRefusalResultText(refusal: ApprovalRefusal): string {
  return `approval_refused: action=${refusal.action}; cause=${refusal.cause}; next=${REFUSAL_NEXT[refusal.cause]}`;
}

/* ── what a shell command line REGISTERS in an OS scheduler ─────────────────────────────────────────────────────────────────────────
 * Agentlas owns scheduling: a recurring or one-time job is an app automation, which the app lists, pauses, edits and deletes. A job a run puts in
 * launchd, cron, at, a systemd timer or the Windows Task Scheduler is none of that - the app cannot see or stop it (a "remind me at 14:00" turned into a
 * LaunchAgent in the person's home that the app never listed). Full access does not make it the owner's choice: the person asked for a reminder, not for a
 * system job, and One runs at full access by default. So this is refused in every mode, with a line that sends the model to the app automation.
 *
 * Read like the delete rule (shellCommandDeletes): the line is split at the unquoted separators, each simple command's PROGRAM is taken after env
 * assignments, redirections and wrappers, `sh -c '...'` / `cmd /c` / `powershell -Command` / `-EncodedCommand` / `$( )` / backticks / `eval` / `osascript do
 * shell script` are opened, and the program and its arguments decide - never a word of the text (`echo "launchctl load"`, `man crontab`, `launchctl list`,
 * `crontab -l` and `launchctl bootout` are not registrations). A file that puts a job in place counts too: a redirection, `cp`/`mv`/`tee`/`install`/`ln`,
 * `sed -i`, `plutil -convert`, `defaults write` or an interpreter's inline code that names a scheduler folder (LaunchAgents / LaunchDaemons, cron folders,
 * systemd unit folders - anchored at the root or the person's home, so a repository's own `Library/LaunchAgents` is not one). A script FILE the model wrote and
 * then runs, or `python -c` that spawns launchctl, is not visible here; the model is not an adversary, the aim is the accidental job. Pure; no imports. */
export type OsSchedulerKind = "launchd" | "cron" | "at" | "systemd" | "windows-task";

const LAUNCHCTL_REGISTERING = new Set(["load", "bootstrap", "enable", "kickstart", "submit"]);
const SYSTEMCTL_ENABLING = new Set(["enable", "reenable", "link", "preset", "preset-all"]);
const SYSTEMCTL_STARTING = new Set(["start", "restart", "reload-or-restart", "try-restart", "try-reload-or-restart"]);
const SYSTEMD_RUN_TIMER_FLAG = /^--(?:on-(?:active|boot|startup|unit-active|unit-inactive|calendar|clock-change|timezone-change)|timer-property)(?:=|$)/i;
const POWERSHELL_SCHEDULER_CMDLETS = new Set([
  "register-scheduledtask", "set-scheduledtask", "enable-scheduledtask", "register-scheduledjob", "set-scheduledjob", "enable-scheduledjob",
]);
/** Wrapper flags that take the next word as their value (`sudo -u me launchctl load x`). */
const WRAPPER_VALUE_FLAGS = new Set(["-u", "-g", "-C", "-h", "-p", "-r", "-t", "-U", "-D", "-R", "-T"]);
const CODE_INTERPRETERS = new Set(["python", "python2", "python3", "node", "nodejs", "deno", "bun", "perl", "ruby", "php", "lua", "osascript", "jxa"]);
/** Programs that put a file at their LAST operand (`cp a b`, `mv a b`, `ln -s a b`, `install -m 644 a b`, `rsync a b`, `ditto a b`). */
const DEST_LAST_WRITERS = new Set(["cp", "mv", "install", "ln", "rsync", "ditto", "gcp", "gmv", "ginstall", "gln"]);
/** Programs whose every operand is a file they write. */
const ALL_OPERAND_WRITERS = new Set(["tee", "touch", "truncate", "gtee", "gtouch"]);
const PLUTIL_WRITING_FLAGS = new Set(["-convert", "-insert", "-replace", "-remove", "-create"]);
const DEFAULTS_WRITING_SUBCOMMANDS = new Set(["write", "delete", "remove", "rename", "import"]);
const PLISTBUDDY_WRITING_VERB = /^(?:add|set|delete|merge|import|save|copy|clear)\b/i;
const AT_TIME_WORD = /^(?:now|noon|midnight|teatime|today|tomorrow|\d)/i;

/** The person's home written the ways a shell line spells it, or nothing (an absolute path from the root). */
const HOME_FORMS = String.raw`(?:~|\$HOME|\$\{HOME\}|\/Users\/[^/\s]+|\/home\/[^/\s]+|\/var\/root|\/root)?`;
/** The folders a scheduler reads its jobs from, anchored (the kind each belongs to is the index's second part). */
const SCHEDULER_FOLDERS: ReadonlyArray<readonly [RegExp, OsSchedulerKind]> = [
  [new RegExp(`^${HOME_FORMS}\\/Library\\/Launch(?:Agents|Daemons)(?:\\/|$)`, "i"), "launchd"],
  [/^\/etc\/(?:crontab|cron\.(?:d|daily|hourly|weekly|monthly))(?:\/|$)/i, "cron"],
  [/^\/var\/spool\/cron(?:\/|$)/i, "cron"],
  [/^\/var\/(?:spool\/)?at(?:\/|$)/i, "at"],
  [new RegExp(`^${HOME_FORMS}\\/\\.config\\/systemd\\/user(?:\\/|$)`, "i"), "systemd"],
  [/^\/(?:etc|usr\/lib|lib)\/systemd\/(?:system|user)(?:\/|$)/i, "systemd"],
];
/** The same folders named inside an interpreter's code (a quoted path: not anchored). */
const SCHEDULER_FOLDERS_IN_CODE: ReadonlyArray<readonly [RegExp, OsSchedulerKind]> = [
  [/\/Library\/Launch(?:Agents|Daemons)\b/i, "launchd"],
  [/\/etc\/cron(?:tab|\.(?:d|daily|hourly|weekly|monthly))\b|\/var\/spool\/cron\b/i, "cron"],
  [/\.config\/systemd\/user\b|\/etc\/systemd\/(?:system|user)\b/i, "systemd"],
];

const normalizedPath = (word: string): string => word.replace(/\/{2,}/g, "/").replace(/\/\.(?=\/)/g, "");

/** The scheduler a path (an operand or a redirection target) puts a job in, or null. */
function schedulerFolderKind(word: string): OsSchedulerKind | null {
  const path = normalizedPath(word);
  for (const [folder, kind] of SCHEDULER_FOLDERS) if (folder.test(path)) return kind;
  return null;
}

/** Does a file tool's path (Write / Edit / an ACP edit / a patch) put a file in a scheduler folder? Anchored: a repository's own `Library/LaunchAgents` is not one. */
export function osSchedulerFilePath(path: string): boolean {
  return typeof path === "string" && path.length > 0 && path.length <= 4096 && schedulerFolderKind(path) !== null;
}

function schedulerFolderKindInCode(code: string): OsSchedulerKind | null {
  for (const [folder, kind] of SCHEDULER_FOLDERS_IN_CODE) if (folder.test(code)) return kind;
  return null;
}

/** `schtasks.exe` and `schtasks` are one program; `.cmd` / `.bat` / `.com` likewise. */
const programName = (word: string): string => baseProgram(word).replace(/\.(?:exe|cmd|bat|com)$/, "");
const operandsOf = (rest: string[]): string[] => rest.filter((word) => word === "-" || !word.startsWith("-"));
const isRelativeOperand = (word: string): boolean => !/^[/~$-]/.test(word) && !/^[A-Za-z]:[\\/]/.test(word);

/** Words that follow a heredoc operator's receiver: the body of one the receiving program does not run as shell is data (or code for an interpreter), not commands. */
function splitHeredocs(text: string): { text: string; interpreterBodies: string[] } {
  const lines = text.split("\n");
  const bodies: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const opener = /<<(?!<)-?\s*(["']?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(lines[index]!);
    if (!opener) continue;
    const before = lines[index]!.slice(0, opener.index).split(/&&|\|\||[;|&(){}]/).pop() ?? "";
    const words = shellWords(before);
    let head = 0;
    while (head < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[head]!) || SHELL_WRAPPERS.has(programName(words[head]!)) || words[head]!.startsWith("-"))) head += 1;
    const receiver = programName(words[head] ?? "");
    let end = index + 1;
    while (end < lines.length && lines[end]!.trim() !== opener[2]) end += 1;
    if (!SHELL_INTERPRETERS.has(receiver)) {
      if (CODE_INTERPRETERS.has(receiver) || /^python[0-9.]*$/.test(receiver)) bodies.push(lines.slice(index + 1, end).join("\n"));
      for (let body = index + 1; body < end && body < lines.length; body += 1) lines[body] = "";
    }
    index = end;
  }
  return { text: lines.join("\n"), interpreterBodies: bodies };
}

/** The file operands a known writer program puts a file at, for the programs that can put a job file in place. */
function writerTargets(program: string, rest: string[]): string[] {
  const operands = operandsOf(rest);
  if (DEST_LAST_WRITERS.has(program)) {
    const dirFlag = rest.findIndex((word) => word === "-t" || word === "--target-directory");
    if (dirFlag >= 0 && rest[dirFlag + 1]) return [rest[dirFlag + 1]!];
    const attached = rest.find((word) => word.startsWith("--target-directory="));
    if (attached) return [attached.slice("--target-directory=".length)];
    return operands.length >= 2 ? [operands[operands.length - 1]!] : [];
  }
  if (ALL_OPERAND_WRITERS.has(program)) return operands;
  if (program === "dd") return rest.filter((word) => word.startsWith("of=")).map((word) => word.slice(3));
  if (program === "curl") {
    const out: string[] = [];
    for (let k = 0; k < rest.length; k += 1) {
      if ((rest[k] === "-o" || rest[k] === "--output") && rest[k + 1]) out.push(rest[k + 1]!);
      else if (rest[k]!.startsWith("--output=")) out.push(rest[k]!.slice("--output=".length));
    }
    return out;
  }
  if (program === "wget") {
    const out: string[] = [];
    for (let k = 0; k < rest.length; k += 1) {
      if ((rest[k] === "-O" || rest[k] === "--output-document" || rest[k] === "-P" || rest[k] === "--directory-prefix") && rest[k + 1]) out.push(rest[k + 1]!);
      else if (rest[k]!.startsWith("--output-document=") || rest[k]!.startsWith("--directory-prefix=")) out.push(rest[k]!.slice(rest[k]!.indexOf("=") + 1));
    }
    return out;
  }
  if (program === "sed" || program === "gsed" || program === "perl") {
    return rest.some((word) => /^-[A-Za-z]*i/.test(word) || word.startsWith("--in-place")) ? operands : [];
  }
  if (program === "plutil") return rest.some((word) => PLUTIL_WRITING_FLAGS.has(word)) ? operands : [];
  if (program === "defaults") {
    const sub = operands[0];
    return sub !== undefined && DEFAULTS_WRITING_SUBCOMMANDS.has(sub) ? operands.slice(1) : [];
  }
  if (program === "plistbuddy") return rest.some((word) => PLISTBUDDY_WRITING_VERB.test(word)) ? operands : [];
  return [];
}

interface SchedulerWalkState { cdKind: OsSchedulerKind | null }
/** Words of the shell's own that stand before a command (`for p in a; do launchctl load $p; done`). */
const SHELL_KEYWORDS = new Set(["do", "then", "else", "elif", "if", "while", "until", "!"]);

function schedulerOfSimpleCommand(words: string[], depth: number, state: SchedulerWalkState): OsSchedulerKind | null {
  // Redirection targets anywhere in the command (`cat > ~/Library/LaunchAgents/x.plist`, `echo x >> /etc/crontab`).
  for (let k = 0; k < words.length; k += 1) {
    const word = words[k]!;
    let target: string | undefined;
    const bare = /^\d*>>?\|?$|^&>>?$/.exec(word);
    if (bare) target = words[k + 1];
    else { const attached = /^(?:\d*>>?\|?|&>>?)(.+)$/.exec(word); if (attached) target = attached[1]; }
    if (target) {
      const kind = schedulerFolderKind(target) ?? (state.cdKind && isRelativeOperand(target) ? state.cdKind : null);
      if (kind) return kind;
    }
  }
  let i = 0;
  let queryOnly = false;
  while (i < words.length) {
    const w = words[i]!;
    if (SHELL_KEYWORDS.has(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || /^\d*[<>]/.test(w) || /^&>/.test(w)) { i += 1; continue; }
    const wrapper = programName(w);
    if (SHELL_WRAPPERS.has(wrapper)) {
      i += 1;
      while (i < words.length && (words[i]!.startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!) || /^\d+(\.\d+)?[smhd]?$/.test(words[i]!))) {
        // `command -v x` / `command -V x` look a program up; they do not run it.
        if ((wrapper === "command" || wrapper === "builtin") && /^-[vV]$/.test(words[i]!)) queryOnly = true;
        if ((wrapper === "sudo" || wrapper === "doas") && WRAPPER_VALUE_FLAGS.has(words[i]!)) i += 1;
        i += 1;
      }
      continue;
    }
    break;
  }
  const head = words[i];
  if (!head || queryOnly) return null;
  const program = programName(head);
  const rest = words.slice(i + 1);
  const operands = operandsOf(rest);

  if (program === "cd" || program === "pushd") {
    const kind = operands[0] ? schedulerFolderKind(operands[0]) : null;
    state.cdKind = kind;
    return null;
  }
  if (program === "launchctl") {
    const sub = operands[0];
    if (sub !== undefined && LAUNCHCTL_REGISTERING.has(sub)) return "launchd";
    // `launchctl asuser <uid> launchctl load x`: what follows the uid runs as that user.
    if (sub === "asuser" && depth < 3 && operands.length > 2) return schedulerOfSimpleCommand(rest.slice(rest.indexOf(operands[1]!) + 1), depth + 1, state);
    return null;
  }
  if (program === "crontab") return rest.some((word) => /^-[A-Za-z]*[lr][A-Za-z]*$/.test(word)) ? null : "cron";
  if (program === "batch") return "at";
  if (program === "at") {
    if (rest.some((word) => /^-[A-Za-z]*[lrdcV][A-Za-z]*$/.test(word))) return null;
    return rest.some((word) => AT_TIME_WORD.test(word) || word === "-f" || word === "-t") ? "at" : null;
  }
  if (program === "systemctl") {
    const sub = operands.find((word) => SYSTEMCTL_ENABLING.has(word) || SYSTEMCTL_STARTING.has(word));
    if (sub === undefined) return null;
    const timer = operands.some((word) => /\.timer$/i.test(word));
    if (SYSTEMCTL_STARTING.has(sub)) return timer ? "systemd" : null;
    return timer || rest.includes("--user") ? "systemd" : null;
  }
  if (program === "systemd-run") return rest.some((word) => SYSTEMD_RUN_TIMER_FLAG.test(word)) ? "systemd" : null;
  // A Windows path in double quotes loses its backslashes in shellWords ("C:\\Windows\\System32\\schtasks.exe" -> one word), so these two are matched by the end of the word.
  const nameEnds = (name: string): boolean => program === name || program.endsWith(name);
  if (nameEnds("schtasks")) return rest.some((word) => /^\/(?:create|change)$/i.test(word)) ? "windows-task" : null;
  if ([...POWERSHELL_SCHEDULER_CMDLETS].some(nameEnds)) return "windows-task";

  // Files that put a job in place.
  for (const target of writerTargets(program, rest)) {
    const kind = schedulerFolderKind(target) ?? (state.cdKind && isRelativeOperand(target) ? state.cdKind : null);
    if (kind) return kind;
  }

  if (depth >= 3) return null;
  // `eval "launchctl load x"`: its words are a command line.
  if (program === "eval") return schedulerOfLine(rest.join(" "), depth + 1, state);
  // `sh -c '...'`, `bash -lc "..."`, `su -c '...'`: the script is the word after the flag cluster that carries `c`.
  if (SHELL_INTERPRETERS.has(program) || program === "su") {
    const flag = rest.findIndex((word) => /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
    return flag >= 0 && rest[flag + 1] !== undefined ? schedulerOfLine(rest[flag + 1]!, depth + 1, state) : null;
  }
  if (program === "cmd") {
    const flag = rest.findIndex((word) => /^\/[ck]$/i.test(word));
    return flag >= 0 ? schedulerOfLine(rest.slice(flag + 1).join(" "), depth + 1, state) : null;
  }
  if (program === "pwsh" || program === "powershell") {
    const flag = rest.findIndex((word) => /^-(?:c|command)$/i.test(word));
    if (flag >= 0) return schedulerOfLine(rest.slice(flag + 1).join(" "), depth + 1, state);
    const encoded = rest.findIndex((word) => /^-e(?:nc(?:odedcommand)?)?$/i.test(word));
    if (encoded >= 0 && rest[encoded + 1]) {
      try { return schedulerOfLine(Buffer.from(rest[encoded + 1]!, "base64").toString("utf16le"), depth + 1, state); } catch { return null; }
    }
    return null;
  }
  if (program === "osascript" || program === "jxa") {
    // AppleScript: `do shell script "launchctl load x"` runs the quoted text as a shell line.
    for (const word of rest) {
      for (const match of word.matchAll(/do shell script\s+"((?:[^"\\]|\\.)*)"/gi)) {
        const inner = schedulerOfLine(match[1]!.replace(/\\(["\\])/g, "$1"), depth + 1, state);
        if (inner) return inner;
      }
    }
  }
  // An interpreter's inline code that names a scheduler folder (`python3 -c "open('/Users/me/Library/LaunchAgents/x.plist','w')..."`).
  if (CODE_INTERPRETERS.has(program) || /^python[0-9.]*$/.test(program)) {
    for (const word of rest) { const kind = schedulerFolderKindInCode(word); if (kind) return kind; }
  }
  return null;
}

function schedulerOfLine(line: string, depth: number, state: SchedulerWalkState = { cdKind: null }): OsSchedulerKind | null {
  if (depth > 3 || !line) return null;
  const { text, interpreterBodies } = splitHeredocs(line);
  // `$( ... )` and backticks run a command wherever they stand, quoted or not (a single-quoted `$(...)` is text).
  for (const match of text.replace(/'[^']*'/g, "''").matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) {
    const inner = schedulerOfLine(match[1] ?? match[2] ?? "", depth + 1, state);
    if (inner) return inner;
  }
  let current: string[] = [];
  for (const word of shellWords(text)) {
    if (SHELL_SEPARATORS.has(word)) {
      if (current.length > 0) { const kind = schedulerOfSimpleCommand(current, depth, state); if (kind) return kind; }
      current = [];
    } else current.push(word);
  }
  if (current.length > 0) { const kind = schedulerOfSimpleCommand(current, depth, state); if (kind) return kind; }
  for (const body of interpreterBodies) { const kind = schedulerFolderKindInCode(body); if (kind) return kind; }
  return null;
}

/** Which OS scheduler does this shell command line register a job in (launchctl load / bootstrap / enable / kickstart / submit, crontab install, at, systemctl enable of a timer or a user unit, schtasks /create, Register-ScheduledTask, a file put in a scheduler folder)? null when it registers none. */
export function shellCommandRegistersScheduler(command: string): OsSchedulerKind | null {
  return typeof command === "string" && command ? schedulerOfLine(command.slice(0, 20_000), 0) : null;
}

/**
 * The ask-shaped question the arbiter and the hooks share: a shell command line, or a file tool's path (an ACP / builtin edit, a patch), that puts a job in an OS scheduler.
 * `detail` is read for an edit only (it is the path there); a shell ask is read by its `command`, never by its display detail.
 */
export function askRegistersOsScheduler(ask: { command?: unknown; kind?: unknown; detail?: unknown; arguments?: unknown }): OsSchedulerKind | null {
  if (typeof ask.command === "string" && ask.command) { const kind = shellCommandRegistersScheduler(ask.command); if (kind) return kind; }
  if (ask.kind === "edit") {
    const paths: unknown[] = [ask.detail];
    if (ask.arguments && typeof ask.arguments === "object" && !Array.isArray(ask.arguments)) {
      const args = ask.arguments as Record<string, unknown>;
      for (const key of ["path", "file_path", "filePath", "file", "target", "destination", "notebook_path"]) paths.push(args[key]);
    }
    for (const value of paths) {
      const kind = typeof value === "string" && value.length <= 4096 ? schedulerFolderKind(value.trim()) : null;
      if (kind) return kind;
    }
  }
  return null;
}

/* ── what a shell command line does to an APP THE PERSON IS USING ──────────────────────────────────────────────────────────────────
 * The person's own agent apps (Claude, ChatGPT / Codex, Antigravity, Cursor, Agentlas) hold live sessions, and a run that quits one to measure or restart
 * something cuts them all. So a command that would signal such an app NOW is refused in every mode.
 *
 * Quitting is judged against the live process table the host hands in: the line is read the way a shell reads it (loops, assignments, arrays, functions and their
 * arguments, read loops, xargs, pipes from ps / pgrep), the pattern or pid it ends up with is looked up in the table, and it is refused when a hit is one of these
 * apps, sits in its bundle or descends from it, unless it is the run's own process tree. An app that is not running is never a reason to refuse, nor is what it left
 * behind. Without a table (Windows, ps failed) only the apps' exact names count. AppleScript and JXA name the app themselves. A filter between a pid lookup and the
 * kill that is not understood lets the command through: stopping a careful cleanup is worse than missing one. A quitting program whose operand cannot be read is
 * refused only when an app's exact name also stands on the line.
 *
 * Starting (macOS): an app opened from a run inherits the run's environment (its settings folders and keys), so opening one of the other vendors' apps that is not
 * running is refused unless the launcher itself is started with an empty environment.
 *
 * Not visible here: a script file a run writes and then runs, code handed to python / node / perl, a menu quit by keystroke, another machine (ssh). Pure; no imports. */
export type OwnerAppId = "claude" | "chatgpt" | "antigravity" | "cursor" | "agentlas";
/** One live process: `name` is what pkill and killall compare it by, `line` its full argument list. */
export interface HostProcess { pid: number; ppid: number; name: string; line: string }
/** What the host knows and this file cannot (pure). */
export interface OwnerAppHost {
  platform: "darwin" | "win32" | "linux";
  /** The process that judges: a hook inside the run, or the app itself. The run's own tree is found from here. */
  self?: number;
  /** The live process table, asked for only when a command needs it; null when it cannot be read. */
  processes?: () => readonly HostProcess[] | null;
}
export interface OwnerAppTouch { act: "quit" | "launch"; app: OwnerAppId }

interface OwnerApp {
  id: OwnerAppId;
  /** Bundle name (also the Windows image name) and bundle id. */
  bundles: ReadonlyArray<readonly [string, string]>;
  linux: readonly string[];
}
const OWNER_APPS: readonly OwnerApp[] = [
  { id: "claude", bundles: [["Claude", "com.anthropic.claudefordesktop"]], linux: ["claude-desktop"] },
  { id: "chatgpt", bundles: [["ChatGPT", "com.openai.codex"], ["Codex", "com.openai.codex"], ["ChatGPT", "com.openai.chat"]], linux: [] },
  { id: "antigravity", bundles: [["Antigravity", "com.google.antigravity"], ["Antigravity IDE", "com.google.antigravity-ide"]], linux: ["antigravity"] },
  { id: "cursor", bundles: [["Cursor", "com.todesktop.230313mzl4w4u92"]], linux: ["cursor"] },
  { id: "agentlas", bundles: [["Agentlas", "com.agentlas.desktop"]], linux: ["agentlas-desktop"] },
];
const appOfBundle = (name: string): OwnerApp | null => OWNER_APPS.find((app) => app.bundles.some(([bundle]) => bundle.toLowerCase() === name.toLowerCase())) ?? null;

const MAC_BUNDLE = /^(?:\/Users\/[^/]+)?\/Applications\/(Claude|ChatGPT|Codex|Antigravity IDE|Antigravity|Cursor|Agentlas)\.app\/Contents\/([\s\S]*)$/;
const LINUX_PROGRAM = new RegExp(String.raw`^(?:/opt|/usr|/snap|/app|/var/lib/flatpak|/tmp/\.mount_[^/]+|/home/[^/]+/\.local)(?:/\S*)?/`
  + String.raw`(claude-desktop|antigravity|cursor|agentlas-desktop)(?=\s|$)([\s\S]*)$`);
/**
 * The app a process's own executable is in. `main`: the app itself, not a helper or a tool in its bundle. `daemon`: a main process that stays when the app is closed.
 * `copy`: it runs on a data folder of its own (a test copy).
 */
interface AppProcess { app: OwnerAppId; bundle: string; main: boolean; daemon: boolean; copy: boolean }
const DAEMON_ENTRY = /\/electron\/daemon\/main\.js(?=\s|$)/;
function appOfExecutable(row: HostProcess, platform: OwnerAppHost["platform"]): AppProcess | null {
  const read = platform === "darwin" ? MAC_BUNDLE.exec(row.line) : platform === "linux" ? LINUX_PROGRAM.exec(row.line) : null;
  if (!read) return null;
  const bundle = read[1]!;
  const app = platform === "darwin" ? appOfBundle(bundle)!.id : OWNER_APPS.find((one) => one.linux.includes(bundle))!.id;
  const main = (platform === "linux" || read[2]!.startsWith("MacOS/")) && !/ --type=/.test(read[2]!);
  if (app === "agentlas") {
    // Runs use the product's bundled Python, Node and its own binary as Node: those are the run's processes, and only their parents tell whose.
    if (read[2]!.startsWith("Resources/")) return null;
    const given = platform === "darwin" ? read[2]!.replace(/^MacOS\/\S+/, "") : read[2]!;
    if (main && given && !DAEMON_ENTRY.test(given) && (/\.[cm]?js(?=\s|$)/.test(given) || !/^ (?:--|agentlas:)/.test(given))) return null;
  }
  const folder = /--user-data(?:-dir)?[= ](.*?)(?= --|$)/.exec(row.line)?.[1];
  const usual = app === "agentlas" ? /\/(?:Application Support|\.config)\/[Aa]gentlas(?:-desktop)?\/?$/ : /\/(?:Application Support|\.config)\//;
  return { app, bundle, main, daemon: main && DAEMON_ENTRY.test(read[2]!), copy: folder !== undefined && !usual.test(folder) };
}

interface ProcessView {
  rows: readonly HostProcess[];
  live: boolean;
  /** Whose app a signal to this process would hurt; null for everybody else's and for the run's own tree. */
  ownerOf(pid: number): OwnerAppId | null;
  /** pkill and pgrep on macOS never match their own ancestors. */
  ancestors: ReadonlySet<number>;
  running(app: OwnerAppId, bundle?: string): boolean;
}
/** The apps' main processes as they would look, for a host with no table. Linux keeps 15 characters of a process name. */
const assumedRows = (platform: OwnerAppHost["platform"]): HostProcess[] => OWNER_APPS.flatMap((app) => {
  if (platform === "darwin") return [...new Set(app.bundles.map(([name]) => name))].map((name) => ({ name, line: `/Applications/${name}.app/Contents/MacOS/${name}` }));
  return platform === "linux" ? app.linux.map((name) => ({ name: name.slice(0, 15), line: `/usr/share/${name}/${name}` })) : [];
}).map((row, k) => ({ ...row, pid: 4_000_000 + k, ppid: 1 }));

function processView(host: OwnerAppHost): ProcessView {
  let table: readonly HostProcess[] | null = null;
  try { table = host.processes?.() ?? null; } catch { /* an unreadable table is no table */ }
  const live = table !== null && table.length > 0;
  const rows = live ? table! : assumedRows(host.platform);
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  /** A process and its parents, itself first. */
  const chainOf = (pid: number): HostProcess[] => {
    const chain: HostProcess[] = [];
    for (let row = byPid.get(pid); row && chain.length < 64 && !chain.includes(row); row = byPid.get(row.ppid)) chain.push(row);
    return chain;
  };
  const known = new Map<HostProcess, AppProcess | null>();
  const isOpen = (bundle: string): boolean => rows.some((row) => {
    const one = appOfExecutable(row, host.platform);
    return one !== null && one.main && !one.daemon && !one.copy && one.bundle === bundle;
  });
  /**
   * The person's app a process is part of by itself. A helper or a bundled tool goes with the app that started it, whatever bundle its path names. One whose starter is
   * gone (a crash handler, or what a closed app left behind) counts only while its app is open.
   */
  const partOf = (row: HostProcess): AppProcess | null => {
    let part = known.get(row);
    if (part !== undefined) return part;
    part = appOfExecutable(row, host.platform);
    if (part && !part.main) {
      const starter = chainOf(row.pid).slice(1).map((one) => appOfExecutable(one, host.platform)).find((one) => one?.main);
      if (starter ? starter.copy || starter.app !== part.app : !isOpen(part.bundle)) part = null;
    }
    if (part?.copy) part = null;
    known.set(row, part);
    return part;
  };
  const above = host.self === undefined ? [] : chainOf(host.self);
  const at = above.findIndex((row) => partOf(row) !== null);
  // Everything below the app that hosts the run is the run's own. When that app itself judges, it cannot tell its runs' processes apart, so none of them counts.
  const runRoot = at > 0 ? above[at - 1]! : null;
  const judging = at === 0 ? partOf(above[0]!)!.app : null;
  return {
    rows, live, ancestors: new Set(above.map((row) => row.pid)),
    ownerOf: (pid) => {
      const chain = chainOf(pid);
      const owner = chain.findIndex((row) => partOf(row) !== null);
      if (owner < 0 || (runRoot !== null && chain.includes(runRoot))) return null;
      const app = partOf(chain[owner]!)!.app;
      return owner > 0 && app === judging ? null : app;
    },
    running: (app, bundle) => rows.some((row) => {
      const part = partOf(row);
      return part !== null && part.main && part.app === app && (bundle === undefined || part.bundle === bundle);
    }),
  };
}

/* Reading a line as a shell does. Every expansion is lifted out of its word as a mark, so a word is text with marks and is given its values only when it is used. */
type ShellLift =
  | { kind: "run"; tokens: ShellToken[]; pipes?: ShellPipe[]; split: boolean }
  | { kind: "name"; name: string; rest: string; split: boolean }
  | { kind: "any"; words: string[] }
  | { kind: "unknown" };
/** `body`: where a here-document's body stands in the text it was read from. */
type ShellIo = { io: string; fd: string; word: string; body?: { text: string; start: number; end: number } };
type ShellToken = { op: string } | { word: string; bare: boolean } | ShellIo;
const LIFTED = /(\u0001\d+\u0002)/;
const UNREAD = "\u0000";

function readExpansion(text: string, i: number, lifts: ShellLift[], split: boolean): { mark: string; end: number } | null {
  const put = (one: ShellLift, end: number) => { inTime(); lifts.push(one); return { mark: `\u0001${lifts.length - 1}\u0002`, end }; };
  if (text[i] === "`") {
    let end = i + 1;
    while (end < text.length && text[end] !== "`") end += text[end] === "\\" ? 2 : 1;
    return end < text.length ? put({ kind: "run", split, tokens: readShell(text.slice(i + 1, end).replace(/\\([`$\\])/g, "$1"), lifts).tokens }, end + 1) : null;
  }
  if (text[i] !== "$") return null;
  if (text.startsWith("$((", i)) { const end = text.indexOf("))", i); return put({ kind: "unknown" }, end < 0 ? text.length : end + 2); }
  if (text[i + 1] === "(") { const inner = readShell(text, lifts, i + 2, true); return put({ kind: "run", split, tokens: inner.tokens }, inner.end); }
  if (text[i + 1] === "{") {
    let end = i + 2;
    for (let depth = 1; end < text.length; end += 1) {
      if (text[end] === "\\") end += 1;
      else if (text[end] === "{") depth += 1;
      else if (text[end] === "}" && (depth -= 1) === 0) break;
    }
    const read = /^(\([^)]*\)|=)?([A-Za-z_]\w*|\d+|[@*$!])(?:\[[^\]]*\])?([\s\S]*)$/.exec(text.slice(i + 2, end));
    return put(read ? { kind: "name", name: read[2]!, rest: read[3]!, split: split || read[1] !== undefined } : { kind: "unknown" }, end + 1);
  }
  const plain = /^\$([A-Za-z_]\w*|\d|[@*#?$!])/.exec(text.slice(i, i + 80));
  return plain ? put({ kind: "name", name: plain[1]!, rest: "", split }, i + plain[0].length) : null;
}

/** An unquoted here-document's body: only its expansions are the shell's. */
function liftBody(body: string, lifts: ShellLift[]): string {
  let out = "";
  for (let i = 0; i < body.length;) {
    const one = body[i] === "$" || body[i] === "`" ? readExpansion(body, i, lifts, false) : null;
    out += one ? one.mark : body[i]; i = one ? one.end : i + 1;
  }
  return out;
}

const ANSI_ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r", "0": "" };
/**
 * Words, operators and redirections of a command text. A here-document's body becomes its redirection's word.
 * `nested`: read up to the `)` that closes the caller's `(`.
 */
function readShell(text: string, lifts: ShellLift[], from = 0, nested = false): { tokens: ShellToken[]; end: number } {
  const tokens: ShellToken[] = [];
  const bodies: Array<{ io: ShellIo; delimiter: string; raw: boolean }> = [];
  let word = "", has = false, bare = true, io: ShellIo | null = null, depth = 0, i = from;
  const flush = (): void => {
    inTime();
    if (has && io) { if (io.io.startsWith("<<") && io.io !== "<<<") bodies.push({ io, delimiter: word, raw: !bare }); else io.word = word; io = null; }
    else if (has) tokens.push({ word, bare });
    word = ""; has = false; bare = true;
  };
  const op = (value: string): void => { flush(); io = null; tokens.push({ op: value }); i += value.length; };
  const add = (piece: string, plain: boolean): void => { word += piece; has = true; if (!plain) bare = false; };
  const lift = (one: ShellLift): void => { lifts.push(one); add(`\u0001${lifts.length - 1}\u0002`, false); };
  while (i < text.length && tokens.length < 8_000) {
    const ch = text[i]!;
    if (ch === "'") { const end = text.indexOf("'", i + 1), stop = end < 0 ? text.length : end; add(text.slice(i + 1, stop), false); i = stop + 1; continue; }
    if (ch === "$" && text[i + 1] === "'") {
      add("", false);
      for (i += 2; i < text.length && text[i] !== "'"; i += 1) {
        if (text[i] !== "\\") { word += text[i]; continue; }
        i += 1; word += ANSI_ESCAPES[text[i] ?? ""] ?? text[i] ?? "";
      }
      i += 1; continue;
    }
    if (ch === '"' || (ch === "$" && text[i + 1] === '"')) {
      add("", false);
      for (i += ch === '"' ? 1 : 2; i < text.length && text[i] !== '"';) {
        if (text[i] === "\\" && i + 1 < text.length) {
          const next = text[i + 1]!;
          word += /["$`\\]/.test(next) ? next : next === "\n" ? "" : `\\${next}`;
          i += 2; continue;
        }
        const one = readExpansion(text, i, lifts, false);
        if (one) { word += one.mark; i = one.end; } else { word += text[i]; i += 1; }
      }
      i += 1; continue;
    }
    if (ch === "\\") { if (text[i + 1] === "\n") { i += 2; continue; } add(text[i + 1] ?? "", false); i += 2; continue; }
    if (ch === "#" && !has) { const end = text.indexOf("\n", i); i = end < 0 ? text.length : end; continue; }
    if (ch === " " || ch === "\t" || ch === "\r") { flush(); i += 1; continue; }
    if (ch === "\n") {
      op("\n");
      for (const body of bodies.splice(0)) {
        const start = i;
        let end = text.length;
        while (i < text.length) {
          const eol = text.indexOf("\n", i), stop = eol < 0 ? text.length : eol, line = text.slice(i, stop);
          if ((body.io.io === "<<-" ? line.replace(/^\t+/, "") : line) === body.delimiter) { end = i; i = stop; break; }
          i = eol < 0 ? text.length : eol + 1;
        }
        body.io.body = { text, start, end };
        body.io.word = body.raw ? text.slice(start, end) : liftBody(text.slice(start, end), lifts);
      }
      continue;
    }
    if ((ch === "<" || ch === ">") && text[i + 1] === "(") {
      const inner = readShell(text, lifts, i + 2, true);
      lift({ kind: "run", split: false, tokens: inner.tokens });
      i = inner.end; continue;
    }
    const redirect = /^(?:&>>?|<<<|<<-?|<>|[<>]&|>>|>\||[<>])/.exec(text.slice(i, i + 3));
    if (redirect) {
      const fd = has && bare && /^\d+$/.test(word) ? word : "";
      if (fd) { word = ""; has = false; } else flush();
      io = { io: redirect[0], fd, word: "" };
      tokens.push(io); i += redirect[0].length; continue;
    }
    if (ch === ";" || ch === "&" || ch === "|") { op(text[i + 1] === ch ? ch + ch : ch); if (ch === "|" && text[i] === "&") i += 1; continue; }
    if (ch === "(") {
      if (has && /^[A-Za-z_]\w*\+?=$/.test(word)) { // name=(a b c), name=([key]=a)
        const inner = readShell(text, lifts, i + 1, true);
        lift({ kind: "any", words: inner.tokens.flatMap((one) => "bare" in one ? [one.word.replace(/^\[[^\]]*\]=/, "")] : []) });
        i = inner.end; continue;
      }
      depth += 1; op("("); continue;
    }
    if (ch === ")") { if (nested && depth === 0) { flush(); return { tokens, end: i + 1 }; } depth = Math.max(0, depth - 1); op(")"); continue; }
    const braces = ch === "{" ? /^\{([^{}\s;|&]*)\}/.exec(text.slice(i, i + 400)) : null;
    if (braces?.[1]!.includes(",")) {
      lift({ kind: "any", words: braces[1]!.split(",").map((piece) => { const one = readShell(piece, lifts).tokens[0]; return one && "word" in one ? one.word : ""; }) });
      i += braces[0].length; continue;
    }
    const one = readExpansion(text, i, lifts, true);
    if (one) { add(one.mark, false); i = one.end; continue; }
    add(ch, true); i += 1;
  }
  flush();
  return { tokens, end: text.length };
}

/** `body` with `each`: a `for` over `items` (none: "$@"); with `on`: a `case`; with `defines`: a function; alone: a group, an `if` or a `while`. */
interface ShellCommand { words: string[]; io: ShellIo[]; body?: ShellPipe[]; each?: { name: string; items: string[] | null }; on?: string; defines?: string }
/** `decides`: what follows runs only when this one did (`&&`, `||`, the condition of an `if` or a `while`). */
interface ShellPipe { stages: ShellCommand[]; decides: boolean }
const IF_PARTS = new Set(["then", "elif", "else", "fi"]);
const LEADING_WORDS = new Set(["!", "time", "coproc", "do", "then", "else"]);

function parseShell(tokens: readonly ShellToken[]): ShellPipe[] {
  let at = 0;
  const bareWord = (k = at): string | null => { const token = tokens[k]; return token && "bare" in token && token.bare ? token.word : null; };
  const isOp = (value: string, k = at): boolean => { const token = tokens[k]; return token !== undefined && "op" in token && token.op === value; };
  const isBreak = (): boolean => isOp("\n") || isOp(";");
  const list = (until: ReadonlySet<string>): ShellPipe[] => {
    const out: ShellPipe[] = [];
    while (at < tokens.length) {
      const token = tokens[at]!;
      if ("op" in token && token.op !== "(") {
        if (until.has(token.op)) break;
        if ((token.op === "&&" || token.op === "||") && out.length > 0) out[out.length - 1]!.decides = true;
        at += 1;
        continue;
      }
      if (until.has(bareWord() ?? "")) break;
      const stages = [command()];
      while (isOp("|")) {
        at += 1;
        while (isBreak()) at += 1;
        stages.push(command());
      }
      out.push({ stages, decides: false });
    }
    return out;
  };
  /** The list up to a closing word, and past it. */
  const block = (until: string): ShellPipe[] => { const body = list(new Set([until])); at += 1; return body; };
  const condition = (pipes: ShellPipe[]): ShellPipe[] => { for (const pipe of pipes) pipe.decides = true; return pipes; };

  const ifBody = (): ShellPipe[] => {
    const body: ShellPipe[] = [];
    for (let part: string | null = "elif"; part !== null && part !== "fi" && at < tokens.length; part = bareWord()) {
      at += 1;
      const pipes = list(IF_PARTS);
      body.push(...(part === "elif" ? condition(pipes) : pipes));
    }
    at += 1;
    return body;
  };
  const forBody = (out: ShellCommand): ShellPipe[] => {
    const name = bareWord(at += 1);
    let items: string[] | null = null;
    if (name !== null) at += 1; // else `for ((i = 0; ...))`
    if (bareWord() === "in") { at += 1; items = []; }
    while (at < tokens.length && bareWord() !== "do" && bareWord() !== "{" && !(name !== null && isBreak())) {
      const token = tokens[at]!;
      if (items && "bare" in token) items.push(token.word);
      at += 1;
    }
    while (isBreak()) at += 1;
    if (name !== null) out.each = { name, items };
    const end = bareWord() === "{" ? "}" : "done";
    at += 1;
    return block(end);
  };
  const caseBody = (out: ShellCommand): ShellPipe[] => {
    const on = tokens[at += 1];
    out.on = on && "bare" in on ? on.word : "";
    const body: ShellPipe[] = [];
    at += 2;
    while (at < tokens.length && bareWord() !== "esac") {
      while (at < tokens.length && !isOp(")") && bareWord() !== "esac") at += 1;
      if (bareWord() === "esac") break;
      at += 1;
      body.push(...list(new Set([";;", "esac"])));
      if (isOp(";;")) at += 1;
    }
    at += 1;
    return body;
  };
  const compound = (out: ShellCommand): ShellPipe[] | undefined => {
    if (isOp("(")) { at += 1; return block(")"); }
    switch (bareWord()) {
      case "{": at += 1; return block("}");
      case "if": return ifBody();
      case "while": case "until": at += 1; return [...condition(block("do")), ...block("done")];
      case "for": case "select": return forBody(out);
      case "case": return caseBody(out);
      default: return undefined;
    }
  };
  const command = (): ShellCommand => {
    const out: ShellCommand = { words: [], io: [] };
    while (LEADING_WORDS.has(bareWord() ?? "")) at += bareWord() === "time" && bareWord(at + 1) === "-p" ? 2 : 1;
    out.body = compound(out);
    const named = !out.body && bareWord() === "function";
    if (named) at += 1;
    for (let token = tokens[at]; token && !("op" in token); token = tokens[at]) {
      if ("io" in token) out.io.push(token);
      else if (out.body) break;
      else out.words.push(token.word);
      at += 1;
      if (named) break;
    }
    if (out.words.length === 1 && (named || (isOp("(") && isOp(")", at + 1)))) {
      if (isOp("(")) at += 2;
      while (isBreak()) at += 1;
      return { words: [], io: [], defines: out.words[0]!, body: [{ stages: [command()], decides: false }] };
    }
    return out;
  };
  return list(new Set());
}

class TooMuchToRead extends Error {}
/**
 * A command that takes longer to read than this is let through: the app's main process must not stall on it. The clock is only looked at between steps, so no single step
 * may run away: a pattern of this file never has two ways to share out the same characters, and one the run wrote is walked (withoutStart) or taken only when plain (patternOf).
 */
const READ_MS = 400;
let readUntil = 0;
const inTime = (): void => { if (Date.now() > readUntil) throw new TooMuchToRead(); };
/** A value built up past this is not read. */
const LONGEST_VALUE = 200_000;
/**
 * `text` without the shortest (`long`: the longest) start that a glob of `*` and `?` matches; `text` itself when there is none. The first place each part fits leaves the
 * most room for the rest, so nothing is ever tried twice.
 */
function withoutStart(text: string, glob: string, long: boolean): string {
  const [first = "", ...parts] = glob.split("*");
  const fits = (part: string, at: number): boolean => {
    if (at + part.length > text.length) return false;
    for (let k = 0; k < part.length; k += 1) if (part[k] !== "?" && part[k] !== text[at + k]) return false;
    return true;
  };
  if (!fits(first, 0)) return text;
  let at = first.length;
  const last = parts.pop();
  if (last === undefined) return text.slice(at);
  for (const part of parts) {
    while (at + part.length <= text.length && !fits(part, at)) at += 1;
    if (!fits(part, at)) return text;
    at += part.length;
  }
  const step = long ? -1 : 1;
  for (let end = long ? text.length - last.length : at; end >= at && end + last.length <= text.length; end += step) if (fits(last, end)) return text.slice(end + last.length);
  return text;
}
const withoutEndSlashes = (text: string): string => { let end = text.length; while (text[end - 1] === "/") end -= 1; return text.slice(0, end); };
const backwards = (text: string): string => text.split("").reverse().join("");
/** What stands between the `.*` of a pattern, searched one after the other: a pattern of a run never backtracks over a long line. */
type LinePattern = readonly RegExp[];
interface PatternOptions { exact?: boolean; ignoreCase?: boolean; literal?: boolean; basic?: boolean; wordwise?: boolean }
const POSIX_CLASSES: Readonly<Record<string, string>> = { space: "\\s", digit: "0-9", alpha: "A-Za-z", alnum: "A-Za-z0-9", upper: "A-Z", lower: "a-z" };
const literalText = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A pattern the run wrote, or null when it is not a plain one. */
function patternOf(source: string, options: PatternOptions = {}): LinePattern | null {
  let text = options.literal ? literalText(source) : source;
  if (!options.literal) {
    // A basic expression spells its operators with a backslash and means the bare ones literally.
    if (options.basic) text = text.replace(/\\([|(){}+?])|([|(){}+?])/g, (_all, operator: string | undefined, plain: string) => operator ?? `\\${plain}`);
    text = text.replace(/\[:(\w+):\]/g, (all, name: string) => POSIX_CLASSES[name] ?? all).replace(/\\[<>]/g, "\\b");
  }
  if (!text || text.length > 400) return null;
  const parts = options.literal || /(?<!\\)[|()]/.test(text) ? [text] : text.split(/(?<!\\)\.\*/).filter((part, _k, all) => part !== "" || all.length === 1);
  const count = (part: string, of: RegExp): number => part.match(of)?.length ?? 0;
  if (!options.literal && parts.some((part) => /\)[*+{]/.test(part) || count(part, /(?<!\\)[*+{]/g) > 1)) return null;
  // Every `(a|b)` and every `?` in a row multiplies the ways to match.
  const groups = count(text, /\(/g);
  if (!options.literal && (count(text, /\|/g) / Math.max(1, groups) + 1) ** groups * 2 ** count(text, /\?/g) > 256) return null;
  const starts = options.exact && !text.startsWith(".*") ? "^" : "", ends = options.exact && !text.endsWith(".*") ? "$" : "";
  const edge = options.wordwise ? ["(?<!\\w)", "(?!\\w)"] : ["", ""];
  const all = parts.length > 0 ? parts : [""];
  const spelled = all.map((part, k) => `${k === 0 ? starts : ""}${edge[0]}(?:${part})${edge[1]}${k === all.length - 1 ? ends : ""}`);
  try { return spelled.map((part) => new RegExp(part, options.ignoreCase ? "gi" : "g")); } catch { return null; }
}
/** The text a pattern matches in a line, or null. */
function matched(pattern: LinePattern, line: string): string | null {
  inTime();
  // Only a part with a quantifier can cost more than its line is long.
  const text = line.length > 4_096 && pattern.some((part) => /[*+{]/.test(part.source)) ? line.slice(0, 4_096) : line;
  let from = 0, start = -1;
  for (const part of pattern) {
    part.lastIndex = from;
    const hit = part.exec(text);
    if (!hit) return null;
    if (start < 0) start = hit.index;
    from = hit.index + hit[0].length;
  }
  return text.slice(start, from);
}
const matches = (pattern: LinePattern, line: string): boolean => matched(pattern, line) !== null;

/** Windows image name / PowerShell -Name: ignoring case, `*` and `?` wild. */
function appOfImage(value: string): OwnerAppId | null {
  const name = value.trim().replace(/\.exe$/i, "");
  // `claude.exe` is the app's image and the CLI's; lower-case `codex` is read as the CLI, whose desktop image name is not certain.
  if (!name || name.length > 120 || name.includes(UNREAD) || name === "codex") return null;
  return OWNER_APPS.find((app) => app.bundles.some(([one]) => withoutStart(one.toLowerCase(), name.toLowerCase(), true) === ""))?.id ?? null;
}

/** Signals that end nothing. */
const HARMLESS_SIGNALS = new Set(["0", "cont", "urg", "winch", "info", "chld"]);
const SIGNAL_NAMES = new Set(("hup int quit ill trap abrt kill bus segv sys pipe alrm term stop tstp usr1 usr2 cont urg winch info chld").split(" "));
const signalOf = (word: string): string | null => {
  const name = word.replace(/^-/, "").toLowerCase().replace(/^sig/, "");
  return /^\d+$/.test(name) || SIGNAL_NAMES.has(name) ? name : null;
};

/** `"X"`, a variable or an expression after `application`; only the quoted name is read. */
const SCRIPT_APP = String.raw`app(?:lication)?\s+(?:id\s+)?(?:"([^"\\]+)"|\w+|\([^)]*\))`;
const TOLD_ON_ONE_LINE = new RegExp(String.raw`\btell\s+${SCRIPT_APP}\s+to\s+(quit|activate|launch|run)\b`, "gi");
const TELL_LINE = new RegExp(String.raw`\btell\s+${SCRIPT_APP}\s*$`, "i");
/** The apps an AppleScript or JXA text quits and starts, by name or bundle id; UNREAD for one it names in a way not read here. */
function appsOfScript(source: string): { quits: string[]; starts: string[] } {
  // `set a to "X"` and `repeat with a in {"X", "Y"}` name the app for a later `application a`.
  let scripts = [source];
  const named = [...source.matchAll(/\bset\s+(\w+)\s+to\s+("[^"\\]+")/gi), ...source.matchAll(/\brepeat\s+with\s+(\w+)\s+in\s+\{([^}]*)\}/gi)];
  for (const one of named.slice(0, 6)) {
    inTime();
    const values = [...one[2]!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!).slice(0, 32);
    const use = new RegExp(`\\b(app(?:lication)?)\\s+${one[1]}\\b`, "gi");
    scripts = scripts.flatMap((script) => values.map((value) => script.replace(use, `$1 "${value}"`))).slice(0, 32);
  }
  const quits: string[] = [], starts: string[] = [];
  const outOf = (verb: string): string[] => verb.toLowerCase() === "quit" ? quits : starts;
  for (const script of scripts) {
    inTime();
    for (const match of script.matchAll(TOLD_ON_ONE_LINE)) outOf(match[2]!).push(match[1] ?? UNREAD);
    // A `tell` that ends its line speaks to its app until the next `end tell`: the first line that starts with a verb is what the app is told.
    let toQuit: string[] = [], toStart: string[] = [];
    for (const line of script.split(/[\n\r]/)) {
      const verb = /^\s*(quit|activate|launch|run)\b/i.exec(line)?.[1]?.toLowerCase();
      if (verb === "quit") { quits.push(...toQuit); toQuit = []; } else if (verb) { starts.push(...toStart); toStart = []; }
      if (/\bend\s+tell\b/i.test(line)) { toQuit = []; toStart = []; }
      const told = TELL_LINE.exec(line);
      if (told) { toQuit.push(told[1] ?? UNREAD); toStart.push(told[1] ?? UNREAD); }
    }
    for (const match of script.matchAll(new RegExp(String.raw`\b(quit|activate|launch)\s+${SCRIPT_APP}`, "gi"))) outOf(match[1]!).push(match[2] ?? UNREAD);
    // JXA: `Application("X").quit()`, `var a = Application("X"); a.quit()`.
    for (const match of script.matchAll(/(?:\b(\w+)\s*=\s*)?\bApplication\(\s*(?:["']([^"'\\]+)["']|\w+)\s*\)(?:\s*\.\s*(quit|activate|launch)\s*\()?/g)) {
      const verb = match[3] ?? (match[1] ? new RegExp(`\\b${match[1]}\\s*\\.\\s*(quit|activate|launch)\\s*\\(`).exec(script)?.[1] : undefined);
      if (verb) outOf(verb).push(match[2] ?? UNREAD);
    }
  }
  return { quits, starts };
}
/** `Claude`, `Claude.app`, `/Applications/Claude.app` or a bundle id. `bundle` is set where the app's bundles are separate programs that run side by side. */
function bundleNamed(value: string): { app: OwnerApp; bundle: string | undefined } | null {
  const text = withoutEndSlashes(value.trim());
  const byId = OWNER_APPS.find((app) => app.bundles.some(([, id]) => id === text.toLowerCase()));
  if (!byId && text.includes("/") && !/^(?:~|\/Users\/[^/]+)?\/Applications\/[^/]+$/.test(text)) return null;
  const name = text.replace(/^.*\//, "").replace(/\.app$/i, "").toLowerCase();
  const app = byId ?? appOfBundle(name);
  if (!app) return null;
  return { app, bundle: app.id === "antigravity" ? app.bundles.find(([bundle, id]) => bundle.toLowerCase() === name || id === text.toLowerCase())?.[0] : undefined };
}

/** A pid lookup (ps, pgrep, pidof). `tested`: a condition this does not follow has looked at what it gave. */
interface PidLookup { tested: boolean }
/** What a word can stand for. `some`: only a part of the list is meant (`head -1`). `from`: the pid lookups in it. */
interface Values { list: string[]; some?: boolean; from?: readonly PidLookup[] }
const NOTHING: Values = { list: [] };
const NOT_READ: Values = { list: [UNREAD] };
/** A pid no process has: `$$`, `$!`. */
const RUN_PID = "999999999";
const joined = (all: readonly Values[]): Values => {
  const from = [...new Set(all.flatMap((one) => one.from ?? []))];
  return {
    list: all.flatMap((one) => one.list).slice(0, 2_000),
    ...(all.some((one) => one.some) ? { some: true } : {}),
    ...(from.length > 0 ? { from } : {}),
  };
};
const pieces = (value: Values): Values => ({ ...value, list: value.list.flatMap((one) => one.split(/\s+/).filter(Boolean)) });
const mapped = (value: Values, to: (one: string) => string | string[]): Values => ({ ...value, list: value.list.flatMap((one) => { inTime(); return one === UNREAD ? [one] : to(one); }) });
const composed = (text: string): string => text.length > LONGEST_VALUE ? UNREAD : text;
/** What a program this does not read makes of a value. */
const lost = (value: Values): Values => ({ ...value, list: [UNREAD] });

/** Programs that run the words after them, with the flags of theirs that take a value. */
const WRAPPING: Readonly<Record<string, RegExp | null>> = {
  sudo: /^-[ugChprtUDRT]$/, doas: /^-[uC]$/, env: /^(?:-[uCP]|--unset|--chdir)$/, command: null, builtin: null, nohup: null, exec: /^-a$/, time: /^-[fo]$/,
  gtime: /^-[fo]$/, nice: /^-n$/, ionice: /^-[cn]$/, setsid: null, caffeinate: /^-[tw]$/, stdbuf: null, timeout: /^-[ks]$/, gtimeout: /^-[ks]$/, chronic: null,
  arch: /^-(?:arch|e|d)$/, script: /^-[tFT]$/,
};
/** Those of them with an operand of their own before the program. */
const WRAPPING_OPERAND = new Set(["timeout", "gtimeout", "script"]);
const SILENT = new Set(("cd pushd popd sleep wait true false : unset shopt setopt mkdir rm touch chmod return exit break continue disown").split(" "));
const PASSING = new Set(["cat", "tac", "sort", "uniq", "column"]);
const GREPS = new Set(["grep", "egrep", "fgrep", "ggrep", "rg"]);
const AWKS = new Set(["awk", "gawk", "mawk"]);
const SEDS = new Set(["sed", "gsed"]);
/** Programs whose words are a sentence, not an operand. */
const SAYING = new Set(["echo", "printf", "git", "gh"]);
/** What an empty environment may be given and still be the person's own start of an app. */
const HARMLESS_ENV = /^(?:PATH|LANG|LC_\w+|TERM|TMPDIR)=/;
const SYSTEM_USER = /^(?:root|0|_\w+)$/;

const PS_COLUMNS: Readonly<Record<string, string>> = {
  aux: "user pid %cpu %mem vsz rss tt stat started time command", ef: "uid pid ppid c stime tty time command", e: "pid tty time command", "": "pid tt stat time command",
};
function psColumn(row: HostProcess, column: string, platform: OwnerAppHost["platform"]): string {
  if (column === "pid") return String(row.pid);
  if (column === "ppid") return String(row.ppid);
  if (/^(?:command|args|cmd)$/.test(column)) return row.line;
  if (column === "lstart") return "Mon Jan 1 00:00:00 2024";
  if (/^(?:ucomm|ucmd|fname)$/.test(column) || (column === "comm" && platform !== "darwin")) return row.name;
  if (column !== "comm") return "-";
  // macOS `comm` is argv[0] with its path.
  if (row.line.startsWith(`${row.name} `)) return row.name;
  for (let at = row.line.indexOf(`/${row.name}`); at >= 0; at = row.line.indexOf(`/${row.name}`, at + 1)) {
    const end = at + 1 + row.name.length;
    if (end === row.line.length || row.line[end] === " ") return row.line.slice(0, end);
  }
  return row.name;
}
/** The lines `ps` with these words prints, without its header; null for a form not read here. */
function psLines(words: readonly string[], all: readonly HostProcess[], platform: OwnerAppHost["platform"]): string[] | null {
  let format = "", rows = all;
  const columns: string[] = [], pids: string[] = [];
  for (let k = 0; k < words.length; k += 1) {
    const word = words[k]!;
    if (/^\d+(?:,\d+)*$/.test(word)) { pids.push(...word.split(",")); continue; }
    const letters = /^-?([A-Za-z]+)$/.exec(word)?.[1];
    if (letters === undefined || /[jlvXZ]/.test(letters)) return null;
    const dashed = word.startsWith("-"), last = letters.at(-1)!;
    if (/[oO]/.test(last)) columns.push(...(words[k += 1] ?? "").split(",").map((one) => one.replace(/=.*$/, "").toLowerCase()));
    else if (last === "p") pids.push(...(words[k += 1] ?? "").split(","));
    else if (last === "C") { const names = (words[k += 1] ?? "").split(","); rows = rows.filter((row) => names.includes(row.name)); }
    else if (last === "U" || (last === "u" && dashed)) k += 1;
    if (letters.includes("u") && !dashed) format = "aux";
    else if (letters.includes("f") && dashed) format = "ef";
    else if (/^-(?:e|A)$/.test(word) && !format) format = "e";
  }
  if (pids.length > 0) rows = rows.filter((row) => pids.includes(String(row.pid)));
  if (columns.length === 0) columns.push(...PS_COLUMNS[format]!.split(" "));
  return rows.map((row) => columns.map((column) => psColumn(row, column, platform)).join(" "));
}

const PGREP_WORDS: Readonly<Record<string, string>> = {
  "--exact": "x", "--full": "f", "--ignore-case": "i", "--newest": "n", "--oldest": "o", "--inverse": "v", "--list-name": "l", "--list-full": "a",
};
const GREP_WORDS: Readonly<Record<string, string>> = {
  "--invert-match": "v", "--ignore-case": "i", "--extended-regexp": "E", "--fixed-strings": "F", "--word-regexp": "w", "--line-regexp": "x", "--quiet": "q",
};
/** The lines grep keeps, or null when a flag, a pattern or a file is not read here. */
function grepLines(program: string, words: readonly string[], lines: readonly string[]): string[] | null {
  const flags = new Set(program === "fgrep" ? "F" : program === "egrep" || program === "rg" ? "E" : "");
  const patterns: string[] = [], operands: string[] = [];
  for (let k = 0; k < words.length; k += 1) {
    const word = words[k]!;
    if (word === "--") { operands.push(...words.slice(k + 1)); break; }
    if (!word.startsWith("-") || word === "-") operands.push(word);
    else if (word.startsWith("--regexp=")) patterns.push(word.slice("--regexp=".length));
    else if (word.startsWith("--")) { const flag = GREP_WORDS[word]; if (flag) flags.add(flag); else if (!/^--(?:colou?r|line-buffered)/.test(word)) return null; }
    else {
      const given = word.indexOf("e", 1);
      for (const flag of given < 0 ? word.slice(1) : word.slice(1, given)) { if (!"vFixwEPoqaHhGsU".includes(flag)) return null; flags.add(flag); }
      if (given >= 0) patterns.push(word.slice(given + 1) || (words[k += 1] ?? ""));
    }
  }
  if (patterns.length === 0) patterns.push(operands.shift() ?? "");
  if (flags.has("q")) return [];
  if (operands.length > 0 || patterns.some((one) => !one || one.includes(UNREAD))) return null;
  const basic = !flags.has("E") && !flags.has("P");
  const options: PatternOptions = { literal: flags.has("F"), ignoreCase: flags.has("i"), exact: flags.has("x"), wordwise: flags.has("w"), basic };
  const read = patterns.map((one) => patternOf(one, options)).filter((one) => one !== null);
  if (read.length < patterns.length) return null;
  const kept = lines.filter((line) => line === UNREAD || read.some((one) => matches(one, line)) !== flags.has("v"));
  return flags.has("o") && !flags.has("v") ? kept.flatMap((line) => read.flatMap((one) => matched(one, line) ?? [])) : kept;
}

/** The lines a plain `condition { print $N }` awk prints, or null for any other program. `ends`: it stops after the first. */
function awkLines(code: string, given: ReadonlyMap<string, string>, lines: readonly string[]): { lines: string[]; ends: boolean } | null {
  const program = code.trim(), at = program.indexOf("{");
  if (program.length > 2_000 || program.includes(UNREAD) || (at >= 0 && !program.endsWith("}"))) return null;
  const condition = (at < 0 ? program : program.slice(0, at)).trim(), action = at < 0 ? "print" : program.slice(at + 1, -1).trim();
  const [print = "", ...after] = action.split(";").map((one) => one.trim()), last = after.filter(Boolean);
  if (/[{}]/.test(condition + action) || !print.startsWith("print") || last.length > 1 || (last.length === 1 && last[0] !== "exit")) return null;
  const tests: Array<(field: (n: number) => string) => boolean> = [];
  for (const atom of condition ? condition.split("&&").map((one) => one.trim()) : []) {
    if (/^NR\s*(?:>=?|!=)\s*\d+$/.test(atom)) continue; // past the header
    const pattern = /^(?:(?:\$(\d+)\s*)?(!?~)\s*|(!)?\s*)\/((?:[^/\\]|\\.)+)\/$/.exec(atom);
    const equal = /^\$(\d+)\s*(==|!=)\s*(?:"([^"]*)"|(\w+))$/.exec(atom);
    if (pattern) {
      const one = patternOf(pattern[4]!.replace(/\\\//g, "/"));
      if (!one) return null;
      const field = Number(pattern[1] ?? 0), not = pattern[2] === "!~" || pattern[3] === "!";
      tests.push((value) => matches(one, value(field)) !== not);
    } else if (equal) {
      const wanted = equal[3] ?? (/^\d+$/.test(equal[4]!) ? equal[4]! : given.get(equal[4]!));
      if (wanted === undefined || wanted.includes(UNREAD)) return null;
      tests.push((value) => (value(Number(equal[1])) === wanted) !== (equal[2] === "!="));
    } else return null;
  }
  const printed = print.slice("print".length).trim() || "$0";
  const parts = printed.match(/"(?:[^"\\]|\\.)*"|\$\d+|,|\s+/g) ?? [];
  if (parts.join("") !== printed) return null;
  const out = lines.flatMap((line) => {
    if (line === UNREAD) return [line];
    const fields = line.trim().split(/\s+/);
    const value = (n: number): string => n === 0 ? line : fields[n - 1] ?? "";
    if (!tests.every((one) => one(value))) return [];
    return [parts.map((part) => part === "," ? " " : part.startsWith('"') ? part.slice(1, -1) : part.startsWith("$") ? value(Number(part.slice(1))) : "").join("")];
  });
  return { lines: out, ends: last.length > 0 };
}

/**
 * What this shell command line does to an app the person is using: quits it, or starts it with the run's environment. null when neither.
 * `bash`: the caller knows the line is a Bash one, so on Windows it is not read as PowerShell too.
 */
export function shellCommandTouchesOwnerApp(command: string, host: OwnerAppHost, bash = false): OwnerAppTouch | null {
  if (typeof command !== "string" || !/kill|osascript|\bopen\b|spps|stop-process|closemainwindow|terminate|wmic|cim|powershell|pwsh/i.test(command)) return null;
  let quit: OwnerAppId | null = null, launch: OwnerAppId | null = null;
  const lifts: ShellLift[] = [];
  let lineTokens: ShellToken[] = [];
  const vars = new Map<string, Values>([["HOME", { list: ["~"] }], ["PPID", { list: [RUN_PID] }], ["BASHPID", { list: [RUN_PID] }]]);
  const files = new Map<string, Values>();
  const functions = new Map<string, ShellPipe[]>();
  /** Apps this line has started cleanly: from then on they are running. */
  const started = new Set<string>();
  let positional: readonly Values[] = [];
  /** The commands being read run under an empty environment. */
  let clean = false;
  let steps = 0, depth = 0;
  readUntil = Date.now() + READ_MS;
  const step = (): void => { if ((steps += 1) > 6_000) throw new TooMuchToRead(); inTime(); };
  let table: ProcessView | null = null;
  const view = (): ProcessView => {
    if (!table) { const before = Date.now(); table = processView(host); readUntil += Date.now() - before; } // a slow `ps` is not a long command
    return table;
  };

  /* ── verdicts ── */
  const ends = (app: OwnerAppId | null): void => { quit ??= app; };
  const isUp = (app: OwnerAppId, bundle?: string): boolean => !view().live || view().running(app, bundle);
  /** A running app whose exact name stands as a word of its own on the line; what an echo or a commit message says does not count. */
  const standing = (): OwnerAppId | null => {
    const words: string[] = [];
    const collect = (tokens: readonly ShellToken[]): void => {
      let own: string[] = [];
      const settle = (piped: boolean): void => {
        if (piped || !SAYING.has(programName(own.find((word) => !/^[A-Za-z_]\w*=/.test(word)) ?? ""))) words.push(...own);
        own = [];
      };
      for (const token of tokens) { if ("op" in token) settle(token.op === "|"); else if ("bare" in token) own.push(token.word); }
      settle(false);
    };
    collect(lineTokens);
    for (const one of lifts) { if (one.kind === "any") words.push(...one.words); else if (one.kind === "run") collect(one.tokens); }
    for (const piece of words.filter((word) => word.length <= 200).flatMap((word) => word.split(/[\s,:;="'(){}]+/))) {
      const name = /^(?:(?:~|\/Users\/[^/]+)?\/Applications\/)?([A-Za-z]+)(?:\.app(?:\/.*)?)?$/.exec(piece)?.[1];
      const app = OWNER_APPS.find((one) => one.bundles.some(([bundle]) => bundle === name));
      if (app && isUp(app.id)) return app.id;
    }
    return null;
  };
  /** An operand that is nothing but an unread value, or an app's path or process name built around one. */
  const standsForName = (value: string): boolean => value.includes(UNREAD)
    && value.replace(/^\^|\$$|\/Applications\/|\.app\b|\/?Contents\/MacOS\/|\.exe$/g, "").split(UNREAD).join("").trim() === "";
  const endsNamed = (name: string): void => {
    const named = name === UNREAD ? null : bundleNamed(name);
    if (name === UNREAD) ends(standing());
    else if (named && isUp(named.app.id)) ends(named.app.id);
  };
  const endsImage = (name: string): void => { ends(standsForName(name) ? standing() : appOfImage(name)); };
  const endsPids = (value: Values): void => {
    if (value.from?.some((one) => one.tested)) return;
    const owners = pieces(value).list.filter((one) => /^-?\d{1,10}$/.test(one)).map((one) => view().ownerOf(Math.abs(Number(one))));
    if (!value.some || owners.every((one) => one !== null)) ends(owners.find((one) => one !== null) ?? null);
  };
  const endsRows = (rows: readonly HostProcess[], some = false): void => { endsPids({ list: rows.map((row) => String(row.pid)), some }); };
  const starts = (name: string, always = false): void => {
    const named = host.platform === "darwin" ? bundleNamed(name) : null;
    // Agentlas is left out: activating it is how a run looks at the app it works on, and it drops a run's variables at its own start.
    if (!named || named.app.id === "agentlas") return;
    const key = named.bundle ?? named.app.id;
    if (clean) started.add(key);
    else if (view().live && !started.has(key) && (always || !isUp(named.app.id, named.bundle))) launch ??= named.app.id;
  };

  /* ── values ── */
  const expand = (word: string): Values => {
    if (!word.includes("\u0001")) {
      const percent = /%%?([A-Za-z])(?![A-Za-z%])/.exec(word); // cmd: `for %p in (...)`
      const known = percent ? vars.get(`%${percent[1]}`) : undefined;
      return known ? mapped(known, (one) => word.replace(percent![0], one)) : { list: [word] };
    }
    step();
    const parts = word.split(LIFTED).filter(Boolean).map((piece) => piece.startsWith("\u0001") ? valueOf(lifts[Number(piece.slice(1, -1))]!) : { list: [piece] });
    if (parts.length === 1) return parts[0]!;
    let list = [""];
    for (const part of parts) { inTime(); list = list.flatMap((before) => (part.list.length > 0 ? part.list : [""]).slice(0, 64).map((one) => composed(before + one))).slice(0, 256); }
    return { ...joined(parts), list };
  };
  const valueOf = (lift: ShellLift): Values => {
    if (lift.kind === "unknown") return NOT_READ;
    if (lift.kind === "any") return joined(lift.words.map(expand));
    if (lift.kind === "run") { const out = runList(lift.pipes ??= parseShell(lift.tokens), NOTHING); return lift.split ? pieces(out) : out; }
    const value = parameterOf(lift.name, lift.rest);
    return lift.split ? pieces(value) : value;
  };
  /** `$name` and `${name...}`: defaults, trimmed ends (`%.app`, `##*` + `/`), lower case, a plain replacement. */
  const parameterOf = (name: string, rest: string): Values => {
    const known = /^\d+$/.test(name) ? positional[Number(name) - 1]
      : name === "@" || name === "*" ? joined(positional)
      : name === "$" || name === "!" ? { list: [RUN_PID] } : vars.get(name);
    const [, operator, text] = /^(:?[-=]|%%?|##?|,,?|\/\/?)([\s\S]*)$/.exec(rest) ?? [];
    if (operator === undefined || text === undefined) return rest ? NOT_READ : known ?? NOT_READ;
    if (/[-=]$/.test(operator)) {
      if (known && known.list.some((one) => one !== "") && !known.list.includes(UNREAD)) return known;
      const word = readShell(text, lifts).tokens[0];
      return word && "bare" in word ? expand(word.word) : { list: [""] };
    }
    const value = known ?? NOT_READ;
    if (operator.startsWith(",")) return mapped(value, (one) => one.toLowerCase());
    if (/[$`\\]/.test(text)) return NOT_READ;
    if (operator.startsWith("/")) { const [what = "", by = ""] = text.split("/"); return /[*?[]/.test(what) ? NOT_READ : mapped(value, (one) => composed(one.split(what).join(by))); }
    const long = operator.length === 2, glob = text.replace(/["']/g, ""), atEnd = operator.startsWith("%");
    if (glob.length > 200) return NOT_READ;
    return mapped(value, (one) => one.length > 10_000 ? UNREAD : atEnd ? backwards(withoutStart(backwards(one), backwards(glob), long)) : withoutStart(one, glob, long));
  };
  const assign = (name: string, value: Values, append = false): void => { vars.set(name, append ? joined([vars.get(name) ?? NOTHING, value]) : value); };
  const testedNow = (value: Values): void => { for (const lookup of value.from ?? []) lookup.tested = true; };
  const lookup = (lines: string[], some = false): Values => ({ list: lines, from: [{ tested: false }], ...(some ? { some } : {}) });

  /* ── running what was parsed ── */
  const runList = (pipes: readonly ShellPipe[], input: Values): Values => joined(pipes.map((pipe) => {
    let flow = input;
    for (const stage of pipe.stages) flow = runCommand(stage, flow, pipe.decides ? pipe.stages.length : 0);
    return flow;
  }));
  const runText = (text: string, input: Values = NOTHING): Values => {
    if (depth >= 6) return NOT_READ;
    depth += 1;
    const out = runList(parseShell(readShell(text, lifts).tokens), input);
    depth -= 1;
    return out;
  };
  const withPositional = (given: readonly Values[], body: () => Values): Values => {
    const before = positional;
    positional = given;
    const out = body();
    positional = before;
    return out;
  };
  const runCommand = (one: ShellCommand, piped: Values, deciding: number): Values => {
    if (one.defines) { functions.set(one.defines, one.body ?? []); return NOTHING; }
    let input = piped;
    for (const io of one.io) {
      if (io.io.startsWith("<<")) input = mapped(expand(io.word), (text) => text.split("\n"));
      else if (io.io === "<") {
        const lift = LIFTED.test(io.word) ? lifts[Number(io.word.slice(1, -1))] : undefined; // `< <(command)`
        input = lift?.kind === "run" ? expand(io.word) : files.get(expand(io.word).list[0] ?? "") ?? NOT_READ;
      }
    }
    if (one.each) vars.set(one.each.name, joined(one.each.items ? one.each.items.map(expand) : positional));
    if (one.on !== undefined) testedNow(expand(one.on));
    let out = one.body ? runList(one.body, input) : runSimple(one.words, input, deciding);
    for (const io of one.io) {
      if (!/^(?:&?>>?|>\|)$/.test(io.io) || (io.fd !== "" && io.fd !== "1")) continue;
      const name = expand(io.word).list[0];
      if (name && name !== "/dev/null") files.set(name, out);
      out = NOTHING;
    }
    return out;
  };
  const runSimple = (words: readonly string[], input: Values, deciding: number): Values => {
    let k = 0;
    for (; k < words.length; k += 1) {
      const read = /^([A-Za-z_]\w*)(?:\[[^\]]*\])?(\+?)=/.exec(words[k]!);
      if (!read) break;
      assign(read[1]!, expand(words[k]!.slice(read[0].length)), read[2] === "+");
    }
    if (k < words.length) return run(words.slice(k).map(expand), input, deciding);
    return k === 0 ? input : NOTHING; // no word at all is `$(< file)`
  };

  /* ── programs that pick processes ── */
  interface Picked { rows: readonly HostProcess[]; flags: ReadonlySet<string>; /** a name could not be read, and nothing narrows the pick */ unread: boolean }
  /** pkill and pgrep. null when it signals nothing, or is narrowed to processes of the run (-g, -t, -F ...). */
  const pickedByPattern = (words: readonly string[], kills: boolean): Picked | null => {
    const flags = new Set<string>(), patterns: string[] = [];
    let parents: ReadonlySet<string> | null = null, everyone = false;
    for (let k = 0; k < words.length; k += 1) {
      const word = words[k]!;
      if (word === "--") { patterns.push(...words.slice(k + 1)); break; }
      if (!word.startsWith("-") || word === "-") { patterns.push(word); continue; }
      const signal = kills ? signalOf(word) : null;
      if (signal) { if (HARMLESS_SIGNALS.has(signal)) return null; continue; }
      const [, long, attached] = /^(--[a-z-]+)(?:=([\s\S]*))?$/.exec(word) ?? [];
      if (long && PGREP_WORDS[long]) { flags.add(PGREP_WORDS[long]!); continue; }
      if (long) {
        const value = attached ?? words[k += 1] ?? "";
        if (long === "--signal" ? HARMLESS_SIGNALS.has(signalOf(value) ?? "") : !/^--(?:euid|uid|delimiter)$/.test(long)) return null;
        continue;
      }
      for (let c = 1; c < word.length; c += 1) {
        const flag = word[c]!;
        if ("xfivqnolaLIc".includes(flag)) { flags.add(flag); continue; }
        const value = word.slice(c + 1) || (words[k += 1] ?? "");
        if (flag === "P" && /^\d+(?:,\d+)*$/.test(value)) parents = new Set(value.split(","));
        else if (/[uU]/.test(flag) && !SYSTEM_USER.test(value)) everyone = true;
        else if (flag !== "d") return null;
        break;
      }
    }
    const read = patterns.filter((one) => !one.includes(UNREAD)).map((one) => patternOf(one, { exact: flags.has("x"), ignoreCase: flags.has("i") })).filter((one) => one !== null);
    const picked = { flags, unread: parents === null && patterns.some(standsForName) };
    if (patterns.length > 0 ? read.length === 0 : parents === null && !everyone) return { ...picked, rows: [] };
    const full = flags.has("f"), invert = flags.has("v");
    const hits = (row: HostProcess, pattern: LinePattern): boolean => matches(pattern, full ? row.line : row.name)
      // Without a live table a pattern counts only because of the app's own name in it.
      && (view().live || !full || !matches(pattern, row.line.split(row.name).join(UNREAD)));
    const skipsAncestors = host.platform === "darwin" && !flags.has("a") && !invert;
    return { ...picked, rows: view().rows.filter((row) => !(skipsAncestors && view().ancestors.has(row.pid)) && (parents === null || parents.has(String(row.ppid)))
      && (patterns.length === 0 || read.some((one) => hits(row, one)) !== invert)) };
  };
  /** killall and pidof: whole names. null as above. */
  const pickedByName = (words: readonly string[]): Picked | null => {
    const mac = host.platform === "darwin", names: string[] = [];
    let regex = false, ignoreCase = false, everyone = false;
    for (let k = 0; k < words.length; k += 1) {
      const word = words[k]!;
      if (word === "--") { names.push(...words.slice(k + 1)); break; }
      const signal = word.startsWith("-") ? signalOf(word) : null;
      if (!word.startsWith("-") || word === "-") names.push(word);
      else if (signal) { if (HARMLESS_SIGNALS.has(signal)) return null; }
      // macOS -s only shows what it would signal.
      else if (word === "-s" || word === "--signal") { if (mac || HARMLESS_SIGNALS.has(signalOf(words[k += 1] ?? "") ?? "0")) return null; }
      else if (/^(?:-[ldtnoy]|-help|--(?:list|help|version|ns|older-than|younger-than))$/.test(word)) return null;
      else if (/^(?:-m|-r|--regexp)$/.test(word)) regex = true;
      else if (word === "--ignore-case" || (word === "-I" && !mac)) ignoreCase = true;
      else if (word === "-c") names.push(words[k += 1] ?? "");
      else if (word === "-u" || word === "--user") { if (SYSTEM_USER.test(words[k += 1] ?? "")) return null; everyone = true; }
    }
    const options: PatternOptions = { literal: !regex, exact: !regex, ignoreCase };
    const read = names.filter((one) => !one.includes(UNREAD)).map((one) => patternOf(regex ? one : one.replace(/^.*\//, ""), options)).filter((one) => one !== null);
    const rows = names.length === 0 ? (everyone ? view().rows : []) : view().rows.filter((row) => read.some((one) => matches(one, row.name)));
    return { rows, flags: new Set(), unread: names.some(standsForName) };
  };
  const signals = (picked: Picked | null): Values => {
    if (picked) { endsRows(picked.rows, picked.flags.has("n") || picked.flags.has("o")); if (picked.unread) ends(standing()); }
    return NOTHING;
  };
  const kill = (rest: readonly Values[]): Values => {
    const [first = "", second = ""] = [rest[0]?.list[0], rest[1]?.list[0]];
    if (/^(?:-l|-L|--list)$/.test(first)) return NOTHING;
    const spelled = /^(?:-s|-n|--signal)$/.test(first);
    const signal = signalOf(spelled ? second : first.startsWith("-") ? first : "?");
    if (signal && HARMLESS_SIGNALS.has(signal)) return NOTHING;
    for (const one of rest.slice(spelled ? 2 : signal ? 1 : 0)) {
      if (one.list.includes("-1")) endsRows(view().rows); // every process of the user
      endsPids(mapped(one, (word) => word === "-1" ? [] : word));
    }
    return NOTHING;
  };

  /* ── programs that name an app ── */
  const osascript = (rest: readonly Values[], input: Values): Values => {
    const scripts: Values[] = [], operands: string[] = [];
    for (let k = 0; k < rest.length; k += 1) {
      const word = rest[k]!.list[0]!;
      if (word === "-e") scripts.push(rest[k += 1] ?? NOTHING);
      else if (word === "-l" || word === "-s") k += 1;
      else if (!word.startsWith("-") || word === "-") operands.push(word);
    }
    let texts = scripts.length > 0 ? [""] : operands.length === 0 || operands[0] === "-" ? [input.list.join("\n")] : [];
    for (const one of scripts) texts = texts.flatMap((before) => one.list.map((now) => `${before}\n${now}`)).slice(0, 64);
    for (const text of texts.map((one) => one.slice(0, 20_000))) {
      for (const match of text.matchAll(/do shell script\s+"((?:[^"\\]|\\.)*)"/gi)) runText(match[1]!.replace(/\\(["\\])/g, "$1"));
      const apps = appsOfScript(text);
      // A name kept in a list or a property of the script is quoted somewhere in it.
      if (apps.quits.includes(UNREAD)) for (const match of text.matchAll(/"([^"\\]+)"/g)) endsNamed(match[1]!);
      apps.quits.forEach(endsNamed);
      if (!/\bis\s+(?:not\s+)?running\b|\.running\(/.test(text)) for (const name of apps.starts) starts(name);
    }
    return NOTHING;
  };
  const open = (rest: readonly Values[]): Values => {
    const names: string[] = [];
    let fresh = false, chosen = false;
    for (let k = 0; k < rest.length; k += 1) {
      const word = rest[k]!.list[0]!;
      if (word === "--args") break;
      if (!word.startsWith("-") || word === "-") { if (!chosen && /\.app\/*$/.test(word)) names.push(...rest[k]!.list); continue; }
      if (word.startsWith("--")) { if (/^--(?:env|stdin|stdout|stderr|arch|url)$/.test(word)) k += 1; continue; }
      const [, letters = "", by, attached] = /^-([^ab]*)([ab])?([\s\S]*)$/.exec(word)!;
      if (letters.includes("R")) return NOTHING; // shows it in Finder
      if (letters.includes("n")) fresh = true;
      if (by) { chosen = true; names.push(...(attached ? [attached] : rest[k += 1]?.list ?? [])); }
      else if (/[us]$/.test(letters)) k += 1;
    }
    for (const name of names) starts(name, fresh);
    return NOTHING;
  };
  const taskkill = (rest: readonly Values[]): Values => {
    for (let k = 0; k < rest.length; k += 1) {
      const flag = rest[k]!.list[0]!.replace(/^\/{1,2}|^-/, "/").toLowerCase();
      if (flag === "/im") rest[k + 1]?.list.forEach(endsImage);
      else if (flag === "/fi") endsImage(/^imagename\s+eq\s+(.+)$/i.exec(rest[k + 1]?.list[0] ?? "")?.[1] ?? "");
    }
    return NOTHING;
  };
  const wmic = (words: readonly string[]): Values => {
    const text = words.join(" "), name = /name\s*(?:=|like)\s*['"]?([^'"\s)]+)/i.exec(text)?.[1];
    if (name && /\b(?:delete|terminate)\b/i.test(text)) endsImage(name.replace(/%/g, "*"));
    return NOTHING;
  };
  const powershell = (words: readonly string[], input: Values): Values => {
    const encoded = words.findIndex((word) => /^-e(?:nc(?:odedcommand)?)?$/i.test(word));
    const given = words.slice(words.findIndex((word) => /^-c(?:ommand)?$/i.test(word)) + 1);
    const text = encoded >= 0 ? Buffer.from(words[encoded + 1] ?? "", "base64").toString("utf16le")
      : given.every((word) => word.startsWith("-")) ? input.list.join("\n") : given.join(" "); // `-Command -` reads its input
    ends(powershellEnds(text.slice(0, 20_000), standing));
    return NOT_READ;
  };

  /* ── programs that run other commands ── */
  const wrapped = (program: string, rest: readonly Values[], input: Values, deciding: number): Values => {
    const before = clean;
    let k = 0, operand = WRAPPING_OPERAND.has(program), empty = false, dirty = false, split = false;
    for (; k < rest.length && !split; k += 1) {
      const word = rest[k]!.list[0]!;
      if (word.startsWith("-")) {
        if ((program === "command" || program === "builtin") && /^-[vV]/.test(word)) return NOT_READ; // looks it up
        if (program === "env" && /^-(?:i\w*|-ignore-environment)?$/.test(word)) empty = true;
        if (program === "env" && /^(?:-S|--split-string)$/.test(word)) split = true;
        else if (WRAPPING[program]?.test(word)) k += 1;
      } else if (/^[A-Za-z_]\w*=/.test(word) || (program === "env" && word.includes(UNREAD))) { if (program === "env" && !HARMLESS_ENV.test(word)) dirty = true; }
      else if (operand) operand = false;
      else break;
    }
    if (k >= rest.length) return NOT_READ; // `env` alone prints what it was given
    clean = !dirty && (empty || clean);
    const out = split ? runText(rest.slice(k).map((one) => one.list[0]).join(" "), input) : run(rest.slice(k), input, deciding);
    clean = before;
    return out;
  };
  const xargs = (rest: readonly Values[], input: Values, deciding: number): Values => {
    let k = 0, holder: string | undefined, whole = false;
    for (; k < rest.length && rest[k]!.list[0]!.startsWith("-"); k += 1) {
      const word = rest[k]!.list[0]!;
      if (/^-[IJ]/.test(word)) holder = word.slice(2) || (rest[k += 1]?.list[0] ?? "{}");
      else if (/^(?:-i|--replace)/.test(word)) holder = word.replace(/^(?:-i|--replace=?)/, "") || "{}";
      else if (word === "-0" || word === "--null") whole = true;
      else if (/^(?:-[nLPsERda]|--max-args|--max-procs|--delimiter)$/.test(word)) k += 1;
    }
    const target = rest.slice(k), fed = whole || holder !== undefined ? input : pieces(input);
    if (target.length === 0) return input;
    if (holder === undefined) return run([...target, fed], NOTHING, deciding);
    const place = holder;
    const filled = (one: Values): Values => one.list.some((text) => text.includes(place))
      ? { ...joined([one, fed]), list: one.list.flatMap((text) => text.includes(place) ? fed.list.map((value) => text.split(place).join(value)) : [text]) } : one;
    return run(target.map(filled), NOTHING, deciding);
  };
  const shell = (rest: readonly Values[], input: Values): Values => {
    const words = rest.flatMap((one) => one.list);
    if (words.some((word) => /^-[a-z]+$/.test(word) && word.includes("n"))) return NOTHING; // checks the syntax, runs nothing
    const at = rest.findIndex((one) => /^-[A-Za-z]+$/.test(one.list[0]!) && one.list[0]!.includes("c"));
    // Without `-c` a shell reads its commands from its input; a script file is not opened.
    if (at < 0) return words.every((word) => word.startsWith("-")) ? runText(input.list.join("\n")) : NOT_READ;
    return withPositional(rest.slice(at + 3), () => joined((rest[at + 1]?.list ?? []).map((text) => runText(text, input))));
  };
  const find = (rest: readonly Values[]): Values => {
    const at = rest.findIndex((one) => /^-(?:exec|execdir|ok|okdir)$/.test(one.list[0]!));
    if (at < 0) return NOT_READ;
    const end = rest.findIndex((one, k) => k > at && /^[;+]$/.test(one.list[0]!));
    return run(rest.slice(at + 1, end < 0 ? undefined : end).map((one) => mapped(one, (text) => text.split("{}").join(UNREAD))), NOTHING, 0);
  };

  /* ── programs that hand text on ── */
  const readNames = (program: string, words: readonly string[], input: Values): Values => {
    const names: string[] = [];
    const valued = program === "read" ? /^-[pdntuN]$/ : /^-[dnOscCu]$/;
    for (let k = 0; k < words.length; k += 1) { if (valued.test(words[k]!)) k += 1; else if (!words[k]!.startsWith("-")) names.push(words[k]!); }
    const separators = vars.get("IFS")?.list[0]?.replace(/[\s\]\\^-]/g, "");
    const fields = (line: string): string[] => line.trim().split(separators ? new RegExp(`[${separators}]`) : /\s+/);
    const source = input === NOTHING ? NOT_READ : input;
    const whole = program !== "read" || words.some((word) => /^-\w*a$/.test(word));
    names.forEach((name, k) => assign(name, whole ? pieces(source) : mapped(source, (line) => k === names.length - 1 ? fields(line).slice(k).join(" ") : fields(line)[k] ?? "")));
    return NOTHING;
  };
  const said = (rest: readonly Values[]): Values => {
    const words = /^-[neE]+$/.test(rest[0]?.list[0] ?? "") ? rest.slice(1) : rest;
    return words.every((one) => one.list.length === 1) ? { ...joined(words), list: words.map((one) => one.list[0]).join(" ").split("\n") } : joined(words);
  };
  const printed = (rest: readonly Values[]): Values => {
    const format = (rest[0]?.list[0] ?? "").replace(/\\n/g, "\n");
    const lines = rest.length > 1 ? mapped(joined(rest.slice(1)), (one) => format.replace(/%[-\d]*[sdq]/, () => one)) : { list: [format] };
    return mapped(lines, (one) => one.split("\n").filter(Boolean));
  };
  const translated = (words: readonly string[], input: Values): Values => {
    const isBreak = (word: string | undefined): boolean => word === "\n" || word === "\\n";
    if (words[0] === " " && isBreak(words[1])) return pieces(input);
    return words[0] === "-d" || words[0] === "-s" || isBreak(words[0]) ? input : lost(input);
  };
  const cut = (words: readonly string[], input: Values): Values => {
    const text = words.join(" "), field = /-f\s*(\d+)(?![,\d-])/.exec(text)?.[1], by = /-d(?: ?)(.)/.exec(text)?.[1] ?? "\t";
    return field ? mapped(input, (one) => one.split(by)[Number(field) - 1] ?? "") : lost(input);
  };
  const awk = (words: readonly string[], input: Values): Values => {
    const given = new Map<string, string>();
    let k = 0;
    for (; words[k] === "-v"; k += 2) { const [name = "", ...value] = (words[k + 1] ?? "").split("="); given.set(name, value.join("=")); }
    const out = words.length === k + 1 ? awkLines(words[k]!, given, input.list) : null;
    return out ? { ...input, list: out.lines, ...(out.ends ? { some: true } : {}) } : lost(input);
  };
  const baseNames = (rest: readonly Values[]): Values => mapped(rest[0] ?? NOT_READ, (one) => {
    const name = withoutEndSlashes(one).replace(/^.*\//, ""), suffix = rest[1]?.list[0];
    return suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  });
  /** A condition that only asks whether a pid is there says nothing about which process it is. */
  const asksOnlyPresence = (program: string, words: readonly string[], stages: number): boolean => {
    if (SAYING.has(program) || SILENT.has(program) || program === "kill" || program === "read") return true;
    if (program === "ps" || program === "pgrep") return stages === 1;
    const operands = words.filter((word) => !/^(?:!|\]\]?)$/.test(word));
    return /^(?:\[\[?|test)$/.test(program) && (operands.length <= 1 || /^-[nz]$/.test(operands[0]!) || operands.includes(RUN_PID));
  };

  const run = (given: readonly Values[], input: Values, deciding: number): Values => {
    if (quit) return NOTHING;
    step();
    const [head, ...rest] = given.filter((one) => one.list.length > 0);
    if (!head) return NOTHING;
    const name = head.list[0]!, program = programName(name), words = rest.flatMap((one) => one.list);
    const body = functions.get(name);
    if (body) {
      if (depth >= 6) return NOT_READ;
      depth += 1;
      // A body that shifts walks its arguments one by one, so every one of them can be any of them.
      const any = joined(rest), every = JSON.stringify(body).includes('"shift"') ? rest.map(() => any) : rest;
      const out = withPositional(every, () => runList(body, input));
      depth -= 1;
      return out;
    }
    if (Object.prototype.hasOwnProperty.call(WRAPPING, program)) return wrapped(program, rest, input, deciding);
    if (program === "xargs") return xargs(rest, input, deciding);
    if (deciding > 0 && !asksOnlyPresence(program, words, deciding)) {
      given.forEach(testedNow);
      if (GREPS.has(program) || AWKS.has(program) || SEDS.has(program)) testedNow(input);
    }
    if (SILENT.has(program)) return NOTHING;
    if (PASSING.has(program)) {
      const names = words.filter((word) => !word.startsWith("-"));
      return names.length > 0 ? joined(names.map((one) => files.get(one) ?? NOT_READ)) : input;
    }
    if (GREPS.has(program)) return { ...input, list: grepLines(program, words, input.list) ?? [UNREAD] };
    if (AWKS.has(program)) return awk(words, input);
    if (SEDS.has(program)) return words.length === 1 && /^s([/|#])(?:\^|\$|\\s|\[\[:space:\]\]| |\*|\+)+\1\1g?$/.test(words[0]!) ? mapped(input, (one) => one.trim()) : lost(input);
    if (SHELL_INTERPRETERS.has(program) || program === "su") return shell(rest, input);
    // A Windows path in double quotes loses its backslashes, so these two are matched by the end of the word.
    if (program.endsWith("taskkill")) return taskkill(rest);
    if (program.endsWith("wmic")) return wmic(words);
    switch (program) {
      case "pkill": return signals(pickedByPattern(words, true));
      case "killall": return signals(pickedByName(words));
      case "kill": return kill(rest);
      case "pgrep": {
        const picked = pickedByPattern(words, false);
        if (!picked || picked.unread) return lookup([UNREAD]);
        const { flags } = picked, linux = host.platform !== "darwin";
        const line = (row: HostProcess): string => linux && flags.has("a") || flags.has("l") && flags.has("f") ? ` ${row.line}` : flags.has("l") ? ` ${row.name}` : "";
        return flags.has("q") ? NOTHING : lookup(picked.rows.map((row) => `${row.pid}${line(row)}`), flags.has("n") || flags.has("o"));
      }
      case "pidof": return lookup(pickedByName(words.filter((word) => !word.startsWith("-")))?.rows.map((row) => String(row.pid)) ?? [UNREAD]);
      case "ps": {
        const lines = words.some((word) => word.includes(UNREAD)) ? null : psLines(words, view().rows, host.platform);
        const asked = joined(rest);
        return asked.from ? { ...asked, list: lines ?? [UNREAD] } : lookup(lines ?? [UNREAD]);
      }
      case "osascript": return osascript(rest, input);
      case "open": return open(rest);
      case "eval": return runText(words.join(" "), input);
      case "trap": return joined((rest[0]?.list ?? []).map((text) => runText(text)));
      case "hyperfine": case "watch": return joined(words.filter((word) => /\s/.test(word)).map((word) => runText(word.replace(/^--\w[\w-]*=/, ""))));
      case "parallel": {
        const at = rest.findIndex((one) => one.list[0] === ":::");
        return at > 0 ? run([...rest.slice(0, at), joined(rest.slice(at + 1))], NOTHING, 0) : NOT_READ;
      }
      case "find": case "gfind": return find(rest);
      case "launchctl": return words[0] === "asuser" ? run(rest.slice(2), input, deciding) : NOT_READ;
      case "cmd": { const at = words.findIndex((word) => /^\/{1,2}[ck]$/i.test(word)); return at >= 0 ? runText(words.slice(at + 1).join(" "), input) : NOT_READ; }
      case "pwsh": case "powershell": return powershell(words, input);
      case "set": { const at = rest.findIndex((one) => one.list[0] === "--"); if (at >= 0) positional = rest.slice(at + 1); return NOTHING; }
      case "export": case "declare": case "local": case "readonly": case "typeset":
        for (const one of rest) {
          const read = /^([A-Za-z_]\w*)(\+?)=/.exec(one.list[0]!);
          if (read) assign(read[1]!, { ...one, list: one.list.map((text) => text.slice(text.indexOf("=") + 1)) }, read[2] === "+");
        }
        return NOTHING;
      case "read": case "mapfile": case "readarray": return readNames(program, words, input);
      case "echo": return said(rest);
      case "printf": return printed(rest);
      case "basename": return baseNames(rest);
      case "tee": for (const word of words) files.set(word, input); return input;
      case "head": case "tail": return { ...input, some: input.some || input.list.length > 1 };
      case "tr": return translated(words, input);
      case "cut": return cut(words, input);
      default: return lost(joined(rest));
    }
  };

  try {
    const line = command.slice(0, 1_000_000);
    lineTokens = readShell(line, lifts).tokens;
    const bodies = [...lineTokens, ...lifts.flatMap((one) => one.kind === "run" ? one.tokens : [])];
    runList(parseShell(lineTokens), NOTHING);
    if (host.platform === "win32" && !bash) ends(powershellEnds(withoutBodies(line, bodies).slice(0, 20_000), standing));
  } catch { /* a line this cannot finish reading is let through */ }
  const app = quit ?? launch;
  return app ? { act: quit ? "quit" : "launch", app } : null;
}

/** A line without its here-documents' bodies: they are what it writes or hands on, not what it runs. */
function withoutBodies(line: string, tokens: readonly ShellToken[]): string {
  let out = "", at = 0;
  for (const body of tokens.flatMap((one) => "io" in one && one.body?.text === line ? [one.body] : []).sort((a, b) => a.start - b.start)) {
    if (body.start >= at) { out += line.slice(at, body.start); at = body.end; }
  }
  return out + line.slice(at);
}

/** The app a PowerShell text ends by its image name: Stop-Process, `.Kill()`, a CIM terminate, fed by a literal, a variable, a loop or a Get-Process pipe. */
function powershellEnds(text: string, standing: () => OwnerAppId | null): OwnerAppId | null {
  /** Image names a variable can stand for; null: something this does not read. */
  const held = new Map<string, string[] | null>();
  let found: OwnerAppId | null = null;
  const ends = (names: readonly string[] | null): void => { for (const name of names ?? []) found ??= name === UNREAD ? standing() : appOfImage(name); };
  /** Calls `at` for every character outside quotes, with the bracket depth it stands at. */
  const scan = (source: string, at: (ch: string, i: number, depth: number) => void): void => {
    inTime();
    let depth = 0, quote = "";
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i]!;
      if (quote) { if (ch === quote) quote = ""; continue; }
      if (ch === "'" || ch === '"') { quote = ch; continue; }
      if (ch === ")" || ch === "}") depth -= 1;
      at(ch, i, depth);
      if (ch === "(" || ch === "{") depth += 1;
    }
  };
  const split = (source: string, by: RegExp): string[] => {
    const out: string[] = [];
    let from = 0;
    scan(source, (ch, i, depth) => { if (depth <= 0 && by.test(ch)) { out.push(source.slice(from, i)); from = i + 1; } });
    return [...out, source.slice(from)].map((one) => one.trim()).filter(Boolean);
  };
  /** The text of every outermost group of one kind of bracket. */
  const groups = (source: string, open: "(" | "{"): string[] => {
    const out: string[] = [], close = open === "(" ? ")" : "}";
    let from = 0;
    scan(source, (ch, i, depth) => { if (depth === 0 && ch === open) from = i + 1; else if (depth === 0 && ch === close) out.push(source.slice(from, i)); });
    return out;
  };
  const listed = (source: string): string[] | null => {
    const out: string[] = [];
    for (const piece of split(source.trim().replace(/^@?\(([\s\S]*)\)$/, "$1"), /,/)) {
      const name = /^"?\$\{?(\w+)\}?(?:\.exe)?"?$/i.exec(piece)?.[1]?.toLowerCase();
      if (name === undefined) { out.push(piece.replace(/^(['"])([\s\S]*)\1$/, "$2")); continue; }
      const known = held.get(name);
      if (known === null) return null;
      out.push(...(known ?? [UNREAD]));
    }
    return out;
  };
  /** The words after a parameter, up to the next one. */
  const parameter = (source: string, name: RegExp): string | null => {
    const words = split(source, /\s/), at = words.findIndex((word) => name.test(word));
    const end = words.findIndex((word, k) => k > at && word.startsWith("-"));
    return at < 0 ? null : words.slice(at + 1, end < 0 ? undefined : end).join(" ");
  };
  const operand = (source: string, unset: string[] | null = [UNREAD]): string[] | null => {
    const inner = /^\(([\s\S]*)\)(?:\.\w+)?$/.exec(source)?.[1];
    if (inner !== undefined) return pipeline(inner);
    const name = /^\$(\w+)(?:\[\d+\])?(?:\.\w+)?$/.exec(source)?.[1]?.toLowerCase();
    if (name === undefined) return listed(source);
    return held.has(name) ? held.get(name)! : unset;
  };
  const NAME = /^-(?:n|na|nam|name|processname)$/i;
  const ENDING_CALL = /^(\([\s\S]*\)|\$\w+(?:\[\d+\])?|\[[\w.]+\]::GetProcessesByName\([^)]*\))\s*\.\s*(?:Kill|CloseMainWindow|Terminate)\s*\(/i;
  /** Only a test of the name is read; a test of the path, the id or anything else picks processes this cannot tell. */
  const filtered = (test: string): string[] | null => {
    const inner = test.trim().replace(/^\{/, "").replace(/\}$/, "").trim();
    const [, by = "", value = ""] = /^(?:\$_\.)?(?:process)?name\s+-(eq|ieq|ceq|like|ilike|match|imatch|in)\s+([\s\S]*)$/i.exec(inner) ?? [];
    if (!by || /\s-(?:and|or)\s/i.test(value)) return null;
    const names = listed(value);
    return names && /match$/i.test(by) ? names.flatMap((one) => one.split("|").map((name) => `*${name.replace(/^\^|\$$/g, "")}*`)) : names;
  };
  /** Judges one pipeline and gives the processes it ends with. */
  const pipeline = (source: string): string[] | null => {
    let now: string[] | null = null;
    for (const part of split(source, /\|/)) {
      const call = ENDING_CALL.exec(part)?.[1];
      if (call) { ends(operand(call)); continue; }
      const word = /^[\w?%-]+/.exec(part)?.[0].toLowerCase() ?? "", rest = part.slice(word.length).trim();
      switch (word) {
        case "get-process": case "gps": case "ps": {
          const words = split(rest, /\s/), flag = words.findIndex((one) => one.startsWith("-"));
          const name = parameter(rest, NAME) ?? words.slice(0, flag < 0 ? undefined : flag).join(" ");
          now = /^-id\b/i.test(rest) ? null : name ? listed(name) : ["*"];
          break;
        }
        case "get-ciminstance": case "gcim": case "get-wmiobject": case "gwmi": {
          const name = /name\s*(?:=|like)\s*['"]?([^'"]+)/i.exec(rest)?.[1];
          now = name ? [name.replace(/%/g, "*")] : /win32_process/i.test(rest) ? ["*"] : null;
          break;
        }
        case "where-object": case "where": case "?": now = now && filtered(rest); break;
        case "select-object": case "select": case "sort-object": case "sort": break;
        case "foreach-object": case "foreach": case "%":
          held.set("_", now);
          if (/^(?:-MemberName\s+)?(?:Kill|CloseMainWindow|Terminate)\b/i.test(rest)) ends(now);
          groups(rest, "{").forEach(statements);
          now = null;
          break;
        case "stop-process": case "spps": case "kill": {
          const name = parameter(rest, NAME), id = parameter(rest, /^-id$/i);
          const given = id ?? parameter(rest, /^-inputobject$/i) ?? split(rest, /\s/).find((one) => !one.startsWith("-"));
          // Only -Name is given a name. Anything else is a pid or a process: a number, or a variable nothing was put in (every `kill $PID` of a Bash line), names no app.
          const names = name !== null ? listed(name) : given ? (/^[($]/.test(given) ? operand(given, null) : null) : now;
          // A pid that cannot be read is no name.
          ends(id !== null && names?.includes(UNREAD) ? null : names);
          now = null;
          break;
        }
        case "invoke-cimmethod": case "remove-ciminstance": case "remove-wmiobject":
          if (word !== "invoke-cimmethod" || /terminate/i.test(rest)) ends(now);
          now = null;
          break;
        default:
          if (/^\[[\w.]+\]::GetProcessesByName\(/i.test(part)) now = listed(groups(part, "(")[0] ?? "");
          else now = /^[($'"@]/.test(part) ? operand(part) : null;
      }
    }
    return now;
  };
  const statements = (source: string): void => {
    for (const statement of split(source, /[;\n]/)) {
      if (found) return;
      const over = /^foreach\s*\(/i.test(statement) ? /^\s*\$(\w+)\s+in\s+([\s\S]+)$/i.exec(groups(statement, "(")[0] ?? "") : null;
      const assigned = /^\$(\w+)\s*=\s*([\s\S]+)$/.exec(statement);
      if (over) { held.set(over[1]!.toLowerCase(), listed(over[2]!) ?? operand(over[2]!.trim())); groups(statement, "{").forEach(statements); }
      else if (assigned) held.set(assigned[1]!.toLowerCase(), pipeline(assigned[2]!));
      else if (/^(?:(?:if|elseif|else|try|catch|finally|while|do|function)\b|&)/i.test(statement)) [...groups(statement, "("), ...groups(statement, "{")].forEach(statements);
      else pipeline(statement);
    }
  };
  statements(text.replace(/^[ \t]*#.*$/gm, ""));
  return found;
}

/**
 * The refusals that hold in every mode, full access included, before any card, stored rule or relay. Every gate asks this one function: the arbiter (tool-approval.ts)
 * and the CLI hooks. null when the call is not one of them.
 */
export function refusedInEveryMode(ask: { command?: unknown; kind?: unknown; detail?: unknown; arguments?: unknown; tool?: unknown }, host: OwnerAppHost): ApprovalRefusal | null {
  if (askRegistersOsScheduler(ask)) return { action: "os_scheduler", cause: "app_owns_schedules" };
  // "Bash" is Claude Code's tool by that name; the arbiter's "bash" can be PowerShell on Windows.
  const touch = typeof ask.command === "string" ? shellCommandTouchesOwnerApp(ask.command, host, ask.tool === "Bash") : null;
  if (!touch) return null;
  return touch.act === "quit" ? { action: "quit_owner_app", cause: "owner_is_using_app" } : { action: "launch_owner_app", cause: "run_environment" };
}
