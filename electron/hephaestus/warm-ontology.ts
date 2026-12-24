/**
 * One kept engine process for the folder lookup every message makes (`ontology query`).
 *
 * Each lookup started a new Python that verified and parsed the 500,000-word embedding model again: 0.8-1.0 s before every message,
 * for an answer that takes 3 ms once the model is loaded (measured 2026-12-24). This process runs the engine's own command, unchanged,
 * and only keeps the loaded model between calls, so what it prints is what the one-shot command prints.
 *
 * Memory: parsing the model leaves 360 MB behind in the process that does it, so a helper that ends parses it and hands over the
 * finished table (115 MB). The kept process ends after IDLE_MS without a message and when the app's end of its pipe closes.
 *
 * Every trouble (no verified model, an engine whose inside looks different, a crash) answers null: the caller then runs the one-shot
 * command as before, and an engine that could not be kept is not tried again by this process.
 */
import crossSpawn from "cross-spawn";
import { createHash } from "node:crypto";
import type { ChildProcess } from "node:child_process";
import { onHostShutdown } from "../host-lifecycle";
import { engineRunLaunch } from "./engine";

const IDLE_MS = 5 * 60_000;
const MAX_LINE_CHARS = 16 * 1024 * 1024;

/** The path rule of safe-python-launch.ts: no relative or current-folder entry before anything is imported. */
const PATHS = `import os,sys
sys.path[:]=[p for p in sys.path if os.path.isabs(p) and not (os.path.exists(p) and os.path.exists(os.curdir) and os.path.samefile(p,os.curdir))]
sys.path.insert(0,sys.argv[1])
CHECK="self-check \\uac80\\uc0ac 12"
FIELDS=("_vocab","_unigram_scores","_unknown_id","_unknown_score","_tokenizer_type")
`;
/** Verifies and parses the model with the engine's own code, prints the finished table, ends. */
const LOADER = `${PATHS}import pickle
from ontology import embeddings
model=embeddings.select_vector_adapter("auto")
if not isinstance(model,embeddings.Model2VecInt8Adapter): sys.exit(3)
vector=model.embed(CHECK)
pickle.dump((model.asset,{name:getattr(model,name) for name in FIELDS},vector),sys.stdout.buffer,5)
sys.stdout.flush()
os._exit(0)
`;
const SERVER = `${PATHS}import contextlib,gc,io,json,mmap,pickle,subprocess,traceback
from ontology import cli,embeddings,runtime
helper=subprocess.Popen([sys.executable,"-c",${JSON.stringify(LOADER)},sys.argv[1]],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
try: asset,fields,vector=pickle.load(helper.stdout)
except Exception: sys.exit(3)
finally: helper.wait()
model=embeddings.Model2VecInt8Adapter(asset=asset)
for name in FIELDS: setattr(model,name,fields[name])
start=0
for name in asset.embedding_parts:
    handle=open(asset.path/name,"rb")
    part=mmap.mmap(handle.fileno(),0,access=mmap.ACCESS_READ)
    model._embedding_handles.append(handle)
    model._embedding_maps.append(part)
    model._embedding_row_starts.append(start)
    start+=len(part)//model.dimensions
model._scales=(asset.path/"scales.f32le").read_bytes()
if model.embed(CHECK)!=vector: sys.exit(3)
del fields
select=runtime.select_vector_adapter
runtime.select_vector_adapter=lambda adapter="auto",**options: model if adapter=="auto" and options=={"model_path":None} else select(adapter,**options)
gc.collect()
gc.freeze()
answers=sys.stdout
home=os.getcwd()
for line in sys.stdin:
    request=json.loads(line)
    out,err=io.StringIO(),io.StringIO()
    code=1
    with contextlib.redirect_stdout(out),contextlib.redirect_stderr(err):
        try:
            os.chdir(request["cwd"])
            code=cli.main(request["args"])
        except SystemExit as end: code=end.code if isinstance(end.code,int) else 0 if end.code is None else 1
        except BaseException: traceback.print_exc()
        finally: os.chdir(home)
    gc.collect()
    answers.write(json.dumps({"id":request["id"],"code":code or 0,"stdout":out.getvalue(),"stderr":err.getvalue()})+"\\n")
    answers.flush()
`;

