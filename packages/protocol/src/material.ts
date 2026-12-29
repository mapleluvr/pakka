import type { AgentRef } from "./pocket.ts";

export interface MaterialSource {
	readonly extension: string;
	readonly generation: string;
	readonly resource: string;
	readonly revision: string;
	readonly region?: {
		readonly x: number;
		readonly y: number;
		readonly width: number;
		readonly height: number;
	};
}
export type MaterialMode = "snapshot" | "reference";
export interface MaterialLocator {
	readonly target: AgentRef;
	readonly id: string;
}
export interface MaterialOrigin {
	readonly target: AgentRef;
	readonly source: MaterialSource;
}
export interface MaterialLookup {
	readonly target: AgentRef;
	readonly requestId: string;
}
export interface MaterialRange {
	readonly offset: number;
	readonly length: number;
}
export interface MaterialInfo extends MaterialOrigin {
	readonly mode: MaterialMode;
	readonly mediaType: "image/png" | "text/plain";
	readonly note: string;
}
export interface MaterialHandle extends MaterialInfo, MaterialLocator {
	readonly actorId: string;
	readonly serverId: string;
	readonly byteLength: number;
	readonly sha256: string;
	readonly expiresAt: number;
}
export interface MaterialPublish extends MaterialInfo, MaterialLookup {
	/** Opaque comparison value returned by head. Never fill it from a different preview. */
	readonly previous: string | null;
	readonly bytes: Uint8Array;
}
export interface MaterialChunk {
	readonly bytes: Uint8Array;
	readonly nextOffset: number | null;
}
