// First import of every Desktop host process (Main, daemon): a host agent session's own variables never reach a
// runtime Agentlas spawns (runtime-builtin-egress-policy.ts scrubHostSessionEnv). Runs before any module reads
// process.env; every runner env (buildRunnerEnv, spawnCli/envForCli) derives from it. What this process inherited from
// one of Agentlas's own runs goes first (scrubProductRunEnv): the second scrub drops the name of the person's own Claude folder.
import { scrubProductRunEnv } from "./product-home-identity";
import { scrubHostSessionEnv } from "./runtime-builtin-egress-policy";

export const HOST_SESSION_ENV_DROPPED: readonly string[] = [...new Set([...scrubProductRunEnv(process.env), ...scrubHostSessionEnv(process.env)])].sort();
if (HOST_SESSION_ENV_DROPPED.length > 0) {
  console.info(`[host-session-env] dropped=${HOST_SESSION_ENV_DROPPED.length} names=${HOST_SESSION_ENV_DROPPED.join(",")}`);
}
