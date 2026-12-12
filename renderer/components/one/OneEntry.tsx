"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PersonalOneWorkspace } from "./PersonalOneWorkspace";

/**
 * 2.0 folded One and Work into one app: team rooms and sessions live inside projects. The old One shell (Agents / Session / Mail
 * tabs and the One-Work switcher) must never come back, so every bare `/one` address goes to the personal agent instead, and an
 * old `/one?chat=<id>` link opens that conversation in the current chat screen.
 */
export function OneEntry() {
  const params = useSearchParams();
  const router = useRouter();
  const personal = params.get("personal") === "1";
  const chat = params.get("chat");
  useEffect(() => {
    if (personal) return;
    router.replace(chat ? `/workspace/task?id=${encodeURIComponent(chat)}` : "/one?personal=1");
  }, [personal, chat, router]);
  return personal ? <PersonalOneWorkspace detached={params.get("companion") === "1"} /> : null;
}
