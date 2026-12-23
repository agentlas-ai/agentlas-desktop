import type { MobileBridgeDeviceSummary } from "../../shared/types";

/** What every phone calls itself when it pairs. It never sends its model or the person's name for it, so two phones of a kind say the same. */
const KIND: Readonly<Record<string, { ko: string; en: string }>> = {
  "Agentlas Mobile on Android": { ko: "Android 폰", en: "Android phone" },
  "Agentlas Mobile on iPhone": { ko: "iPhone", en: "iPhone" },
};

function added(issuedAt: string, locale: "ko" | "en", withTime: boolean): string {
  const at = new Date(issuedAt);
  if (!Number.isFinite(at.getTime())) return "";
  const sameYear = at.getFullYear() === new Date().getFullYear();
  const text = at.toLocaleString(locale === "ko" ? "ko-KR" : "en-US", { month: "short", day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }), ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) });
  return locale === "ko" ? `${text}에 등록한` : `added ${text}`;
}

/**
 * The phones of the settings list, each under a name that says which one it is: the one connected now, and the day a phone was added when
 * several are of the same kind (the hour too when that is the same day). The disconnect question asks with the same name.
 */
export function namedPhones(
  devices: readonly MobileBridgeDeviceSummary[],
  connectedDeviceIds: readonly string[],
  locale: "ko" | "en",
): MobileBridgeDeviceSummary[] {
  const live = new Set(connectedDeviceIds);
  const base = (device: MobileBridgeDeviceSummary) => KIND[device.name]?.[locale] ?? device.name;
  const active = devices.filter((device) => device.revokedAt === null);
  const label = (device: MobileBridgeDeviceSummary, date: boolean, time: boolean) => {
    const now = live.has(device.deviceId), when = date ? added(device.issuedAt, locale, time) : "";
    // Read alone in the list and inside "...의 모바일 연결을 해제할까요?".
    if (locale === "ko") return [when && now ? `${when},` : when, now ? "지금 연결된" : "", base(device)].filter(Boolean).join(" ");
    const told = [now ? "connected now" : "", when].filter(Boolean).join(", ");
    return told ? `${base(device)} (${told})` : base(device);
  };
  return devices.map((device) => {
    if (device.revokedAt !== null) return { ...device, name: base(device) };
    const alike = active.filter((other) => other !== device && base(other) === base(device));
    // The only one connected of its kind needs no date.
    const date = live.has(device.deviceId) ? alike.some((other) => live.has(other.deviceId)) : alike.length > 0;
    const time = date && alike.some((other) => label(other, true, false) === label(device, true, false));
    return { ...device, name: label(device, date, time) };
  });
}