export interface WarmAnswer { exitCode: number; stdout: string; stderr: string }
type Settle = (answer: WarmAnswer | null) => void;
interface Kept { key: string; child: ChildProcess; waiting: Map<number, Settle>; idle?: NodeJS.Timeout; answered: boolean }

let kept: Kept | null = null;
let sequence = 0;
let hooked = false;
const refused = new Set<string>();
const stats = { started: 0, answered: 0 };
export const warmOntologyStats = (): Readonly<typeof stats> & { pid: number | null } => ({ ...stats, pid: kept?.child.pid ?? null });

/** An idle kept process must not keep the app alive (it ends with its pipe); one that is answering must. */
function hold(process: Kept, on: boolean): void {
  for (const handle of [process.child, process.child.stdout, process.child.stdin] as Array<{ ref?: () => void; unref?: () => void } | null>) (on ? handle?.ref : handle?.unref)?.call(handle);
}

function letGo(process: Kept): void {
  if (kept === process) kept = null;
  if (process.idle) clearTimeout(process.idle);
  try { process.child.stdin?.end(); } catch { /* it already ended */ }
  try { process.child.kill(); } catch { /* it already ended */ }
  for (const settle of [...process.waiting.values()]) settle(null);
  process.waiting.clear();
}
export function stopWarmOntology(): void { if (kept) letGo(kept); }

function start(key: string, launch: NonNullable<Awaited<ReturnType<typeof engineRunLaunch>>>): Kept {
  const child = crossSpawn(launch.python, [...launch.prefix, "-c", SERVER, launch.root], { cwd: launch.cwd, env: launch.env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const process: Kept = { key, child, waiting: new Map(), answered: false };
  stats.started += 1;
  if (!hooked) { hooked = true; onHostShutdown(stopWarmOntology); }
  child.stdin?.on("error", () => letGo(process));
  let buffer = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    buffer += chunk;
    if (buffer.length > MAX_LINE_CHARS) { letGo(process); return; }
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      let answer: { id: number; code: number; stdout: string; stderr: string };
      try { answer = JSON.parse(line) as typeof answer; } catch { letGo(process); return; }
      process.answered = true;
      stats.answered += 1;
      process.waiting.get(answer.id)?.({ exitCode: answer.code, stdout: answer.stdout, stderr: answer.stderr });
    }
  });
  const ended = (): void => {
    if (!process.answered && kept === process) refused.add(key); // it never worked here: do not start it before every message
    letGo(process);
  };
  child.once("error", ended);
  child.once("close", ended);
  return process;
}

/** The answer of `ontology <args>` run in `cwd`, or null when the one-shot command has to be run instead (also after a timeout or a Stop). */
export async function runWarmOntology(args: string[], options: { cwd: string; timeoutMs: number; signal?: AbortSignal }): Promise<WarmAnswer | null> {
  const launch = await engineRunLaunch(options.signal);
  if (!launch || options.signal?.aborted) return null;
  const key = createHash("sha256").update(JSON.stringify([launch.python, launch.prefix, launch.root, Object.entries(launch.env).sort()])).digest("hex");
  if (refused.has(key)) return null;
  // Another engine, interpreter or owner: a process of its own.
  if (kept && kept.key !== key) letGo(kept);
  const process = kept ??= start(key, launch);
  const id = sequence += 1;
  return new Promise((resolve) => {
    const settle: Settle = (answer) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", stopped);
      process.waiting.delete(id);
      if (process.idle) clearTimeout(process.idle);
      if (!process.waiting.size) hold(process, false);
      if (kept === process && !process.waiting.size) { process.idle = setTimeout(() => letGo(process), IDLE_MS); process.idle.unref?.(); }
      resolve(answer);
    };
    const stopped = (): void => settle(null); // the lookup itself takes milliseconds; its late answer has no reader
    const timer = setTimeout(() => {
      if (!process.answered) refused.add(key); // too slow to start here: the one-shot command gets the whole time from the next message on
      letGo(process);
    }, options.timeoutMs);
    options.signal?.addEventListener("abort", stopped, { once: true });
    process.waiting.set(id, settle);
    hold(process, true);
    process.child.stdin?.write(`${JSON.stringify({ id, args, cwd: options.cwd })}\n`);
  });
}
