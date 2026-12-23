"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {ipc,ipcEvents} from "@/lib/ipc";
import {createCoalescedRefresh} from "@/lib/one-refresh-coordinator";
import {createStoreChangeThrottle,sameSnapshotIgnoring} from "@/lib/store-change-policy";
import {ONE_BUDGET_REJECTION_CODES,type OneBudgetConfigureInput,type OneBudgetSnapshot} from "@shared/one-budget";
import {OneBottomSheet} from "./OneBottomSheet";
import styles from "./PersonalOneBudget.module.css";
import { Select } from "@/components/Select";

export function usePersonalOneBudgets(oneId?:string,ownerScope?:string|null,ownerScopeRef?:{current:string|null},ownerEpochRef?:{current:number}) {
  const [items,setItems]=useState<OneBudgetSnapshot[]>([]);const [unconfirmed,setUnconfirmed]=useState(false);
  const current=useRef(0);const reader=useRef<ReturnType<typeof createCoalescedRefresh<void>>|null>(null);const observedScope=useRef<string|null>(null);
  const scopeKey=oneId&&ownerScope?JSON.stringify([ownerScope,oneId,ownerEpochRef?.current??0]):null;
  const read=useCallback(async()=>{if(!oneId||!ownerScope||ownerScopeRef&&ownerScopeRef.current!==ownerScope)return;const epoch=ownerEpochRef?.current;const stillCurrent=()=>!ownerScopeRef||ownerScopeRef.current===ownerScope&&(!ownerEpochRef||ownerEpochRef.current===epoch);const ticket=++current.current;try{const api=ipc()?.oneSupervisor;if(!api?.budgets)throw Error("budget_bridge_unavailable");const value=await api.budgets({oneId});if(!Array.isArray(value)||value.some(item=>item.oneId!==oneId))throw Error("budget_scope_unconfirmed");if(ticket===current.current&&stillCurrent()){observedScope.current=scopeKey;setItems(previous=>sameSnapshotIgnoring(previous,value,[])?previous:value);setUnconfirmed(false);}}catch{if(ticket===current.current&&stillCurrent())setUnconfirmed(true);}},[oneId,ownerScope,ownerScopeRef,ownerEpochRef,scopeKey]);
  const refresh=useCallback(()=>reader.current?.request(undefined) ?? Promise.resolve(),[]);
  useEffect(()=>{
    setItems([]);setUnconfirmed(!oneId||!ownerScope);if(!oneId||!ownerScope)return;
    const owner=createCoalescedRefresh<void>(read,()=>undefined);reader.current=owner;
    const visibleRefresh=()=>{if(document.visibilityState!=="hidden")void refresh();};
    const changes=createStoreChangeThrottle({immediate:()=>false,throttleMs:1_000,run:visibleRefresh});
    visibleRefresh();const off=ipcEvents()?.onStoreChanged?.(change=>changes.notify(change));
    window.addEventListener("focus",visibleRefresh);document.addEventListener("visibilitychange",visibleRefresh);
    const timer=window.setInterval(visibleRefresh,15_000);
    return()=>{++current.current;changes.dispose();owner.dispose();if(reader.current===owner)reader.current=null;off?.();window.removeEventListener("focus",visibleRefresh);document.removeEventListener("visibilitychange",visibleRefresh);window.clearInterval(timer);};
  },[oneId,ownerScope,read,refresh]);
  const scopeObserved=!!scopeKey&&observedScope.current===scopeKey&&(!ownerScopeRef||ownerScopeRef.current===ownerScope);
  return {items:scopeObserved?items:[],unconfirmed:!scopeObserved||unconfirmed,refresh};
}
const dollars=(amount:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:6}).format(amount);
export function personalOneBudgetName(value:Pick<OneBudgetSnapshot,"budgetId"|"limitUsd">,locale:"ko"|"en") {return `${locale==="ko"?"예산":"Budget"} ${value.budgetId.slice(0,8)} · ${value.limitUsd===null?(locale==="ko"?"관측만":"Observe only"):dollars(value.limitUsd)}`;}
const amount=(text:string)=>/^\d+(?:\.\d{1,6})?$/.test(text)&&Number(text)<=1_000_000_000;
function savedBudget(raw:string,key:string,prefix:string,oneId:string):OneBudgetConfigureInput {
  const value=JSON.parse(raw) as OneBudgetConfigureInput;
  if(!value||value.oneId!==oneId||typeof value.commandId!=="string"||key!==prefix+value.commandId||typeof value.budgetId!=="string"||!value.budgetId||!Number.isSafeInteger(value.expectedRevision)||value.expectedRevision<0||value.limitUsd!==null&&(typeof value.limitUsd!=="number"||!Number.isFinite(value.limitUsd)||value.limitUsd<0)||typeof value.reserveUsd!=="number"||!Number.isFinite(value.reserveUsd)||value.reserveUsd<=0)throw Error("saved_budget_invalid");
  return value;
}
/** Owner configuration has its own receipt shape and never enters the generic execution outbox. */
export function PersonalOneBudget({open,embedded=false,active=true,isOwnerCurrent,ownerScope,oneId,locale,items,unconfirmed,onRefresh,onClose}:{open:boolean;embedded?:boolean;active?:boolean;isOwnerCurrent?:()=>boolean;ownerScope?:string|null;oneId?:string;locale:"ko"|"en";items:OneBudgetSnapshot[];unconfirmed:boolean;onRefresh():Promise<void>;onClose():void}) {
  const copy=(ko:string,en:string)=>locale==="ko"?ko:en;
  const [selected,setSelected]=useState("");const [editingRevision,setEditingRevision]=useState(0);const [mode,setMode]=useState<"observe"|"reservation">("observe");const [limit,setLimit]=useState("");const [reserve,setReserve]=useState("1");
  const [pending,setPending]=useState<OneBudgetConfigureInput[]>([]);const [busy,setBusy]=useState(false);const [storageError,setStorageError]=useState(false);const [storageChecked,setStorageChecked]=useState(false);const [legacyPending,setLegacyPending]=useState(false);const [status,setStatus]=useState<string|null>(null);
  const prefix=oneId&&ownerScope?`agentlas.one.budget.command.v2.${encodeURIComponent(ownerScope)}.${encodeURIComponent(oneId)}.`:null;const legacyPrefix=oneId?`agentlas.one.budget.command.${oneId}.`:null;const policy=items.find(item=>item.budgetId===selected);const selection=useRef("");
  useEffect(()=>{selection.current=selected;},[selected]);
  const loadSaved=useCallback(()=>{if(!oneId||!prefix||!legacyPrefix)return;try{const values:OneBudgetConfigureInput[]=[];let previous=false;for(let index=0;index<localStorage.length;index++){const key=localStorage.key(index);if(!key)continue;if(key.startsWith(legacyPrefix))previous=true;if(!key.startsWith(prefix))continue;const raw=localStorage.getItem(key);if(raw)values.push(savedBudget(raw,key,prefix,oneId));}setPending(values);setLegacyPending(previous);setStorageError(false);}catch{setStorageError(true);}finally{setStorageChecked(true);}},[prefix,legacyPrefix,oneId]);
  useEffect(()=>{if(!open||!active)return;loadSaved();void onRefresh();const storage=()=>loadSaved();window.addEventListener("storage",storage);return()=>window.removeEventListener("storage",storage);},[open,active,loadSaved,onRefresh]);
  const choose=(id:string)=>{setSelected(id);setStatus(null);const item=items.find(value=>value.budgetId===id);setMode(item?.limitUsd!=null?"reservation":"observe");setLimit(item?.limitUsd!=null?String(item.limitUsd):"");setReserve(String(item?.reserveUsd ?? 1));setEditingRevision(item?.revision ?? 0);};
  const configure=async(request?:OneBudgetConfigureInput)=>{
    if(busy||!oneId||!prefix||!storageChecked||storageError||(isOwnerCurrent&&!isOwnerCurrent()))return;
    const exact=request ?? {commandId:crypto.randomUUID(),oneId,budgetId:selected||crypto.randomUUID(),expectedRevision:editingRevision,limitUsd:mode==="observe"?null:Number(limit),reserveUsd:Number(reserve)};
    if(!request&&(unconfirmed||selected&&(!policy||policy.revision!==editingRevision)||!amount(reserve)||Number(reserve)<=0||mode==="reservation"&&!amount(limit)||pending.some(item=>item.budgetId===exact.budgetId)))return;
    setBusy(true);setStatus(null);
    try{localStorage.setItem(prefix+exact.commandId,JSON.stringify(exact));setPending(prior=>[...prior.filter(item=>item.commandId!==exact.commandId),exact]);const api=ipc()?.oneSupervisor;if(!api?.budgetConfigure)throw Error("budget_bridge_unavailable");const receipt=await api.budgetConfigure(exact);
      if(isOwnerCurrent&&!isOwnerCurrent())return;
      if(receipt.commandId!==exact.commandId)throw Error("budget_receipt_unconfirmed");
      if("state" in receipt){
        if(receipt.state!=="rejected"||!ONE_BUDGET_REJECTION_CODES.includes(receipt.reasonCode))throw Error("budget_rejection_unconfirmed");
        localStorage.removeItem(prefix+exact.commandId);setPending(prior=>prior.filter(item=>item.commandId!==exact.commandId));await onRefresh();if(isOwnerCurrent&&!isOwnerCurrent())return;
        setStatus(receipt.reasonCode==="supervisor_budget_revision_conflict"?copy("설정은 이전 정책 버전으로 거절됐습니다. 현재 관측을 편집 양식에 불러온 뒤 새 요청을 저장하세요.","Configuration was rejected because its policy revision changed. Load the observed policy into the form, then save a new request."):copy("호스트가 이 설정 요청을 거절했습니다. 현재 정책과 입력값을 확인한 뒤 새 요청을 저장하세요.","The host rejected this configuration request. Review the current policy and inputs before saving a new request."));return;
      }
      const result=receipt.policy;
      if(receipt.commandId!==exact.commandId||result.oneId!==oneId||result.budgetId!==exact.budgetId||result.revision!==exact.expectedRevision+1||result.limitUsd!==exact.limitUsd||result.reserveUsd!==exact.reserveUsd||exact.reservationTtlMs!==undefined&&result.reservationTtlMs!==exact.reservationTtlMs)throw Error("budget_receipt_unconfirmed");
      localStorage.removeItem(prefix+exact.commandId);setPending(prior=>prior.filter(item=>item.commandId!==exact.commandId));await onRefresh();if(isOwnerCurrent&&!isOwnerCurrent())return;
      if(!selection.current||selection.current===exact.budgetId){setSelected(exact.budgetId);setEditingRevision(result.revision);setMode(exact.limitUsd===null?"observe":"reservation");setLimit(exact.limitUsd===null?"":String(exact.limitUsd));setReserve(String(exact.reserveUsd));}
      setStatus(copy("설정 요청의 접수를 확인했습니다. 아래 최신 관측을 확인하세요. 실행에는 작업 화면에서 예산을 직접 선택해야 합니다.","The policy request was confirmed. Review the latest observation below. Select a budget explicitly in the task screen to use it for execution."));
    }catch{if(!isOwnerCurrent||isOwnerCurrent())setStatus(copy("설정 결과를 확인하지 못했습니다. 저장된 동일 요청을 다시 확인하세요. 현재 관측만으로 이 요청의 접수를 추정하지 않습니다.","The policy outcome is unconfirmed. Check the same saved request. Current observations alone do not prove that request was received."));}
    finally{if(!isOwnerCurrent||isOwnerCurrent())setBusy(false);}
  };
  const revisionChanged=!!selected&&!!policy&&editingRevision!==policy.revision;
  const valid=amount(reserve)&&Number(reserve)>0&&(mode==="observe"||amount(limit))&&(!selected||!!policy)&&!revisionChanged;
  return <OneBottomSheet open={open} embedded={embedded} onClose={onClose} closeLabel={copy("실행 예산 닫기","Close execution budgets")} title={copy("실행 예산과 비용","Execution budgets and costs")} ariaLabel={copy("실행 예산과 비용","Execution budgets and costs")} size="compact">
    <div className={styles.root}>
      <p>{copy("기본은 한도 없이 비용만 기록해요. 한도를 정하면 남은 금액이 모자랄 때 이 컴퓨터에서 새 실행을 시작하지 않아요. 모델 회사가 실제로 청구하는 금액까지 막아 주지는 않아요.","By default there is no limit and costs are only recorded. With a limit, this computer does not start a new run when too little is left. It does not cap what the model provider actually charges.")}</p>
      <p>{copy("새 실행을 시작할 때마다 정한 금액을 한도에서 먼저 잡아 둬요. 같은 업무를 이어서 실행해도 같은 예산을 써요. 실제 비용이 확인될 때까지 잡아 둔 금액은 그대로 남아요.","Each new run sets aside the amount you choose. Follow-up runs of the same task use the same budget. The amount stays set aside until the real cost is confirmed.")}</p>
      {unconfirmed&&<p role="status">{copy("최신 비용·예산 관측을 확인하지 못했습니다. 마지막 관측을 표시하며 새 설정은 보류합니다.","Current budget and billing observations are unconfirmed. The last observation is shown; new configuration is held.")}</p>}
      {storageError&&<p role="status">{copy("저장된 예산 요청을 읽지 못했습니다. 새 설정을 보류합니다.","Saved budget requests could not be read. New configuration is held.")}</p>}
      {!ownerScope&&<p role="status">{copy("계정 상태를 확인할 때까지 예산 설정을 보류합니다.","Budget configuration is held until the account state is confirmed.")}</p>}
      {legacyPending&&<p role="status">{copy("이전 예산 요청의 계정 소유자와 결과를 확인할 수 없어 이 기기에 보존했습니다. 현재 정책을 확인한 뒤 변경하세요.","An earlier budget request was preserved on this device because its account owner and outcome are unknown. Review the current policy before making changes.")}</p>}
      <form className={styles.form} onSubmit={event=>{event.preventDefault();void configure();}}>
        <label>{copy("설정할 예산","Budget to configure")}<Select aria-label={copy("설정할 예산","Budget to configure")} value={selected} onChange={event=>choose(event.target.value)}><option value="">{copy("새 예산","New budget")}</option>{items.map(item=><option key={item.budgetId} value={item.budgetId}>{personalOneBudgetName(item,locale)}</option>)}</Select></label>
        {revisionChanged&&<p role="status">{copy("편집 중인 설정보다 새 정책 버전을 관측했습니다. 저장 전에 최신 설정을 확인하세요.","A newer policy revision was observed while editing. Review it before saving.")}</p>}
        {selected&&<button type="button" disabled={!policy} onClick={()=>choose(selected)}>{copy("현재 관측 정책을 편집 양식에 불러오기","Load observed policy for editing")}</button>}
        <label>{copy("한도","Limit")}<Select aria-label={copy("한도","Limit")} value={mode} onChange={event=>setMode(event.target.value as "observe"|"reservation")}><option value="observe">{copy("한도 없이 비용만 기록","No limit, only record costs")}</option><option value="reservation">{copy("한도를 정하고, 모자라면 새 실행을 시작하지 않기","Set a limit and stop new runs when it is used up")}</option></Select></label>
        {mode==="reservation"&&<label>{copy("한도 금액 (USD)","Limit amount (USD)")}<input aria-label={copy("한도 금액 (USD)","Limit amount (USD)")} inputMode="decimal" value={limit} onChange={event=>setLimit(event.target.value)} required/></label>}
        <label>{copy("실행 한 번에 잡아 둘 금액 (USD)","Set aside per run (USD)")}<input aria-label={copy("실행 한 번에 잡아 둘 금액 (USD)","Set aside per run (USD)")} inputMode="decimal" value={reserve} onChange={event=>setReserve(event.target.value)} required/></label>
        <button type="submit" disabled={busy||!oneId||!ownerScope||unconfirmed||!storageChecked||storageError||!valid||pending.some(item=>item.budgetId===selected||!selected&&item.expectedRevision===0)}>{copy("예산 저장","Save budget")}</button>
      </form>
      {pending.map(item=><article className={styles.card} key={item.commandId}><strong>{copy("예산이 저장됐는지 확인이 필요해요","This budget may not be saved yet")}</strong><span>{item.limitUsd===null?copy("한도 없이 비용만 기록","No limit, only record costs"):copy(`한도 ${dollars(item.limitUsd)}`,`Limit ${dollars(item.limitUsd)}`)} · {copy("잡아 둘 금액","Set aside")} {dollars(item.reserveUsd)}</span><button type="button" disabled={busy||storageError} onClick={()=>void configure(item)}>{copy("저장됐는지 확인","Check if it was saved")}</button></article>)}
      {status&&<p role="status">{status}</p>}
      <button type="button" onClick={()=>void onRefresh()}>{copy("최신 비용 다시 확인","Refresh costs")}</button>
      {!unconfirmed&&ownerScope&&!items.length&&<p>{copy("저장한 예산이 없어요. 새 업무는 한도 없이 실행하고 비용만 기록해요.","No budget is saved. New tasks run without a limit and only record costs.")}</p>}
      {items.map(item=><article className={styles.card} key={item.budgetId} data-one-budget={item.budgetId}><strong>{personalOneBudgetName(item,locale)}</strong><small>{copy("설정 버전","Version")} {item.revision}</small><dl><dt>{copy("확인된 비용","Confirmed cost")}</dt><dd>{dollars(item.knownSubtotalUsd)}</dd><dt>{copy("잡아 둔 금액","Set aside")}</dt><dd>{dollars(item.reservedUsd)}</dd><dt>{copy("비용 확인 안 된 건수","Unconfirmed charges")}</dt><dd>{item.unknownCount}</dd><dt>{copy("비용을 기다리는 실행","Runs awaiting final cost")}</dt><dd>{item.unresolvedRuns}</dd><dt>{copy("더 쓸 수 있는 금액","Left to use")}</dt><dd>{item.availableUsd===null?copy("한도 없음","No limit"):dollars(item.availableUsd)}</dd></dl>{(item.unknownCount>0||item.unresolvedRuns>0)&&<p>{copy("아직 확인 안 된 비용이 있어서 실제 총액은 위 금액보다 클 수 있어요.","Some charges are not confirmed yet, so the real total may be higher.")}</p>}</article>)}
    </div>
  </OneBottomSheet>;
}
