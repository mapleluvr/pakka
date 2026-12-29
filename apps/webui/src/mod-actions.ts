import { randomUUID } from "node:crypto";
import { isRuntimeStoreConflict, type Runtime, type ConversationRef } from "@pakka/agent";
import type { PocketAuthority, PocketAuthorityLease, PocketPeople } from "@pakka/server/pocket";
import { frozen } from "@pakka/protocol/extensions";
import type {
	ExtensionAction,
	ExtensionCall,
	ExtensionJson,
	ExtensionOperation,
	ExtensionPermission,
	ModAdmission,
	ModOffer,
} from "@pakka/protocol/extensions";
import { decodeJson, decodeOffers } from "@pakka/protocol/extension-rpc";
import { type AcceptedFacet, facetKey, hash, providersCurrent, refuse } from "./extension-source.ts";
import type { ModState } from "./backend.ts";
import { compatibility, encodeLedger, MOD_STORE, modId, readLedger, type ModRow } from "./mod-state.ts";

type Entries = ReadonlyMap<string, AcceptedFacet>;
type Binding = { readonly proof?: string; readonly serverId: string; readonly channel?: string };
const scopeOf = (login: string, target: ConversationRef, serverId: string, channel?: string) =>
	JSON.stringify([login, keyOf(target), serverId, channel ?? null]);
type Action = ModAdmission["actions"][number];
const keyOf = (t: ConversationRef) =>
	JSON.stringify([t.sessionId, t.conversationId, t.profile, t.key, t.incarnation]);
function decision(
	entries: Entries,
	entry: AcceptedFacet,
	action: ExtensionAction,
	offers: readonly ModOffer[],
	row: ModRow | undefined,
): Action {
	const contract = entry.mod!,
		state = contract.state!;
	const mapping = contract.actions.find((a) => a.action === action.id)!;
	const requires = mapping.requires;
	const selected =
		requires?.versions.find((v) => offers.some((o) => o.key === requires.key && o.versions.includes(v))) ??
		null;
	const condition = row ? compatibility(row, contract) : undefined;
	const reason =
		entry.view.phase !== "ready" || !providersCurrent(entry, entries)
			? "unavailable"
			: condition && !condition.read
				? "read"
				: action.effect === "write" &&
					  !(condition
							? condition.write
							: state.write.includes(state.version) && state.read.includes(state.version))
					? "write"
					: action.effect === "write" && condition?.pending && !condition.resume
						? "pending"
						: requires && selected === null
							? "protocol"
							: "ready";
	return {
		extension: contract.id,
		action: action.id,
		version: action.version,
		generation: entry.view.generation,
		...(requires ? { requires } : {}),
		selected,
		reason,
		allowed: reason === "ready",
	};
}

// Cap proof watchers before they can occupy the shared People lease pool.
// Active invocations hold their own short-lived authority outside this cache.
const channelsPerTarget = 8,
	leasesPerLogin = 32,
	proofLeaseBudget = 256;
