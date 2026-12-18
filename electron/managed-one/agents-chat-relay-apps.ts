/**
 * Data table of the assistant apps the cloud computer can nudge (agents-chat-relay.ts): app kind -> site, how "signed in" and "signed out"
 * look, where a turn is typed and sent, and where the connector settings are. One row per app; the runner has no branch per app.
 * The app kinds are the server's (web: src/lib/agents-chat/cloud-relay.ts CLOUD_RELAY_APPS).
 *
 * NOT VERIFIED against the live sites: the selectors below are the publicly known shapes of these pages and were not exercised
 * with a signed-in account. A selector that no longer matches ends in a closed failure code (site_unavailable, composer_missing,
 * connector_form_unknown), never in a guess. Selector lists are tried in order; the first visible match is used.
 */
export interface AgentsChatRelayApp {
  /** Everything typed or clicked happens on this origin only. */
  origin: string;
  /** Where a new conversation starts. */
  newConversationUrl: string;
  /** A conversation's own address: remembered after the first send and opened again for every later one. */
  conversationUrl: RegExp;
  /** Hosts and paths that are the provider's sign-in. */
  signInHosts: readonly string[];
  signInPath: RegExp;
  /** Visible only when signed out. */
  signedOut: readonly string[];
  /** A check only a person can pass (CAPTCHA, bot check). Never touched. */
  challenge: readonly string[];
  challengeTitle: RegExp;
  composer: readonly string[];
  send: readonly string[];
  /** Visible while the app is still answering the turn before. */
  busy: readonly string[];
  /** The owner's own messages in the conversation. */
  userMessage: readonly string[];
  connect: {
    settingsUrl: string;
    /** Ordered steps that add a custom connector. `fill` values: "mcpUrl" = our MCP address, "name" = the connector's display name. */
    steps: ReadonlyArray<{ action: "click"; selectors: readonly string[] } | { action: "fill"; selectors: readonly string[]; value: "mcpUrl" | "name" }>;
    /** The provider's own consent or trust controls. Seeing one stops the job: only the person may accept it. */
    providerConsent: readonly string[];
  };
}

const CHALLENGE = Object.freeze(["iframe[src*='challenges.cloudflare.com']", "#challenge-form", "#cf-challenge-running", "iframe[src*='recaptcha']", "iframe[src*='hcaptcha.com']", "[data-testid='arkose-challenge']"]);
const CHALLENGE_TITLE = /^(?:just a moment|attention required|verify you are human|access denied)/iu;

