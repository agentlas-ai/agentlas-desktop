"use client";
import { useEffect, useState } from "react";
import { IconMoon, IconSun } from "./Icon";

// Work has its own opt-in. Never change the global theme or the user's OS preference.
export function WorkAppearance({ ko }: { ko: boolean }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.dataset.workTheme === "dark");
    const sync = (event: StorageEvent) => {
      if (event.key === "agentlas.work.theme" || event.key === null) setDark(event.newValue === "dark");
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return <fieldset className="work-appearance">
    <legend>{ko ? "작업 대화 테마" : "Work chat theme"}</legend>
    {(["light", "dark"] as const).map(value => {
      const light = value === "light";
      const Icon = light ? IconSun : IconMoon;
      return <label key={value}>
        <input type="radio" name="work-theme" value={value} checked={light ? !dark : dark}
          onChange={() => {
            document.documentElement.dataset.workTheme = value;
            setDark(!light);
            try { localStorage.setItem("agentlas.work.theme", value); } catch { /* session only */ }
          }} />
        <Icon size={16} />
        {light ? (ko ? "밝게" : "Light") : (ko ? "어둡게" : "Dark")}
      </label>;
    })}
  </fieldset>;
}
