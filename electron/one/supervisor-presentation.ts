import type Database from "better-sqlite3";
import { liveFrameOfRun } from "../browser/live-card";
import type { McpInvocationEvent } from "../../shared/types";
import type { SupervisorActivityItem, SupervisorReplyTurn } from "../../shared/one-supervisor";
import type { SupervisorRequestRow } from "./supervisor-store";

/** The terminal error code of a root run (the last mcp_error / invoke_failed / invoke_threw event's errorCode or error.code), or null. [a-z0-9_.-]{1,64} only. */
export function supervisorEndCode(db:Database.Database,chatId:string,runId:string):string|null {
  try {
    const row=db.prepare(`SELECT COALESCE(json_extract(payload_json,'$.errorCode'),json_extract(payload_json,'$.error.code'),json_extract(payload_json,'$.code')) AS code FROM run_events
      WHERE run_id=? AND chat_id=? AND node_id IS NULL AND kind IN ('mcp_error','invoke_failed','invoke_threw') AND json_valid(payload_json)
      ORDER BY seq DESC LIMIT 1`).get(runId,chatId) as {code?:unknown}|undefined;
    return typeof row?.code==='string' && /^[a-z0-9_.-]{1,64}$/.test(row.code) ? row.code : null;
  } catch { return null; }
}

/**
 * The typed reason on the request's own receipt (one_supervisor_requests.receipt_json), or null. A reply that failed before a run existed (given up
 * on as not_started, a start refused until its retries ran out) has no run event, so its reason lived only here and the phone read a bare "Reply failed".
 * Machine codes only, as above: a reason that is a sentence stays on this computer.
 */
export function supervisorReceiptEndCode(receiptJson:string):string|null {
  try {
    const reason=(JSON.parse(receiptJson) as {reason?:unknown} | null)?.reason;
    return typeof reason==='string' && /^[a-z0-9_.-]{1,64}$/.test(reason) ? reason : null;
  } catch { return null; }
}

/** A time-nearby assistant row or a worker final is not this root run's answer. */
export function supervisorExactResult(db:Database.Database,chatId:string,runId:string|null):{id:string;text:string}|null {
  if (!runId || !db.prepare("SELECT 1 FROM sqlite_master WHERE name='run_events'").get()) return null;
  return db.prepare(`SELECT m.id,m.text FROM run_events e JOIN chat_messages m
    ON m.id=json_extract(e.payload_json,'$.durableMessageId') AND m.chat_id=e.chat_id AND m.role='assistant'
    WHERE e.run_id=? AND e.chat_id=? AND e.kind='mcp_final' AND e.node_id IS NULL
      AND json_valid(e.payload_json) AND json_extract(e.payload_json,'$.agentNodeId') IS NULL
    ORDER BY e.seq DESC LIMIT 1`).get(runId,chatId) as {id:string;text:string}|undefined ?? null;
}

/** A host-started One run that ended with the quiet reply: nothing was saved and no alert should fire. */
export function supervisorQuietRun(db:Database.Database,runId:string):boolean {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='run_events'").get()) return false;
  return !!db.prepare("SELECT 1 FROM run_events WHERE run_id=? AND kind='one_quiet_reply' LIMIT 1").get(runId);
}

