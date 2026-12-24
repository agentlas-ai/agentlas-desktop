/**
 * Refusals of a phone request that the owner can act on, with a code of their own.
 *
 * Every error the Desktop authority throws reached the phone as `authority_error` / "Desktop rejected the request" (server.ts), so the
 * phone could only say "The request could not be completed. Please try again shortly." for a project with no working folder, a
 * runtime whose sign-in ended, a conversation that is still running. These few causes now carry their own code. The sentence is
 * the phone's (localized); the `message` stays the Desktop's fixed English text.
 *
 * The One supervisor (one.supervisor.*) and history paging keep `authority_error`: the phone treats exactly that code as a settled
 * refusal there (personal_one_controller.dart _settledRefusals, the history cursor fallback).
 *
 * No electron import: the bridge server, the authority and the gates load this without Electron.
 */
export const MOBILE_BRIDGE_SPECIFIC_REFUSAL_CODES = [
  /** The project has no connected working folder: connect one on Desktop. */
  "project_folder_missing",
  /** The project is gone from this Desktop (deleted, or another Desktop's): refresh the list. */
  "project_unavailable",
  /** The AI the phone picked is not available on this Desktop (not installed, off, model or effort not offered). */
  "runtime_unavailable",
  /** The AI the phone picked needs its sign-in again on this Desktop. */
  "runtime_credential_unavailable",
  /** The conversation is running: Stop it first. */
  "chat_still_running",
  /** Stop was asked for a run that has already ended. */
  "run_no_longer_active",
  /** Paired owner Finance actions. */
  "finance_consent_required",
  "finance_plugin_activation_required",
  "finance_revision_conflict",
  "finance_asset_has_holdings",
  "finance_asset_is_referenced",
  "finance_work_project_not_prepared",
  "finance_account_unproven",
  "finance_account_changed",
  "finance_pairing_changed",
  "finance_mobile_payload_too_large",
  "finance_report_not_found",
  "finance_asset_selection_required",
  "finance_portfolio_review_required",
  "finance_portfolio_identity_ambiguous",
  "finance_portfolio_position_ambiguous",
  "finance_report_page_invalid",
  "finance_analyst_not_found",
  "finance_analyst_revision_conflict",
  "finance_arguments_invalid",
  "account_mismatch",
  "sign_in_required",
  "finance_sign_in_required",
  /** media-carousel (chat-attachments-v2): Desktop's disk has no room for the attachments; the message names needed and free MB. */
  "attachment_disk_full",
  /** One attachment is larger than one conversation-store value (1,000,000,000 bytes); the message names the file. */
  "attachment_file_too_large_for_store",
  /** Four transfers from this phone are still arriving; send again when one finishes. */
  "attachment_upload_busy",
  /** remote-build-attachments-v1: the build's uploaded files are gone, unfinished, already used, or another phone's. Attach again. */
  "build_attachments_unavailable",
  /** chat.file.open: the file the answer names is gone from this Desktop. */
  "chat_file_missing",
  /** The file is larger than the 192 MB a phone transfer carries. */
  "chat_file_too_large",
  /** The Desktop would not open this location or name (outside the folders it shows this chat's files from, a folder, a link). */
  "chat_file_not_openable",
  /** The file's type is not one a phone receives. */
  "chat_file_type_unsupported",
  /** The file changed while it was being sent, or the answer's text moved on and the link no longer names this file. */
  "chat_file_changed",
  /** Desktop is already sending this phone a file (or four phones' files); the phone queues and tries again. */
  "chat_file_busy",
  /** Turning an automation on: its saved time cannot be read as one. Change the time first. */
  "automation_schedule_unreadable",
  /** The connector is gone from this Desktop, is Agentlas' own, or needs a key typed on the Desktop first. */
  "connector_not_found",
  "connector_host_provided",
  "connector_needs_desktop_setup",
  /** The question or approval was answered on the computer, replaced by a newer one, or its run ended: nothing is left to answer. */
  "approval_no_longer_pending",
] as const;
export type MobileBridgeSpecificRefusalCode = (typeof MOBILE_BRIDGE_SPECIFIC_REFUSAL_CODES)[number];

const CODES: ReadonlySet<string> = new Set(MOBILE_BRIDGE_SPECIFIC_REFUSAL_CODES);

export class MobileBridgeRefusal extends Error {
  readonly code: MobileBridgeSpecificRefusalCode;
  constructor(code: MobileBridgeSpecificRefusalCode, message: string) {
    super(message);
    this.name = "MobileBridgeRefusal";
    this.code = code;
  }
}

/**
 * Causes the Desktop's own stores throw as a plain `.code`, which the phone read as "Desktop rejected the request" with no reason (turning an
 * automation on, a connector switch, the personal agent's picture while signed out). A closed list with fixed text: any other `.code`, and
 * the thrown message itself, never cross to the phone.
 */
const STORE_REFUSALS: Readonly<Partial<Record<MobileBridgeSpecificRefusalCode, string>>> = {
  automation_schedule_unreadable: "The automation's saved time cannot be read. Change the time, then turn it on.",
  connector_not_found: "This connector is no longer on the Desktop.",
  connector_host_provided: "This connector belongs to Agentlas and is not changed from the phone.",
  connector_needs_desktop_setup: "This connector needs a key entered on the Desktop first.",
  sign_in_required: "Sign in to Agentlas on the Desktop first.",
  account_mismatch: "The Desktop is signed in to a different account.",
};

/** The typed refusal of a thrown value, or null: an instance thrown by the authority, or one of the store causes above. */
export function mobileBridgeSpecificRefusal(error: unknown): { code: MobileBridgeSpecificRefusalCode; message: string } | null {
  if (error instanceof MobileBridgeRefusal) return CODES.has(error.code) ? { code: error.code, message: error.message } : null;
  const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
  if (typeof code !== "string" || !Object.hasOwn(STORE_REFUSALS, code)) return null;
  const known = code as MobileBridgeSpecificRefusalCode;
  return { code: known, message: STORE_REFUSALS[known]! };
}

/**
 * A write the Desktop could not decide yet because a source it needs was busy or down for a moment (nothing was added). The bridge
 * releases the request's replay entry and answers desktop_not_ready (retryable), so the phone sends the SAME key again later instead of
 * being handed the stored refusal for a day (server.ts mobileBridgeNotReadyRefusal). Only for commands that are safe to run again.
 */
export class MobileBridgeNotReady extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "MobileBridgeNotReady";
    this.code = code;
  }
}
