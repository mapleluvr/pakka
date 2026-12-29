import type { ConversationRef, RuntimeStoreSnapshot, JsonObject } from "@pakka/agent";
import { identity } from "@pakka/protocol";
import { extensionId, frozen, isRecord } from "@pakka/protocol/extensions";
import type {
	ExtensionJson,
	ExtensionOperation,
	ExtensionPermission,
	ModContract,
	ModRequirement,
} from "@pakka/protocol/extensions";
import { decodeJson, decodeOperation, decodeTarget, modKey, modVersion } from "@pakka/protocol/extension-rpc";
import { hash } from "./extension-source.ts";

/** This namespace is internal to the product. The entire original ledger is one Session document. */
export const MOD_STORE = Object.freeze({ namespace: "pocket.mod-state", maxBytes: 4194304 });
export interface ModRow {
	readonly extension: string;
	readonly conversationId: string;
	readonly key: string;
	readonly version: number;
	readonly revision: number;
	readonly value: ExtensionJson;
	readonly pending: boolean;
}
export interface ModReceipt {
	readonly target: ConversationRef;
	readonly fingerprint: string;
	readonly permission: ExtensionPermission;
	readonly operation: ExtensionOperation;
}
export interface ModLedger {
	readonly schema: 1;
	readonly sessionId: string;
	readonly rows: ModRow[];
	readonly receipts: ModReceipt[];
}
const invalid = (): never => {
	throw Error("Unconfirmed Session Mod state");
};
export const modId = (extension: string, person: string, target: ConversationRef, requestId: string) =>
	"mod-" +
	target.sessionId +
	"-" +
	hash(JSON.stringify([extension, person, target.sessionId, target.conversationId, requestId])).slice(0, 48);
const exact = (v: unknown, fields: string) => isRecord(v) && Object.keys(v).sort().join(",") === fields;
export function readLedger(snapshot: RuntimeStoreSnapshot, sessionId: string): ModLedger {
	const data = snapshot.data;
	if (snapshot.version === 0 && Object.keys(data).length === 0)
		return { schema: 1, sessionId, rows: [], receipts: [] };
	if (
		!exact(data, "receipts,rows,schema,sessionId") ||
		data.schema !== 1 ||
		data.sessionId !== sessionId ||
		!Array.isArray(data.rows) ||
		!Array.isArray(data.receipts) ||
		data.receipts.length !== snapshot.version ||
		data.receipts.length > 4096 ||
		data.rows.length > 1024
	)
		return invalid();
	const rows = new Map<string, number>(),
		receipts = new Set<string>();
	for (const row of data.rows) {
		if (
			!isRecord(row) ||
			!exact(row, "conversationId,extension,key,pending,revision,value,version") ||
			!identity(row.conversationId) ||
			!extensionId(row.extension) ||
			!modKey(row.key) ||
			!modVersion(row.version) ||
			!modVersion(row.revision) ||
			typeof row.pending !== "boolean"
		)
			return invalid();
		const key = row.extension + ":" + row.conversationId;
		if (rows.has(key)) return invalid();
		rows.set(key, row.revision);
		decodeJson(row.value);
	}
	for (const receipt of data.receipts) {
		if (
			!isRecord(receipt) ||
			!exact(receipt, "fingerprint,operation,permission,target") ||
			!["send", "steer", "manage", "extensions.install"].some((p) => p === receipt.permission) ||
			typeof receipt.fingerprint !== "string" ||
			!/^[0-9a-f]{64}$/.test(receipt.fingerprint)
		)
			return invalid();
		const op = decodeOperation(receipt.operation),
			target = decodeTarget(receipt.target);
		const key = op.extension + ":" + target.conversationId;
		if (
			target.sessionId !== sessionId ||
			op.state !== "done" ||
			op.id !== modId(op.extension, op.actorId, target, op.requestId) ||
			receipts.has(op.id) ||
			!rows.get(key)
		)
			return invalid();
		rows.set(key, rows.get(key)! - 1);
		receipts.add(op.id);
	}
	if ([...rows.values()].some((n) => n !== 0)) return invalid();
	// SAFETY: closed rows, receipts, target provenance and their cross-references were checked above.
	return structuredClone(data) as unknown as ModLedger;
}
export function encodeLedger(data: ModLedger): JsonObject {
	// SAFETY: callers contribute only structured-cloned JSON and identities, verified again on the read path.
	const result = structuredClone(data) as unknown as JsonObject;
	readLedger({ data: result, version: data.receipts.length }, data.sessionId);
	return result;
}
export function compatibility(row: ModRow, contract?: ModContract): ModRequirement {
	const format = contract?.state,
		matches = contract?.id === row.extension && format?.key === row.key;
	const read = !!(matches && format?.read.includes(row.version));
	const write = !!(read && format?.write.includes(row.version));
	return frozen({
		extension: row.extension,
		key: row.key,
		version: row.version,
		read,
		write,
		resume: !!(write && format?.resume.includes(row.version)),
		pending: row.pending,
	});
}
