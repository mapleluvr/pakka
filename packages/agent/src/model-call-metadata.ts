import type { JsonObject, UsageDTO } from "./types.ts";

/** Metadata of one committed assistant attempt; identifiers come from its enclosing entry and message index. */
export interface ModelCallMetadata {
  readonly model: string | null;
  readonly provider: string | null;
  readonly timestamp: number | null;
  /** Attribution only, including when the inherited source identity cannot be disclosed. */
  readonly inherited: boolean;
  readonly usage: UsageDTO | null;
}
const object = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const name = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 512 ? v : null;

/** Legacy zero-filled error messages carry no evidence that a provider reported zero usage. */
export function modelCallMetadata(message: JsonObject, inherited: boolean): ModelCallMetadata {
  const raw = message.usage;
  let usage: UsageDTO | null = null;
  if (object(raw) && finite(raw.input) && finite(raw.output) && finite(raw.cacheRead) && finite(raw.cacheWrite) && finite(raw.totalTokens) && [raw.input,raw.output,raw.cacheRead,raw.cacheWrite,raw.totalTokens].some(v => v > 0)) {
    // Native message costs preserve pricing at response time; a zero-filled/default price is not a known bill.
    const cost = object(raw.cost) && finite(raw.cost.total) && raw.cost.total > 0 ? raw.cost.total : null;
    usage = {input:raw.input,output:raw.output,cacheRead:raw.cacheRead,cacheWrite:raw.cacheWrite,totalTokens:raw.totalTokens,cost};
  }
  return {model:name(message.model),provider:name(message.provider),timestamp:finite(message.timestamp) ? message.timestamp : null,inherited,usage};
}
