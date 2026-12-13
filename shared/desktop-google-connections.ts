export const DESKTOP_GOOGLE_CONNECTION_IDS = ["google-drive-files", "gmail-read", "gmail-send"] as const;
export type DesktopGoogleConnectionId = typeof DESKTOP_GOOGLE_CONNECTION_IDS[number];

export type DesktopGoogleConnection = {
  id: DesktopGoogleConnectionId;
  state: "not_connected" | "connected" | "reconnect" | "saved";
  available: boolean;
  accountLabel?: string;
};

export type DesktopGoogleConnectionPhase = "starting" | "waiting" | "completing";

export type DesktopGoogleConnectionsSnapshot = {
  status: "ready" | "signed_out" | "unavailable";
  connections: DesktopGoogleConnection[];
  pending: { id: DesktopGoogleConnectionId; phase: DesktopGoogleConnectionPhase } | null;
  notice: { id: DesktopGoogleConnectionId; code: string } | null;
};

export interface DesktopGoogleConnectionsBridge {
  read(): Promise<DesktopGoogleConnectionsSnapshot>;
  start(id: DesktopGoogleConnectionId, refreshPicker?: boolean): Promise<void>;
  cancel(): Promise<void>;
  onChanged(handler: () => void): () => void;
}
