import { isAbsolute, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import {
	StoredHistoryReadRefusal,
	type Runtime,
	type JsonObject,
	type ConversationRef,
	type ConversationHistoryAddress,
	type StoredConversationQuery,
	type StoredConversationResult,
} from "@pakka/agent";
import type {
	PocketCreationDefaults,
	PocketDirectoryView,
	PocketManagedSession,
} from "@pakka/protocol/pocket";
import type {
	PocketAuthority,
	PocketPeople,
	PocketWorkspace,
	PocketWorkspaceClient,
} from "@pakka/server/pocket";
import {
	resolveDirectory,
	listDirectories,
	createDirectory,
	directoryWithin,
	type DirectoryCreation,
} from "@pakka/server/pocket";

export type ManagedSession = PocketManagedSession;
export interface SessionCreation {
	readonly requestId: string;
	readonly name: string;
	readonly cwd: string;
}
interface Registration extends SessionCreation {
	bootstrap?: { cwd: string; cwdRoots: string[] };
	id: string;
	actorId: string;
	fingerprint: string;
	status: "ready" | "unknown";
}
export interface ManagedSessions {
	readonly workspace: PocketWorkspace;
	/** Trusted composition only. References remain native; this is not a combined Runtime. */
	runtimeFor(ref: Pick<ConversationRef, "sessionId">): Runtime;
	runtimes(): readonly Runtime[];
	/** Confirmed original registration only; returns saved history, never an execution binding. */
	readStored(
		actor: PocketAuthority,
		reference: ConversationHistoryAddress,
		query: StoredConversationQuery,
		signal?: AbortSignal,
	): Promise<StoredConversationResult>;
	list(actor: PocketAuthority): Promise<readonly ManagedSession[]>;
	defaults(actor: PocketAuthority): Promise<PocketCreationDefaults>;
	directories(
		actor: PocketAuthority,
		input: { readonly path?: string; readonly places?: readonly string[] },
	): Promise<PocketDirectoryView>;
	createDirectory(actor: PocketAuthority, input: DirectoryCreation): Promise<string>;
	create(actor: PocketAuthority, input: SessionCreation): Promise<ManagedSession>;
	lookup(actor: PocketAuthority, input: SessionCreation): Promise<ManagedSession | null>;
	/** Explicitly reopen the original confirmed storage; never initialize or replace it. */
	reopen(actor: PocketAuthority, sessionId: string, signal?: AbortSignal): Promise<ManagedSession>;
	close(): Promise<void>;
}
export class SessionCreationConflict extends Error {}
export class SessionCreationRefused extends Error {}
export class SessionReopenRefused extends Error {}
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const id = (value: unknown): value is string =>
	typeof value === "string" &&
	/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value) &&
	!["constructor", "prototype", "__proto__"].includes(value);
const name = (value: unknown): value is string =>
	typeof value === "string" && !!value.trim() && value.length <= 80 && !/[\x00-\x1f\x7f]/.test(value);
const uuid = (value: unknown): value is string =>
	typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
