import { getDb } from "../store/db";
import { inferOwnerLocale } from "../../shared/owner-visible-activity-text";
import { pickLocale } from "../runtime/status-i18n";

/**
 * The language of one run, decided once where the run starts, so every line it makes (runtime notices, the sign-in wait, a
 * failure line, the phone's copy) is in the language the owner speaks in this room. The owner's own words decide first; a
 * host-started turn (a Goal continuation, a resume) has none, so the owner's latest message in the same room decides; the
 * app language is the fallback. One rule with the phone (shared/owner-visible-activity-text.ts inferOwnerLocale).
 * 2026-12-12: the app language was "en", the owner wrote Korean, and a Goal's continuation in that room told the phone
 * "This task is waiting for sign-in" and "An app-side problem stopped this attempt" in English.
 */
export function ownerRoomLocale(req: { chatId?: string | null; locale?: string; promptOrigin?: "user" | "system";
  userPrompt?: string; oneUserAuthoredPrompt?: string }): "ko" | "en" {
  const fallback = pickLocale(req);
  const own = req.promptOrigin === "system" ? "" : String(req.oneUserAuthoredPrompt ?? req.userPrompt ?? "");
  if (own.trim()) return inferOwnerLocale(own, fallback);
  if (!req.chatId) return fallback;
  try {
    const row = getDb().prepare("SELECT text FROM chat_messages WHERE chat_id=? AND role='user' ORDER BY rowid DESC LIMIT 1")
      .get(req.chatId) as { text?: string } | undefined;
    return inferOwnerLocale(row?.text, fallback);
  } catch {
    return fallback;
  }
}
