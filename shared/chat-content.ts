// The wire uses JSON; the device journal keeps the bytes out of timeline reads.
export const CHAT_FILE_LIMIT_MIB = 30;
export const CHAT_FILE_LIMIT = CHAT_FILE_LIMIT_MIB * 1024 * 1024;
export const CHAT_FILE_COUNT = 4;
export type ChatFile = { name: string; mime: string; size: number };
export type ChatUpload = { name: string; mime: string; dataBase64: string };
export type ChatCard = {
  title: string; body?: string; items?: string[]; actions?: { label: string; text: string }[];
};

function text(value: unknown, max: number, singleLine = false): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= max &&
    !/[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    (!singleLine || !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value));
}

export function chatCard(value: unknown): ChatCard | undefined {
  if (!value || typeof value !== "object") return;
  const { title, body, items, actions } = value as ChatCard;
  if (!text(title, 100, true) || (body !== undefined && !text(body, 1000)) ||
      (items !== undefined && (!Array.isArray(items) || items.length > 8 || !items.every(item => text(item, 240)))) ||
      (actions !== undefined && (!Array.isArray(actions) || actions.length > 4 ||
        !actions.every(a => a && text(a.label, 60, true) && text(a.text, 1000))))) return;
  return { title, body, items, actions: actions?.map(a => ({ label: a.label, text: a.text })) };
}

export function fileMime(value: string) {
  const mime = value.toLowerCase();
  return !/(?:html|svg|javascript|ecmascript)/.test(mime) && /^(image\/(png|jpeg|gif|webp|heic)|text\/(plain|csv|markdown)|application\/(pdf|zip|msword|vnd\.ms-(excel|powerpoint)|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation|spreadsheetml\.sheet))|(audio|video)\/[a-z0-9.+-]+)$/.test(mime)
    && mime.length <= 100 ? mime : "application/octet-stream";
}
export function byteCount(data: string) {
  return data.length / 4 * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
}
export function chatUploads(value: unknown): ChatUpload[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > CHAT_FILE_COUNT) return;
  let total = 0;
  const files: ChatUpload[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return;
    const { name, mime, dataBase64 } = entry;
    if (!text(name, 180, true) || /[\\/:]/.test(name) || name === "." || name === ".." ||
        !text(mime, 100, true) || typeof dataBase64 !== "string" || !dataBase64.length ||
        dataBase64.length % 4 || (total += byteCount(dataBase64)) > CHAT_FILE_LIMIT ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) return;
    files.push({ name, mime: fileMime(mime), dataBase64 });
  }
  return files;
}