export function supervisorReplyTurns(db:Database.Database,chatId:string,requests:SupervisorRequestRow[],live?:{runId:string;events:McpInvocationEvent[]} | null):SupervisorReplyTurn[] {
  const hasEvents=!!db.prepare("SELECT 1 FROM sqlite_master WHERE name='run_events'").get();
  return requests.filter(row=>row.kind==='reply' && row.run_id && row.user_message_id).reverse().map(row=>{
    const activity=new Map<string,SupervisorActivityItem>();
    const add=(id:string,kind:SupervisorActivityItem['kind'],label:unknown,state:SupervisorActivityItem['state'],summary?:unknown,duration?:unknown)=>{
      if (typeof label !== 'string' || !label.trim()) return;
      activity.set(id,{id,kind,label:label.slice(0,240),state,
        ...(typeof summary === 'string' && summary.trim() ? {summary:summary.slice(0,2000)} : {}),
        ...(typeof duration === 'number' && Number.isFinite(duration) && duration>=0 ? {durationMs:duration} : {})});
    };
    if (hasEvents) {
      const events=db.prepare(`SELECT seq,kind,payload_json FROM run_events WHERE run_id=? AND chat_id=?
        AND node_id IS NULL AND kind IN ('mcp_reasoning','mcp_tool-use','mcp_thinking','mcp_lifecycle')
        ORDER BY seq DESC LIMIT 60`).all(row.run_id,chatId) as Array<{seq:number;kind:string;payload_json:string}>;
      let reasoningSpan='reasoning';
      for (const event of events.reverse()) {
        let payload:Record<string,unknown>;try {payload=JSON.parse(event.payload_json);} catch {continue;}
        if (payload.agentNodeId) continue;
        if (event.kind==='mcp_reasoning') {
          if(payload.reasoningPhase!=='start' && payload.reasoningPhase!=='end')continue;
          if (payload.reasoningPhase==='start') reasoningSpan=`reasoning:${event.seq}`;
          add(reasoningSpan,'reasoning','Thinking',payload.reasoningPhase==='end'?'completed':'running',payload.reasoningPhase==='end'?payload.reasoningText:undefined,payload.reasoningDurationMs);
        } else if (event.kind==='mcp_tool-use') {
          add(`tool:${payload.toolId ?? event.seq}`,'tool',payload.toolName,payload.toolIsError===true?'failed':payload.toolCompleted===true?'completed':'running');
        }
      }
    }
    if (!hasEvents && live?.runId === row.run_id) {
      let reasoningSpan='live:reasoning';
      for (const event of live.events.slice(-80)) {
        if (event.agentId || event.nodeId) continue;
        if (event.kind==='reasoning') {
          if (event.reasoning?.phase==='start') reasoningSpan=`live:reasoning:${event.sequence ?? 0}`;
          // Do not mirror private token deltas into a saved/public summary.
          if(event.reasoning?.phase!=='delta') add(reasoningSpan,'reasoning','Thinking',event.reasoning?.phase==='end'?'completed':'running',event.reasoning?.text,event.reasoning?.durationMs);
        } else if(event.kind==='tool-use') add(`tool:${event.tool?.id ?? event.sequence}`,'tool',event.tool?.name,event.tool?.isError?'failed':event.tool?.result!==undefined?'completed':'running');
      }
    }
    // Held means Main cannot attest to a live owner after reconnect/restart.
    // Preserve the turn and its observed activity, without projecting it as
    // still thinking or executing tools on clients that display the activity.
    const inactive=['completed','cancelled','failed','held'].includes(row.state);
    // A reply the app's quit or a crash cut short is stored `failed` (reason interrupted_requires_review) so One reviews it afterwards. To the
    // owner it is a stopped turn, not a failed one: no "failed" mark, no incident-report button (catalog work row 91).
    let state=row.state;
    if (state==='failed') { try { if (JSON.parse(row.receipt_json).reason==='interrupted_requires_review') state='cancelled'; } catch { /* a malformed receipt stays failed */ } }
    // Why a failed turn ended: the run's last terminal error code (run_events, the same code the phone's invoke.event error carried), else the reason on the request's own receipt (no run ever started). Read only for a turn that ended failed; bounded; machine code only.
    const endCode=state==='failed' ? (hasEvents ? supervisorEndCode(db,chatId,row.run_id!) : null) ?? supervisorReceiptEndCode(row.receipt_json) : null;
    // The last browser frame of a run that is still going (the phone's live card): in-memory, bounded by the card module, gone when the run ends.
    const liveFrame=!inactive ? liveFrameOfRun(row.run_id) : undefined;
    return {commandId:row.command_id,runId:row.run_id!,userMessageId:row.user_message_id!,
      assistantMessageId:supervisorExactResult(db,chatId,row.run_id)?.id ?? null,state,createdAt:row.created_at,...(endCode ? {endCode} : {}),...(liveFrame ? {liveFrame} : {}),
      activity:[...activity.values()].slice(-20).map(item=>inactive && item.state==='running'?{...item,state:'interrupted' as const}:item)};
  });
}