export const AGENTS_CHAT_RELAY_APPS: Readonly<Record<string, AgentsChatRelayApp>> = Object.freeze({
  chatgpt: Object.freeze({
    origin: "https://chatgpt.com",
    newConversationUrl: "https://chatgpt.com/",
    conversationUrl: /^https:\/\/chatgpt\.com\/c\/[A-Za-z0-9-]{8,64}$/u,
    signInHosts: Object.freeze(["auth.openai.com", "auth0.openai.com", "accounts.google.com", "appleid.apple.com", "login.microsoftonline.com", "login.live.com"]),
    signInPath: /^\/(?:auth|login|log-in|signup)(?:\/|$)/u,
    signedOut: Object.freeze(["[data-testid='login-button']", "[data-testid='signup-button']", "a[href^='/auth/login']"]),
    challenge: CHALLENGE, challengeTitle: CHALLENGE_TITLE,
    composer: Object.freeze(["#prompt-textarea", "div.ProseMirror[contenteditable='true']", "textarea[data-testid='prompt-textarea']"]),
    send: Object.freeze(["button[data-testid='send-button']", "button[aria-label='Send prompt']", "button[aria-label='Send message']"]),
    busy: Object.freeze(["button[data-testid='stop-button']", "button[aria-label='Stop streaming']"]),
    userMessage: Object.freeze(["[data-message-author-role='user']"]),
    connect: Object.freeze({
      settingsUrl: "https://chatgpt.com/#settings/Connectors",
      steps: Object.freeze([
        { action: "click", selectors: Object.freeze(["[data-testid='create-connector-button']", "button[aria-label='Create connector']", "button[aria-label='Add custom connector']"]) },
        { action: "fill", selectors: Object.freeze(["input[name='name']", "input[placeholder*='name' i]"]), value: "name" },
        { action: "fill", selectors: Object.freeze(["input[name='url']", "input[name='mcp_url']", "input[type='url']", "input[placeholder*='https://']"]), value: "mcpUrl" },
        { action: "click", selectors: Object.freeze(["[data-testid='connector-create-submit']", "button[type='submit']"]) },
      ] as const),
      providerConsent: Object.freeze(["input[type='checkbox'][name*='trust' i]", "[data-testid*='trust']", "[data-testid*='consent']", "[role='dialog'] input[type='checkbox']"]),
    }),
  }),
  claude: Object.freeze({
    origin: "https://claude.ai",
    newConversationUrl: "https://claude.ai/new",
    conversationUrl: /^https:\/\/claude\.ai\/chat\/[A-Za-z0-9-]{8,64}$/u,
    signInHosts: Object.freeze(["accounts.google.com", "appleid.apple.com", "login.microsoftonline.com"]),
    signInPath: /^\/(?:login|logout|magic-link|signup|onboarding)(?:\/|$)/u,
    signedOut: Object.freeze(["[data-testid='login-with-google']", "input[data-testid='email']", "form[action*='login']"]),
    challenge: CHALLENGE, challengeTitle: CHALLENGE_TITLE,
    composer: Object.freeze(["[data-testid='chat-input']", "fieldset div.ProseMirror[contenteditable='true']", "div.ProseMirror[contenteditable='true']"]),
    send: Object.freeze(["button[aria-label='Send message']", "button[aria-label='Send Message']", "[data-testid='send-button']"]),
    busy: Object.freeze(["button[aria-label='Stop response']", "button[aria-label='Stop Response']"]),
    userMessage: Object.freeze(["[data-testid='user-message']"]),
    connect: Object.freeze({
      settingsUrl: "https://claude.ai/settings/connectors",
      steps: Object.freeze([
        { action: "click", selectors: Object.freeze(["[data-testid='add-custom-connector']", "button[aria-label='Add custom connector']"]) },
        { action: "fill", selectors: Object.freeze(["input[name='name']", "input[placeholder*='name' i]"]), value: "name" },
        { action: "fill", selectors: Object.freeze(["input[name='url']", "input[type='url']", "input[placeholder*='https://']"]), value: "mcpUrl" },
        { action: "click", selectors: Object.freeze(["[data-testid='add-connector-submit']", "button[type='submit']"]) },
      ] as const),
      providerConsent: Object.freeze(["[data-testid*='consent']", "[data-testid*='trust']", "[role='dialog'] input[type='checkbox']"]),
    }),
  }),
});

/** Our own connector: the MCP address (always on the bootstrap's web origin) and what our own consent page looks like. */
export const AGENTS_CHAT_CONNECTOR = Object.freeze({
  name: "Agentlas Agents Chat",
  mcpPath: "/api/agents-chat/mcp",
  consentPath: "/api/agents-chat/authorize",
  /**
   * Our consent page (web: agents-chat-relay/consent.ts): one field takes a room invitation or, for a connector friend, the single-use
   * reference a connect job carries. `review` submits the field, `approve` is the button of the page that follows.
   */
  invitationField: Object.freeze(["textarea[name='invitation']"]),
  review: Object.freeze(["button[name='action'][value='review']"]),
  approve: Object.freeze(["button[name='action'][value='approve']"]),
  /** The reference's shape (web: src/lib/agents-chat/links.ts friendTicketShape). Anything else is not typed anywhere. */
  reference: /^acf_[A-Za-z0-9_-]{43}$/u,
});
