import { randomUUID } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { readFile, lstat } from "node:fs/promises";
import {
	createRuntime,
	inspectStorageCompatibility,
	migrateRuntimeProfiles,
	readStoredRuntimeMetadata,
	type RuntimeOptions,
	type JsonObject,
} from "@pakka/agent";
import { frozen } from "@pakka/protocol/extensions";
import { inspectWriter } from "./maintenance.ts";
import { maintenanceGateFile } from "./maintenance-gate.ts";
import { hash } from "./extension-source.ts";
import {
	assertPlainPath,
	privateDirectory,
	writeNewPrivateText,
	verifyPrivatePath,
} from "./private-files.ts";
import { compatibility, MOD_STORE, readLedger } from "./mod-state.ts";
import type { PreparedMods } from "./mod-loader.ts";

/** A fresh observation, never permission to retry a release. No process identifiers are published. */
export class SessionWriterUnavailable extends Error {
	readonly sessionId: string;
	readonly writer: "active" | "exited" | "unknown" | "free";
	constructor(sessionId: string, writer: SessionWriterUnavailable["writer"]) {
		super("Session writer unavailable; inspect the original before reopening");
		this.name = "SessionWriterUnavailable";
		this.sessionId = sessionId;
		this.writer = writer;
	}
}
const blockers = {
	maintenance: "Session maintenance in progress",
	"migration-required": "Session storage migration required",
	"approval-required": "Session profile approval required",
	"profile-blocked": "Session profile incompatible",
	"identity-unverified": "Managed Session identity unverified",
	"native-pending": "Pending native work needs reconciliation",
	unconfirmed: "Managed Session preflight required",
} as const;
/** Only for a retained, still identical exited registration. Carries no raw errors or local paths. */
export class SessionReopenBlocked extends Error {
	readonly sessionId: string;
	readonly reason: keyof typeof blockers;
	constructor(sessionId: string, reason: keyof typeof blockers) {
		super(blockers[reason]);
		this.name = "SessionReopenBlocked";
		this.sessionId = sessionId;
		this.reason = reason;
	}
}
const ownerStore = { namespace: "pocket.mod-owner", maxBytes: 1024 };
const bootstrapStore = { namespace: "pocket.bootstrap", maxBytes: 65536 };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
type Source = {
	readonly pack: PreparedMods;
	readonly runtime: RuntimeOptions;
	readonly ownerId: (data: JsonObject, conversations: readonly string[]) => string;
	readonly controller?: string;
	readonly retainWriters?: boolean;
	readonly check?: () => void;
};
async function held(path: string) {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}
function original(options: RuntimeOptions) {
	const path = options.reopenSessionFile;
	if (!path) throw Error("Explicit original Session required");
	const storageDir = dirname(resolve(path)),
		sessionId = basename(storageDir);
	if (
		!uuid.test(sessionId) ||
		resolve(path) !== resolve(options.dataDir, "sessions", sessionId, "main.sqlite") ||
		(options.reservedSessionId !== undefined && options.reservedSessionId !== sessionId)
	)
		throw Error("Original Session binding mismatch");
	return { storageDir, sessionId };
}
async function snapshot(source: Source) {
	const { runtime, pack } = source;
	const { storageDir, sessionId } = original(runtime);
	source.check?.();
	await assertPlainPath(runtime.reopenSessionFile!);
	const file = await lstat(runtime.reopenSessionFile!);
	if (!file.isFile() || file.nlink !== 1) throw Error("Original storage identity unavailable");
	const maintenance = (
		await Promise.all(
			[
				maintenanceGateFile(runtime.dataDir),
				join(runtime.dataDir, "pakka-product-maintenance.json"),
				join(runtime.dataDir, "pakka-restored-hold.json"),
				join(storageDir, "pakka-maintenance.json"),
			].map(held),
		)
	).some(Boolean);
	const identity = { storageDir, expectedSessionId: sessionId };
	const storage = await inspectStorageCompatibility(identity);
	const saved = await readStoredRuntimeMetadata({
		...identity,
		stores: [ownerStore, MOD_STORE, ...(source.controller ? [] : [bootstrapStore])],
	});
	if (!source.controller) source.ownerId(saved.stores[bootstrapStore.namespace]!.data, saved.conversationIds);
	const marker = saved.stores[ownerStore.namespace]!;
	if (
		marker.version !== 0 &&
		(marker.version !== 1 ||
			marker.data.schema !== 1 ||
			marker.data.sessionId !== sessionId ||
			marker.data.controller !== (source.controller ?? sessionId) ||
			Object.keys(marker.data).length !== 3)
	)
		throw Error("Unknown managed Session identity");
	const record = saved.stores[MOD_STORE.namespace]!;
	const ledger = readLedger(record, sessionId);
	const requirements = ledger.rows.map((row) => ({
		conversationId: row.conversationId,
		...compatibility(
			row,
			pack.entries.find((e) => e.view.facet === "backend" && e.view.manifest.id === row.extension)?.mod,
		),
	}));
	const profile = await migrateRuntimeProfiles({ ...identity, runtime });
	const native = {
		pendingTasks: profile.pendingTasks,
		queuedInputs: profile.queuedInputs,
		pendingRecords: profile.pendingRecords,
	};
	const confirmed = marker.version === 1 || record.version > 0;
	const report = {
		sessionId,
		identity: confirmed ? ("confirmed" as const) : ("unverified" as const),
		schema: storage.requiresWriterMigration ? ("migration-required" as const) : ("compatible" as const),
		maintenance,
		approval: profile.reopen,
		native,
		requirements,
		issues: pack.issues,
		revision: record.version,
	};
	source.check?.();
	return { report, digest: hash(JSON.stringify([report, profile.digest, saved, pack.locks])) };
}

