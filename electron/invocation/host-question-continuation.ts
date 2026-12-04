import type { McpInvocationRequest } from "../../shared/types";
import type { InvocationExecutionContext } from "../mcp/client";
import type { InvocationWorkspaceBinding } from "./workspace-binding";
import { getCommittedQuestionContinuation, readCommittedQuestionHostFence } from "../confirm";
import { questionContinuationHostFenceMatches, type QuestionContinuationHostFence } from "../confirm/question-host-fence";
import { canonicalInvocationRequestJson } from "../store/invocation-admissions";
import { invocationProcessOwner } from "../store/invocation-run-owners";

/** No structural/wire representation can mint this host-local continuation. */
declare const preparedQuestionBrand: unique symbol;
export interface PreparedHostQuestionContinuation { readonly [preparedQuestionBrand]: true }
interface PreparedQuestion {
  chatId: string; sourceMessageId: string; reply: string; requestHash: string;
  request: McpInvocationRequest; workspaceBinding?: InvocationWorkspaceBinding;
  executionContext: InvocationExecutionContext; fence: QuestionContinuationHostFence;
  processOwner: ReturnType<typeof invocationProcessOwner>;
  requestJson: string;
  /** Trusted composition only, held privately; never supplied through extension/renderer input. */
  assertCurrent: () => void;
  beforeSourceStart: () => void;
}
const preparedQuestions = new WeakMap<object,PreparedQuestion>();
const fail = (): never => { throw Object.assign(new Error("question-host-preparation-invalid"), {code:"question-host-preparation-invalid"}); };

/** Run immediately before reservation and again at the real source start boundary. */
export function assertPreparedHostQuestionContinuation(token: PreparedHostQuestionContinuation,
  expected: {chatId:string;sourceMessageId:string;requestHash:string}): Readonly<PreparedQuestion> {
  const value = token && typeof token === "object" ? preparedQuestions.get(token) : undefined;
  if (!value || value.chatId !== expected.chatId || value.sourceMessageId !== expected.sourceMessageId
    || value.requestHash !== expected.requestHash) return fail();
  const owner = invocationProcessOwner();
  if(owner.ownerId !== value.processOwner.ownerId || owner.ownerKind !== value.processOwner.ownerKind) return fail();
  const intent = getCommittedQuestionContinuation(value.chatId,value.sourceMessageId,value.reply);
  if(!intent || intent.runId !== value.request.runId || intent.requestHash !== value.requestHash
    || !questionContinuationHostFenceMatches(readCommittedQuestionHostFence(value.chatId,value.sourceMessageId),value.fence)) return fail();
  // Captured facts alone are insufficient after a busy/retry await. This private
  // validator re-reads the actual domain, owner/account, Stop, stage and lifetime.
  value.assertCurrent();
  if(canonicalInvocationRequestJson(value.request) !== value.requestJson) return fail();
  return value;
}
