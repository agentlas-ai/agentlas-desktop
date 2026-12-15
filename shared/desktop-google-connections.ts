export const DESKTOP_GOOGLE_CONNECTION_IDS = ["google-drive-files", "gmail-read", "gmail-send"] as const;
export type DesktopGoogleConnectionId = typeof DESKTOP_GOOGLE_CONNECTION_IDS[number];

export function requiresGmailDataUseConsent(id: DesktopGoogleConnectionId): id is "gmail-read" | "gmail-send" {
  return id === "gmail-read" || id === "gmail-send";
}

export type DesktopGoogleConnectionState = "not_connected" | "connected" | "reconnect" | "saved";

export type DesktopGoogleConnectionAccount = {
  accountId: string;
  accountLabel?: string;
  state: DesktopGoogleConnectionState;
};

export type DesktopGoogleConnection = {
  id: DesktopGoogleConnectionId;
  state: DesktopGoogleConnectionState;
  available: boolean;
  accountLabel?: string;
  accounts?: DesktopGoogleConnectionAccount[];
};

export type DesktopGoogleConnectionPhase = "starting" | "waiting" | "completing";

export type DesktopGoogleConnectionStartOptions = {
  refreshPicker?: boolean;
  accountId?: string;
  addAccount?: true;
  dataUseAcknowledged?: true;
};

export type DesktopGoogleConnectionsSnapshot = {
  status: "ready" | "signed_out" | "unavailable";
  connections: DesktopGoogleConnection[];
  pending: { id: DesktopGoogleConnectionId; phase: DesktopGoogleConnectionPhase; accountId?: string } | null;
  notice: { id: DesktopGoogleConnectionId; code: string; accountId?: string; addedAccount?: true } | null;
};

export interface DesktopGoogleConnectionsBridge {
  read(): Promise<DesktopGoogleConnectionsSnapshot>;
  start(id: DesktopGoogleConnectionId, options?: boolean | DesktopGoogleConnectionStartOptions): Promise<void>;
  cancel(): Promise<void>;
  onChanged(handler: () => void): () => void;
}
