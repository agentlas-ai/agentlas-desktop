import { isBusinessRevision as isRevision } from "./context";

export const BUSINESS_NATIVE_SHARING_SCHEMA = "agentlas.business.native-sharing.v1" as const;
export interface BusinessNativeCustodyReceipt {
  readonly schema: typeof BUSINESS_NATIVE_SHARING_SCHEMA; readonly receiptId: string; readonly associationId: string;
  readonly idempotencyKey: string; readonly kind: "packet" | "revoke"; readonly packetDigest: string | null; readonly nativePacketDigest: string | null;
  readonly sourceRevision: number; readonly consentRevision: number; readonly replayed: boolean;
}
/** Cross-runtime signature encoding. No getters, sparse arrays, undefined, secrets,
 * floats or coercions enter signed bytes. Object keys sort; array order is retained. */
export function businessNativeCanonical(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (isRevision(value)) return String(value);
  if (Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype && Reflect.ownKeys(value).length === value.length + 1
    && Reflect.ownKeys(value).every(k => typeof k === "string" && (k === "length" || /^(0|[1-9][0-9]*)$/.test(k)) && Object.hasOwn(Object.getOwnPropertyDescriptor(value,k)!,"value")))
    return "[" + value.map(businessNativeCanonical).join(",") + "]";
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype
    && Reflect.ownKeys(value).every(k => typeof k === "string" && Object.getOwnPropertyDescriptor(value, k)?.enumerable
      && Object.hasOwn(Object.getOwnPropertyDescriptor(value, k)!, "value")))
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + businessNativeCanonical((value as Record<string, unknown>)[k])).join(",") + "}";
  throw new Error("business_native_invalid_canonical");
}