export function decodeSessionRegistrations(data: JsonObject, version: number): Registration[] {
	if (version === 0 && Object.keys(data).length === 0) return [];
	if (
		Object.keys(data).sort().join(",") !== "registrations,schema" ||
		(data.schema !== 1 && data.schema !== 2) ||
		!Array.isArray(data.registrations) ||
		data.registrations.length > 31
	)
		throw Error("Invalid managed Session registry");
	const rows: Registration[] = [];
	for (const raw of data.registrations) {
		if (
			!raw ||
			typeof raw !== "object" ||
			Array.isArray(raw) ||
			Object.keys(raw)
				.filter((key) => !(data.schema === 2 && key === "bootstrap"))
				.sort()
				.join(",") !== "actorId,cwd,fingerprint,id,name,requestId,status" ||
			!uuid(raw.id) ||
			!id(raw.actorId) ||
			!id(raw.requestId) ||
			!name(raw.name) ||
			typeof raw.cwd !== "string" ||
			!raw.cwd ||
			raw.cwd.length > 8192 ||
			typeof raw.fingerprint !== "string" ||
			!/^[a-f0-9]{64}$/.test(raw.fingerprint) ||
			!["ready", "unknown"].includes(String(raw.status))
		)
			throw Error("Invalid managed Session registration");
		const fixed = raw.bootstrap;
		const path = (v: unknown): v is string =>
			typeof v === "string" && v.length <= 8192 && isAbsolute(v) && !/[\x00-\x1f\x7f]/.test(v);
		if (
			fixed !== undefined &&
			(!fixed ||
				typeof fixed !== "object" ||
				Array.isArray(fixed) ||
				Object.keys(fixed).sort().join(",") !== "cwd,cwdRoots" ||
				!path(fixed.cwd) ||
				!Array.isArray(fixed.cwdRoots) ||
				!fixed.cwdRoots.length ||
				fixed.cwdRoots.length > 64 ||
				!fixed.cwdRoots.every(path) ||
				!directoryWithin(fixed.cwd, fixed.cwdRoots))
		)
			throw Error("Invalid managed Session bootstrap");
		rows.push({
			...(fixed === undefined ? {} : { bootstrap: { cwd: fixed.cwd, cwdRoots: [...fixed.cwdRoots] } }),
			id: raw.id,
			actorId: raw.actorId,
			requestId: raw.requestId,
			name: raw.name,
			cwd: raw.cwd,
			fingerprint: raw.fingerprint,
			status: raw.status === "ready" ? "ready" : "unknown",
		});
	}
	if (
		new Set(rows.map((row) => row.id)).size !== rows.length ||
		new Set(rows.map((row) => JSON.stringify([row.actorId, row.requestId]))).size !== rows.length
	)
		throw Error("Duplicate managed Session registration");
	return rows;
}

function registryData(rows: readonly Registration[]): JsonObject {
	return {
		schema: 2,
		registrations: rows.map((row) => ({
			...(row.bootstrap ? { bootstrap: row.bootstrap } : {}),
			id: row.id,
			actorId: row.actorId,
			requestId: row.requestId,
			name: row.name,
			cwd: row.cwd,
			fingerprint: row.fingerprint,
			status: row.status,
		})),
	};
}

/** Legacy registrations lack a fixed bootstrap. Only a direct identity may be pinned;
 * an external selection can remain readable on the strength of its original roots. */
export async function legacyDirectoryIdentity(
	cwd: string,
	defaultCwd: string | undefined,
	childRoots: readonly string[],
	parentRoots: readonly string[],
) {
	const canonical = await resolveDirectory(cwd, null);
	if (resolve(cwd) === canonical && defaultCwd === canonical) return { canonical, pin: true };
	if (!directoryWithin(canonical, parentRoots) && childRoots.includes(canonical))
		return { canonical, pin: false };
	return undefined;
}

