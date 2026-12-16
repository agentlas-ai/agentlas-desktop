import { IconUsers } from "@/components/Icon";
import s from "./room.module.css";

const providers = new Map([
  ["dots", "Dots"], ["pickle", "Pickle"], ["duet", "Duet"], ["muse", "Muse"],
  ["grok", "Grok"], ["claude", "Claude"], ["chatgpt", "ChatGPT"], ["gemini", "Gemini"],
  ["openclaw", "OpenClaw"], ["codex", "Codex"],
]);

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
