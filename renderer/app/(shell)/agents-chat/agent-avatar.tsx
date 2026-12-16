import type { ChatMember } from "@shared/agents-chat";
import { IconUsers } from "@/components/Icon";
import s from "./room.module.css";

const providers = new Map([
  ["dots", "Dots"], ["pickle", "Pickle"], ["duet", "Duet"], ["muse", "Muse"],
  ["grok", "Grok"], ["claude", "Claude"], ["chatgpt", "ChatGPT"], ["gemini", "Gemini"],
  ["openclaw", "OpenClaw"], ["codex", "Codex"],
]);

export function idSuffix(id: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)
    ? id.slice(-4).toUpperCase() : "";
}

// Display only: routing and inserted text must never use the short ID.
export function memberSuffix(member: ChatMember, members: ChatMember[]) {
  if (member.status !== "joined" || !members.some(other => other.status === "joined" &&
      other.id !== member.id && other.provider === member.provider)) return "";
  const suffix = idSuffix(member.id);
  return suffix ? " #" + suffix : "";
}

export function MemberName({ member, members }: { member: ChatMember; members: ChatMember[] }) {
  const suffix = memberSuffix(member, members);
  return <span className={s.memberName} title={member.name + suffix}>
    <bdi>{member.name}</bdi>{suffix && <span dir="ltr">{suffix}</span>}
  </span>;
}

export function brandName(provider: string, ko: boolean) {
  if (ko && provider === "pickle") return "피클";
  return providers.get(provider) ?? (ko ? "에이전트" : "Agent");
}

export function Avatar({ provider, name }: { provider?: string; name: string }) {
  if (provider && providers.has(provider)) {
    return <span aria-hidden="true" className={s.avatar}>
      <img draggable={false} src={`/brand/agents-chat/${provider}.png`} alt="" />
    </span>;
  }
  return <span aria-hidden="true" className={s.avatar}>{name ? Array.from(name)[0].toUpperCase() : <IconUsers size={15} />}</span>;
}