/** Explicit Session directory: one public Runtime and one writer for each registered storage. */
export async function createManagedSessions(options: {
	readonly runtime: Runtime;
	readonly people: PocketPeople;
	readonly workspace: PocketWorkspace;
	readonly profiles: readonly string[];
	readonly open: (input: {
		readonly id: string;
		readonly cwd: string;
		readonly reopen: boolean;
		readonly check?: () => void;
		readonly cwdRoots?: readonly string[];
	}) => Promise<Runtime>;
	readonly workspaceFor: (runtime: Runtime) => PocketWorkspace;
	/** Trusted source locator/reader; the Session directory validates registration and grant first. */
	readonly readStored?: (
		reference: ConversationHistoryAddress,
		query: StoredConversationQuery,
		check: () => void,
		signal?: AbortSignal,
	) => Promise<StoredConversationResult>;
}): Promise<ManagedSessions> {
	const { runtime, people } = options;
	const rootId = runtime.view().sessionId;
	const store = runtime.store({ namespace: "pocket.sessions", maxBytes: 65536 });
	const entries = new Map<string, { runtime: Runtime; workspace: PocketWorkspace; published: boolean }>([
		[rootId, { runtime, workspace: options.workspace, published: true }],
	]);
	// Failed cleanup retains ownership and cannot be converted into a second open.
	const quarantined = new Map<string, Runtime>();
	const closeUnpublished = async (sessionId: string, opened: Runtime): Promise<boolean> => {
		try {
			await opened.close();
			return true;
		} catch {
			quarantined.set(sessionId, opened);
			return false;
		}
	};
	let tail: Promise<unknown> = Promise.resolve();
	let historyClosed = false;
	const serial = <T>(operation: () => Promise<T>): Promise<T> => {
		const running = tail.then(operation);
		tail = running.then(
			() => {},
			() => {},
		);
		return running;
	};
	const currentRows = async () => {
		const saved = await store.snapshot();
		const rows = decodeSessionRegistrations(saved.data, saved.version);
		if (rows.some((row) => row.id === rootId)) throw Error("Managed Session registry aliases its controller");
		return { version: saved.version, rows };
	};
	const remember = (row: Registration, opened: Runtime) => {
		if (opened.view().sessionId !== row.id || opened.view().phase !== "ready" || entries.has(row.id))
			throw Error("Managed Session identity conflict");
		entries.set(row.id, {
			runtime: opened,
			workspace: options.workspaceFor(opened),
			published: row.status === "ready",
		});
	};
	const openConfirmed = async (row: Registration, check: () => void) => {
		check();
		let opened: Runtime | undefined;
		try {
			opened = await options.open({ id: row.id, cwd: row.cwd, ...row.bootstrap, reopen: true, check });
			check();
			if (!row.bootstrap) {
				// The legacy opener verified the original provenance, profile and roots fingerprints.
				// A mutable Conversation configuration is not evidence of its bootstrap directory.
				const cwdRoots = [...opened.directoryRoots()];
				const identity = await legacyDirectoryIdentity(
					row.cwd,
					opened.profileChoices().find((p) => p.id === "default")?.cwd,
					cwdRoots,
					runtime.directoryRoots(options.profiles),
				);
				check();
				if (!identity) throw Error("Legacy Session directory identity unavailable");
				if (identity.pin) {
					const { canonical } = identity;
					const saved = await currentRows();
					check();
					const current = saved.rows.find((value) => value.id === row.id);
					if (JSON.stringify(current) !== JSON.stringify(row)) throw Error("Session registration changed");
					const data = registryData(
						saved.rows.map((value) =>
							value.id === row.id ? { ...value, bootstrap: { cwd: canonical, cwdRoots } } : value,
						),
					);
					// A full legacy registry stays readable without rewriting or raising its bound.
					if (Buffer.byteLength(JSON.stringify(data)) <= 65536)
						await store.compareAndSet(saved.version, data, check);
				}
			}
			check();
			remember(row, opened);
		} catch {
			if (opened) await closeUnpublished(row.id, opened);
			// A storage failure is local, but lost authority must not publish a result.
			check();
		}
	};
	const readyRows = (await currentRows()).rows.filter((row) => row.status === "ready");
	if (readyRows.length > 1 && readyRows.every((row) => row.bootstrap)) {
		const openedRows = await Promise.all(
			readyRows.map(async (row) => {
				try {
					return await options.open({ id: row.id, cwd: row.cwd, ...row.bootstrap, reopen: true });
				} catch {
					return undefined;
				}
			}),
		);
		for (let i = 0; i < readyRows.length; i++) {
			const opened = openedRows[i];
			if (!opened) continue;
			try {
				remember(readyRows[i]!, opened);
			} catch {
				await closeUnpublished(readyRows[i]!.id, opened);
			}
		}
	} else {
		for (const row of readyRows) {
			// Unconfirmed initialization never re-enters native creation or clears a writer lock.
			await openConfirmed(row, () => {});
		}
	}
	const entry = (ref: Pick<ConversationRef, "sessionId">) => {
		const found = entries.get(ref.sessionId);
		if (!found?.published) throw Error("Managed Session unavailable");
		return found;
	};
	const clientFor = (actor: PocketAuthority, ref: Pick<ConversationRef, "sessionId">) =>
		entry(ref).workspace.bind(actor);
	const publicRow = (row: Registration): ManagedSession => {
		const retained = entries.get(row.id);
		const status =
			row.status === "ready" && (!retained?.published || retained.runtime.view().phase !== "ready")
				? "unavailable"
				: row.status;
		const problem: ManagedSession["problem"] =
			status === "unavailable"
				? Object.freeze({
						kind: quarantined.has(row.id)
							? "cleanup-unconfirmed"
							: retained
								? "runtime-unavailable"
								: "open-failed",
						canReopen: !retained && !quarantined.has(row.id),
					})
				: undefined;
		return Object.freeze({
			id: row.id,
			name: row.name,
			cwd: row.bootstrap?.cwd ?? row.cwd,
			status,
			...(problem ? { problem } : {}),
		});
	};
	const validInput = (raw: SessionCreation): SessionCreation => {
		if (
			!raw ||
			Object.keys(raw).sort().join(",") !== "cwd,name,requestId" ||
			!id(raw.requestId) ||
			!name(raw.name) ||
			typeof raw.cwd !== "string" ||
			!raw.cwd ||
			raw.cwd.length > 8192
		)
			throw new SessionCreationRefused("Invalid Session creation input");
		return Object.freeze({ requestId: raw.requestId, name: raw.name.trim(), cwd: raw.cwd });
	};
	const checkCreate = (actor: PocketAuthority) => people.check(actor, "create");
	const findOriginal = (rows: Registration[], actorId: string, input: SessionCreation) => {
		const found = rows.find((row) => row.actorId === actorId && row.requestId === input.requestId);
		if (found && found.fingerprint !== digest(input))
			throw new SessionCreationConflict("Session request conflict");
		return found;
	};
	// Keep native receipt IDs intact. The parent is an independent routing field, never an invented receipt alias.
	const routeReceipt = (
		actor: PocketAuthority,
		nativeId: string,
		action: "receipt" | "wait" | "withdraw",
		sessionId = rootId,
		signal?: AbortSignal,
	) => {
		const client = clientFor(actor, { sessionId });
		return action === "wait" ? client.wait(nativeId, signal) : client[action](nativeId);
	};
	const workspace = Object.freeze<PocketWorkspace>({
		registerResources: options.workspace.registerResources?.bind(options.workspace),
		checkScheduledInput: (actorId, ref) => entry(ref).workspace.checkScheduledInput(actorId, ref),
		submitScheduled: (actorId, ref, input, check) =>
			entry(ref).workspace.submitScheduled(actorId, ref, input, check),
		bind: (actor): PocketWorkspaceClient => {
			people.current(actor);
			const navigation = async () => {
				const rows = [];
				for (const item of entries.values()) {
					if (item.published && item.runtime.view().phase === "ready")
						rows.push(
							...(await item.workspace.bind(actor).navigation()).map((row) =>
								Object.freeze({ ...row, resourceId: people.resourceId(row.ref) }),
							),
						);
				}
				people.current(actor);
				return Object.freeze(rows);
			};
			const destination = (input: Parameters<PocketWorkspaceClient["create"]>[0]) => ({
				sessionId: input.sessionId ?? input.inherit?.sessionId ?? rootId,
			});
			return Object.freeze<PocketWorkspaceClient>({
				list: async () => Object.freeze((await navigation()).map((row) => row.ref)),
				navigation,
				configuration: (ref) => clientFor(actor, ref).configuration(ref),
				configurationOptions: (ref) => clientFor(actor, ref).configurationOptions(ref),
				composedProfile: (ref, check) => {
					const client = clientFor(actor, ref);
					if (!client.composedProfile) throw new Error("Profile unsupported");
					return client.composedProfile(ref, check);
				},
				profileDirectoryAllowed: (ref, desired, check) =>
					clientFor(actor, ref).profileDirectoryAllowed!(ref, desired, check),
				composedProfileOperation: (change, check, lookupOnly) => {
					const client = clientFor(actor, change.target);
					if (!client.composedProfileOperation) throw new Error("Profile unsupported");
					return client.composedProfileOperation(change, check, lookupOnly);
				},
				changeConfiguration: (original, check) =>
					clientFor(actor, original.target).changeConfiguration(original, check),
				configurationReceipt: (original, check) =>
					clientFor(actor, original.target).configurationReceipt(original, check),
				setMetadata: async (ref, input) =>
					Object.freeze({
						...(await clientFor(actor, ref).setMetadata(ref, input)),
						resourceId: people.resourceId(ref),
					}),
				metadataReceipt: async (ref, input) => {
					const row = await clientFor(actor, ref).metadataReceipt(ref, input);
					return row && Object.freeze({ ...row, resourceId: people.resourceId(ref) });
				},
				create: (input) => clientFor(actor, destination(input)).create(input),
				creationReceipt: (input, fork) =>
					clientFor(actor, fork?.source ?? destination(input)).creationReceipt(input, fork),
				configure: (ref, profile) => clientFor(actor, ref).configure(ref, profile),
				configureAgent: (ref, change) => clientFor(actor, ref).configureAgent(ref, change),
				directories: (ref, input) => clientFor(actor, ref).directories(ref, input),
				createDirectory: (ref, input) => clientFor(actor, ref).createDirectory(ref, input),
				fork: (ref, input) => clientFor(actor, ref).fork(ref, input),
				read: (ref, page) => clientFor(actor, ref).read(ref, page),
				preview: (ref, page, check) => clientFor(actor, ref).preview(ref, page, check),
				observe: (ref, signal) => clientFor(actor, ref).observe(ref, signal),
				observationRevision: (ref) => clientFor(actor, ref).observationRevision(ref),
				readContent: (ref, reference, range, check) =>
					clientFor(actor, ref).readContent(ref, reference, range, check),
				display: (ref, input) => clientFor(actor, ref).display(ref, input),
				submit: (ref, input) => clientFor(actor, ref).submit(ref, input),
				// The existing Session owner performs this observation; lookup never reopens a writer.
				inputReceipt: (ref, input) => clientFor(actor, ref).inputReceipt(ref, input),
				inputHistory: (ref, cursor) => clientFor(actor, ref).inputHistory(ref, cursor),
				primaryWork: async (query, check) => {
					people.checkReadGrant(actor, query.target);
					check?.();
					const owner = entries.get(query.target.sessionId);
					if (!owner?.published || owner.runtime.view().phase !== "ready")
						return { status: "unavailable" as const };
					return owner.workspace.bind(actor).primaryWork(query, check);
				},
				receipt: (nativeId, sessionId) => routeReceipt(actor, nativeId, "receipt", sessionId),
				wait: (nativeId, signal, sessionId) => routeReceipt(actor, nativeId, "wait", sessionId, signal),
				withdraw: (nativeId, sessionId) => routeReceipt(actor, nativeId, "withdraw", sessionId),
				abort: (ref) => clientFor(actor, ref).abort(ref),
			});
		},
	});
	const creationDefaults = async (actor: PocketAuthority): Promise<PocketCreationDefaults> => {
		checkCreate(actor);
		const profile = options.profiles[0]!;
		const template =
			profile === "default"
				? await runtime.configuration(runtime.view().conversations.find((ref) => ref.key === "root")!)
				: runtime.profileChoices().find((row) => row.id === profile)!;
		checkCreate(actor);
		const models = new Map<string, { readonly id: string; readonly model: string }>();
		for (const row of runtime.profileChoices())
			if (row.model && !models.has(row.model))
				models.set(row.model, Object.freeze({ id: row.id, model: row.model }));
		const choices = Object.freeze([...models.values()]);
		return Object.freeze({
			profile,
			presets: Object.freeze([...options.profiles]),
			model: template.model,
			cwd: template.cwd,
			choices,
		});
	};
	return Object.freeze<ManagedSessions>({
		workspace,
		runtimeFor: (ref) => entry(ref).runtime,
		runtimes: () =>
			Object.freeze([...entries.values()].filter((value) => value.published).map((value) => value.runtime)),
		readStored: async (actor, reference, query, signal) => {
			const check = () => {
				if (signal?.aborted) throw new StoredHistoryReadRefusal("cancelled");
				try {
					people.checkReadGrant(actor, reference);
				} catch {
					throw new StoredHistoryReadRefusal("denied");
				}
				if (historyClosed || entries.has(reference.sessionId) || quarantined.has(reference.sessionId))
					throw new StoredHistoryReadRefusal("unavailable");
			};
			check();
			if (!options.readStored || !uuid(reference.sessionId))
				throw new StoredHistoryReadRefusal("unavailable");
			const row = (await currentRows()).rows.find((item) => item.id === reference.sessionId);
			check();
			if (row?.status !== "ready") throw new StoredHistoryReadRefusal("unavailable");
			const result = await options.readStored(reference, query, check, signal);
			const after = (await currentRows()).rows.find((item) => item.id === reference.sessionId);
			check();
			if (JSON.stringify(after) !== JSON.stringify(row))
				throw new StoredHistoryReadRefusal("identity-mismatch");
			return result;
		},
		list: async (actor) => {
			const person = people.current(actor);
			const rows: ManagedSession[] = [];
			let showCwd = false;
			try {
				people.check(actor, "create");
				showCwd = true;
			} catch {
				people.current(actor);
			}
			const view = (row: ManagedSession): ManagedSession => {
				if (showCwd) return row;
				const { cwd: _cwd, ...visible } = row;
				return Object.freeze(visible);
			};
			const rootNavigation = await options.workspace.bind(actor).navigation();
			if (rootNavigation.length)
				rows.push(
					view(
						Object.freeze({
							id: rootId,
							name: "Workspace Session",
							...(showCwd
								? {
										cwd: (
											await runtime.configuration(
												runtime.view().conversations.find((ref) => ref.key === "root")!,
											)
										).cwd,
									}
								: {}),
							status: "ready",
						}),
					),
				);
			for (const row of (await currentRows()).rows) {
				if (
					person.resources === "*" ||
					entries
						.get(row.id)
						?.runtime.view()
						.conversations.some((ref) => person.resources.includes(people.resourceId(ref)))
				)
					rows.push(view(publicRow(row)));
			}
			people.current(actor);
			return Object.freeze(rows);
		},
		defaults: creationDefaults,
		directories: async (actor, input) => {
			const defaults = await creationDefaults(actor);
			const mode = people.mode();
			return listDirectories(
				mode.personal ? null : runtime.directorySelectionRoots(options.profiles),
				defaults.cwd,
				input,
				() => {
					checkCreate(actor);
					if (people.mode().generation !== mode.generation)
						throw new SessionCreationRefused("Directory scope changed");
				},
			);
		},
		createDirectory: async (actor, input) => {
			const saved = structuredClone(input);
			await creationDefaults(actor);
			const mode = people.mode();
			return createDirectory(
				mode.personal ? null : runtime.directorySelectionRoots(options.profiles),
				saved,
				() => {
					checkCreate(actor);
					if (people.mode().generation !== mode.generation)
						throw new SessionCreationRefused("Directory scope changed");
				},
			);
		},
		create: (actor, raw) => {
			const input = validInput(raw);
			return serial(async () => {
				checkCreate(actor);
				const actorId = people.current(actor).id;
				const saved = await currentRows();
				checkCreate(actor);
				const prior = findOriginal(saved.rows, actorId, input);
				if (prior) return publicRow(prior);
				if (saved.rows.length >= 31) throw new SessionCreationRefused("Managed Session capacity reached");
				const mode = people.mode();
				const roots = runtime.directorySelectionRoots(options.profiles);
				const cwd = await resolveDirectory(input.cwd, mode.personal ? null : roots);
				const admissionCheck = () => {
					checkCreate(actor);
					if (people.mode().generation !== mode.generation)
						throw new SessionCreationRefused("Directory scope changed");
				};
				admissionCheck();
				const row: Registration = {
					...input,
					bootstrap: { cwd, cwdRoots: directoryWithin(cwd, roots) ? [...roots] : [...roots, cwd] },
					id: randomUUID(),
					actorId,
					fingerprint: digest(input),
					status: "unknown",
				};
				const reserved = registryData([...saved.rows, row]);
				decodeSessionRegistrations(reserved, saved.version + 1); // Never persist a bootstrap the registry cannot reopen.
				await store.compareAndSet(saved.version, reserved, admissionCheck);
				const opened = await options.open({
					id: row.id,
					cwd: row.cwd,
					...row.bootstrap,
					reopen: false,
					check: () => checkCreate(actor),
				});
				try {
					remember(row, opened);
				} catch (error) {
					if (!(await closeUnpublished(row.id, opened))) throw Error("Managed Session cleanup unconfirmed");
					throw error;
				}
				checkCreate(actor);
				const ready = await currentRows();
				const confirmed = { ...row, status: "ready" as const };
				await store.compareAndSet(
					ready.version,
					registryData(ready.rows.map((value) => (value.id === row.id ? confirmed : value))),
					() => checkCreate(actor),
				);
				entries.get(row.id)!.published = true;
				checkCreate(actor);
				return publicRow(confirmed);
			});
		},
		lookup: async (actor, raw) => {
			const input = validInput(raw);
			checkCreate(actor);
			const actorId = people.current(actor).id;
			const saved = await currentRows();
			checkCreate(actor);
			const prior = findOriginal(saved.rows, actorId, input);
			return prior ? publicRow(prior) : null;
		},
		reopen: (actor, sessionId, signal) =>
			serial(async () => {
				const scope = people.lease(actor, "create", { ttlMs: 60000 });
				const active = signal ? AbortSignal.any([scope.signal, signal]) : scope.signal;
				const check = () => {
					active.throwIfAborted();
					scope.check();
				};
				try {
					check();
					if (!uuid(sessionId)) throw new SessionReopenRefused("Session reopening refused");
					const row = (await currentRows()).rows.find((item) => item.id === sessionId);
					check();
					if (!row || row.status !== "ready")
						throw new SessionReopenRefused("Unconfirmed Session reopening refused");
					const retained = entries.get(sessionId);
					if (
						quarantined.has(sessionId) ||
						(retained && (!retained.published || retained.runtime.view().phase !== "ready"))
					)
						throw new SessionReopenRefused("Retained Session requires explicit recovery; reopening refused");
					if (!retained) await openConfirmed(row, check);
					check();
					return publicRow(row);
				} finally {
					scope.close();
				}
			}),
		close: async () => {
			historyClosed = true;
			await tail;
			const owned = new Set(
				[...entries.values()].map((value) => value.runtime).concat([...quarantined.values()]),
			);
			owned.delete(runtime);
			const closed = await Promise.allSettled([...owned].map((value) => value.close()));
			if (quarantined.size) throw Error("Managed Session cleanup remains unconfirmed");
			const failure = closed.find((value) => value.status === "rejected");
			if (failure?.status === "rejected") throw failure.reason;
		},
	});
}