function blocker(
	report: Awaited<ReturnType<typeof snapshot>>["report"],
	retained: boolean,
): keyof typeof blockers | undefined {
	if (report.maintenance) return "maintenance";
	if (report.schema !== "compatible") return "migration-required";
	if (report.approval === "approval-required") return "approval-required";
	if (report.approval !== "compatible") return "profile-blocked";
	if (retained && report.identity !== "confirmed") return "identity-unverified";
	if (retained && Object.values(report.native).some((n) => n !== 0)) return "native-pending";
}
/** Local, trusted, read-only preflight. Capabilities are declared; activation is a separate fact. */
export async function inspectOriginal(source: Source) {
	const { sessionId } = original(source.runtime);
	const observe = () => inspectWriter(source.runtime.dataDir, sessionId).catch(() => null);
	const before = await observe();
	const { report } = await snapshot(source);
	const after = await observe();
	const writer =
		before !== null &&
		after !== null &&
		before?.preview.confirmDigest === after?.preview.confirmDigest &&
		before?.preview.writerState === after?.preview.writerState
			? (after?.preview.writerState ?? "free")
			: ("unknown" as const);
	return frozen({ ...report, writer, activation: "not-run" as const });
}

/** The caller supplies either the product identity or a confirmed child registration of the live controller. */
export async function openManagedOriginal(source: Source) {
	const { runtime, controller } = source;
	const check = source.check ?? (() => {});
	if (runtime.reopenGuard) throw Error("Conflicting managed reopen policies");
	check();
	if (!runtime.reopenSessionFile) {
		const opened = await createRuntime(runtime);
		try {
			const sessionId = opened.view().sessionId;
			await opened
				.store(ownerStore)
				.compareAndSet(0, { schema: 1, sessionId, controller: controller ?? sessionId }, check);
			return opened;
		} catch (error) {
			await opened.close();
			throw error;
		}
	}
	const { sessionId } = original(runtime);
	const observe = () => inspectWriter(runtime.dataDir, sessionId).catch(() => null);
	const saved = await observe();
	check();
	if (saved === null || (saved && (source.retainWriters || saved.preview.writerState !== "exited")))
		throw new SessionWriterUnavailable(sessionId, saved?.preview.writerState ?? "unknown");
	const retained = saved && { pid: saved.preview.pid, nonce: saved.preview.nonce, original: saved.original };
	let approved: string | undefined;
	try {
		return await createRuntime({
			...runtime,
			reservedSessionId: sessionId,
			reopenGuard: {
				check,
				retained,
				validate: async (phase) => {
					const { report, digest } = await snapshot(source);
					const reason = blocker(report, !!retained);
					if (reason) throw Error(blockers[reason]);
					if (phase === "claimed") {
						if (!approved || digest !== approved) throw Error("Original Session changed during handoff");
						return;
					}
					if (retained) {
						const dir = join(runtime.dataDir, "writer-preservation"),
							path = join(dir, sessionId + "-" + randomUUID() + ".json");
						check();
						await privateDirectory(dir);
						await writeNewPrivateText(path, retained.original);
						await verifyPrivatePath(path);
						if ((await readFile(path, "utf8")) !== retained.original)
							throw Error("Retained claim preservation failed");
						const claim = await inspectWriter(runtime.dataDir, sessionId);
						if (
							claim?.original !== retained.original ||
							claim.preview.writerState !== "exited" ||
							(await snapshot(source)).digest !== digest
						)
							throw Error("Original Session handoff superseded");
					}
					check();
					approved = digest;
				},
			},
		});
	} catch (error) {
		// A native profile refusal may precede the host hook. Classify only facts independently
		// visible between two observations of the original exited claim. Never retry a release.
		check();
		const confirm = async () => {
			const current = await observe();
			check();
			if (!saved && current === undefined) throw error;
			if (!saved || current?.original !== saved.original || current.preview.writerState !== "exited") {
				throw new SessionWriterUnavailable(
					sessionId,
					current === null ? "unknown" : (current?.preview.writerState ?? "free"),
				);
			}
		};
		await confirm();
		const latest = await snapshot(source).catch(() => undefined);
		check();
		await confirm();
		if (!latest) throw new SessionReopenBlocked(sessionId, "unconfirmed");
		const reason = blocker(latest.report, true);
		if (reason) throw new SessionReopenBlocked(sessionId, reason);
		// The verified gates are clear, but a contender may still be preserving the same claim.
		// Report the last observation only; the caller must inspect again before taking any action.
		throw new SessionWriterUnavailable(sessionId, "exited");
	}
}
