import type Database from "better-sqlite3";
import { stableScienceRuntimeChatId } from "../runtime/science-transport-identity";

/** The marker title earlier builds gave a Science conversation's hidden runtime chat. Kept for the v136 migration only. */
export const SCIENCE_RUNTIME_CHAT_MARKER = "⟦science⟧";
export const SCIENCE_SURFACE_PACK = "science";

/**
 * v136 backfill: tag the hidden chat of every existing Science conversation with its screen pack. A row is tagged only when
 * its whole identity matches the one Desktop derives (division kind, Work origin, marker title, id derived from the title's
 * conversation id); anything else is left untagged rather than guessed. Idempotent.
 */
export function tagSurfacePackChatsInDb(db: Database.Database): number {
  const columns = new Set((db.prepare("PRAGMA table_info(chats)").all() as Array<{ name: string }>).map((column) => column.name));
  // A store without `kind` has no hidden division chats, so nothing to tag; one without `origin_surface` predates surfaces and is
  // all Work. The migration must never stop an upgrade on a store shaped differently from the ladder's assumption (a v83 store
  // with a minimal chats table stopped the v136 step with "no such column: kind").
  if (!columns.has("surface_pack") || !columns.has("kind") || !columns.has("title")) return 0;
  const originIsWork = columns.has("origin_surface") ? "COALESCE(origin_surface, 'work') = 'work'" : "1 = 1";
  const rows = db.prepare(`SELECT id, title FROM chats
    WHERE kind = 'division' AND ${originIsWork} AND surface_pack IS NULL
      AND substr(title, 1, ?) = ?`).all(SCIENCE_RUNTIME_CHAT_MARKER.length, SCIENCE_RUNTIME_CHAT_MARKER) as Array<{ id: string; title: string }>;
  const tag = db.prepare("UPDATE chats SET surface_pack = ? WHERE id = ? AND surface_pack IS NULL");
  let tagged = 0;
  for (const row of rows) {
    const conversationId = row.title.slice(SCIENCE_RUNTIME_CHAT_MARKER.length);
    let derived: string;
    try { derived = stableScienceRuntimeChatId(conversationId); } catch { continue; }
    if (derived !== row.id) continue;
    tagged += tag.run(SCIENCE_SURFACE_PACK, row.id).changes;
  }
  return tagged;
}