interface Agreement {
	readonly target: string;
	readonly token: string;
	readonly login: string;
	readonly serverId: string;
	readonly actions: readonly Action[];
	readonly leases: readonly PocketAuthorityLease[];
}
export function createModActions(options: {
	people: PocketPeople;
	entries: Entries;
	runtimeFor: (target: Pick<ConversationRef, "sessionId">) => Runtime;
	authorize: (actor: PocketAuthority, permission: ExtensionPermission, target: ConversationRef) => void;
	receipt: (actor: PocketAuthority, permission: ExtensionPermission, target: ConversationRef) => void;
}) {
	const { people, entries } = options;
	const agreements = new Map<string, Agreement>();
	const clear = (key: string) => {
		const previous = agreements.get(key);
		agreements.delete(key);
		previous?.leases.forEach((l) => l.close());
	};
	function reserve(owner: string, target: string, incoming: number) {
		// Map insertion order tracks negotiation and successful proof checks.
		// A login may retire its own least recent entries, never another login's.
		const retire: string[] = [];
		let onTarget = 1,
			owned = incoming,
			others = 0;
		for (const [key, prior] of [...agreements].reverse()) {
			const cost = prior.leases.length;
			if (prior.login !== owner) {
				others += cost;
				continue;
			}
			if (owned + cost > leasesPerLogin || (prior.target === target && onTarget >= channelsPerTarget)) {
				retire.push(key);
				continue;
			}
			owned += cost;
			if (prior.target === target) onTarget++;
		}
		if (owned > leasesPerLogin || others + owned > proofLeaseBudget) return refuse("CONFLICT");
		retire.forEach(clear);
	}
	const login = (actor: PocketAuthority, target: ConversationRef) => {
		try {
			const lease = people.lease(actor, "read", { resourceId: people.resourceId(target) });
			lease.close();
			return lease.id;
		} catch {
			return refuse();
		}
	};
	const ready = (id: string) => {
		const e = entries.get(facetKey(id, "backend"));
		return e?.view.phase === "ready" ? e.mod : undefined;
	};
	const store = (target: Pick<ConversationRef, "sessionId">) => {
		const owner = options.runtimeFor(target);
		if (owner.view().sessionId !== target.sessionId) return refuse();
		return owner.store(MOD_STORE);
	};
	const read = async (target: Pick<ConversationRef, "sessionId">) => {
		const saved = await store(target).snapshot();
		return readLedger(saved, target.sessionId);
	};
	async function admission(
		actor: PocketAuthority,
		target: ConversationRef,
		raw: readonly ModOffer[],
		serverId: string,
		channel?: string,
	) {
		options.authorize(actor, "read", target);
		const offers = decodeOffers(raw),
			owner = login(actor, target),
			key = scopeOf(owner, target, serverId, channel);
		clear(key);
		const ledger = await read(target);
		options.authorize(actor, "read", target);
		const rows = ledger.rows.filter((r) => r.conversationId === target.conversationId);
		const actions: Action[] = [],
			permissions = new Set<ExtensionPermission>();
		for (const entry of entries.values()) {
			if (!entry.mod || entry.view.facet !== "backend") continue;
			for (const action of entry.view.manifest.actions) {
				try {
					options.authorize(actor, action.permission, target);
				} catch {
					continue;
				}
				const row = decision(
					entries,
					entry,
					action,
					offers,
					rows.find((r) => r.extension === entry.mod!.id),
				);
				actions.push(row);
				if (row.requires && row.allowed) permissions.add(action.permission);
			}
		}
		const actorId = people.current(actor).id;
		const revision = hash(
			JSON.stringify(
				actions.map(({ extension, action, generation, version, requires }) => [
					extension,
					action,
					generation,
					version,
					requires,
				]),
			),
		);
		const report: ModAdmission = frozen({
			api: 1,
			actorId,
			target,
			serverId,
			actions,
			revision,
			session: {
				sessionId: target.sessionId,
				writer: "owned",
				requirements: rows.map((row) => compatibility(row, ready(row.extension))),
			},
		} as const);
		clear(key);
		if (!permissions.size) return { report };
		const subject = keyOf(target);
		reserve(owner, subject, permissions.size);
		const leases: PocketAuthorityLease[] = [];
		try {
			for (const permission of permissions)
				leases.push(people.lease(actor, permission, { resourceId: people.resourceId(target) }));
			const token = randomUUID();
			agreements.set(key, { token, login: owner, target: subject, serverId, actions, leases });
			for (const lease of leases)
				lease.signal.addEventListener(
					"abort",
					() => {
						if (agreements.get(key)?.token === token) clear(key);
					},
					{ once: true },
				);
			return { report, proof: token };
		} catch {
			leases.forEach((l) => l.close());
			return refuse();
		}
	}
	async function receipt(actor: PocketAuthority, id: string, target?: ConversationRef) {
		const match = /^mod-([0-9a-f-]{36})-[0-9a-f]{48}$/.exec(id);
		if (!match) return;
		const sessionId = match[1]!;
		if (target && target.sessionId !== sessionId) return refuse();
		if (target) options.receipt(actor, "read", target);
		const actorId = people.current(actor).id;
		const ledger = await read({ sessionId });
		const saved = ledger.receipts.find((r) => r.operation.id === id);
		if (!saved) return;
		if (saved.operation.actorId !== actorId || (target && keyOf(saved.target) !== keyOf(target)))
			return refuse();
		options.receipt(actor, saved.permission, saved.target);
		return frozen(saved.operation);
	}
	async function begin(
		actor: PocketAuthority,
		entry: AcceptedFacet,
		action: ExtensionAction,
		input: ExtensionCall,
		payload: ExtensionJson,
		check: () => void,
		binding?: Binding,
	) {
		const target = input.target!,
			extension = input.extension;
		const contract = entry.mod!,
			state = contract.state!;
		const actorId = people.current(actor).id;
		const id = modId(extension, actorId, target, input.requestId);
		const needs = contract.actions.find((a) => a.action === action.id)!.requires;
		const key =
			needs && binding ? scopeOf(login(actor, target), target, binding.serverId, binding.channel) : "";
		// A live call outlasts later polling. Its own permission watcher still ends on
		// revocation, even if the person regains that permission before publication.
		let active: PocketAuthorityLease | undefined;
		const guard = () => {
			check();
			if (!needs) return;
			if (active) {
				try {
					active.check();
					return;
				} catch {
					return refuse();
				}
			}
			const agreement = agreements.get(key);
			if (
				!agreement ||
				!binding ||
				!binding.proof ||
				agreement.token !== binding.proof ||
				agreement.serverId !== binding.serverId ||
				!agreement.actions.some(
					(a) =>
						a.allowed &&
						a.extension === extension &&
						a.generation === input.generation &&
						a.action === input.action &&
						a.version === action.version,
				)
			)
				return refuse();
			try {
				for (const lease of agreement.leases) lease.check();
				agreements.delete(key);
				agreements.set(key, agreement);
			} catch {
				return refuse();
			}
		};
		guard();
		const storage = store(target),
			before = await storage.snapshot();
		guard();
		const ledger = readLedger(before, target.sessionId);
		const offset = ledger.rows.findIndex(
			(row) => row.conversationId === target.conversationId && row.extension === extension,
		);
		const row = ledger.rows[offset];
		if (!decision(entries, entry, action, needs ? [needs] : [], row).allowed) return refuse();
		const fingerprint = hash(JSON.stringify([action.id, action.version, payload, keyOf(target)]));
		const prior = ledger.receipts.find((r) => r.operation.id === id);
		if (prior && (prior.fingerprint !== fingerprint || prior.permission !== action.permission))
			return refuse("CONFLICT");
		const format = { key: state.key, version: row?.version ?? state.version };
		const current = frozen({
			version: row?.revision ?? 0,
			value: row?.value ?? null,
			format,
			pending: row?.pending ?? false,
		});
		let staged: ModRow | undefined,
			finished = false;
		const open = () => {
			guard();
			if (finished) return refuse();
		};
		const port: ModState = Object.freeze({
			get: async () => {
				open();
				return current;
			},
			compareAndSet: async (version: number, raw: ExtensionJson, options?: { readonly pending: boolean }) => {
				open();
				if (
					action.effect !== "write" ||
					staged ||
					version !== current.version ||
					(options !== undefined && typeof options.pending !== "boolean")
				)
					return refuse("CONFLICT");
				const value = decodeJson(raw);
				if (Buffer.byteLength(JSON.stringify(value)) > 32768) return refuse("INVALID_REQUEST");
				staged = {
					extension,
					conversationId: target.conversationId,
					key: state.key,
					version: row?.version ?? state.version,
					revision: version + 1,
					value,
					pending: options?.pending ?? false,
				};
				return frozen({ version: version + 1, value, format, pending: staged.pending });
			},
		});
		let conflict = false;
		return {
			id,
			port,
			guard,
			get conflict() {
				return conflict;
			},
			pin() {
				if (!needs) return;
				guard();
				try {
					active = people.lease(actor, action.permission, { resourceId: people.resourceId(target) });
				} catch {
					return refuse();
				}
			},
			release() {
				active?.close();
			},
			prior: prior ? frozen(prior.operation) : undefined,
			finish: async (value: ExtensionJson, live: () => void): Promise<ExtensionOperation> => {
				open();
				finished = true;
				const operation = frozen({
					id,
					actorId,
					requestId: input.requestId,
					action: action.id,
					extension,
					state: "done" as const,
					value,
				});
				if (action.effect === "read") return operation;
				if (!staged) return refuse("CONFLICT");
				if (offset === -1) ledger.rows.push(staged);
				else ledger.rows[offset] = staged;
				ledger.receipts.push({ target, operation, fingerprint, permission: action.permission });
				const data = encodeLedger(ledger);
				if (Buffer.byteLength(JSON.stringify(data)) > MOD_STORE.maxBytes) return refuse("CONFLICT");
				try {
					await storage.compareAndSet(before.version, data, () => {
						guard();
						live();
					});
				} catch (error) {
					if (isRuntimeStoreConflict(error)) {
						// The version check preceded the write. A concurrent duplicate may have
						// won under this same operation id: return only the exact original.
						const current = await read(target);
						live();
						const winner = current.receipts.find((r) => r.operation.id === id);
						if (winner) {
							if (
								winner.fingerprint === fingerprint &&
								winner.permission === action.permission &&
								keyOf(winner.target) === keyOf(target)
							)
								return frozen(winner.operation);
						} else conflict = true;
					}
					throw error;
				}
				live();
				return operation;
			},
		};
	}
	return {
		admission,
		begin,
		receipt,
		close: () => {
			for (const key of agreements.keys()) clear(key);
		},
	};
}
