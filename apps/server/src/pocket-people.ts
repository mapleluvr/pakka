import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { ConversationRef, JsonObject, Runtime, StorageMaintenance } from "@pakka/agent";
import {
	decodePeopleChange,
	decodePeopleReceipt,
	peopleIntent,
	type PeopleAction,
	type PeopleChange,
	type PeopleReceipt,
	type PeopleSettings,
} from "@pakka/protocol/webui";

export class PocketPeopleChangeRefused extends Error {
	readonly code: "FORBIDDEN" | "CONFLICT";
	constructor(code: "FORBIDDEN" | "CONFLICT") {
		super(`WebUI people change ${code === "CONFLICT" ? "conflict" : "denied"}`);
		this.name = "PocketPeopleChangeRefused";
		this.code = code;
	}
}

export type PocketRole = "viewer" | "sender" | "driver" | "admin";
export type PocketPermission =
	| "read"
	| "send"
	| "steer"
	| "manage"
	| "create"
	| "invite"
	| "extensions.install";
export type PocketResources = "*" | readonly string[];
export interface PocketPerson {
	readonly id: string;
	readonly name: string;
	readonly role: PocketRole;
	readonly resources: PocketResources;
	readonly active: boolean;
}
export interface PocketAuthority {
	readonly person: PocketPerson;
	check(permission: PocketPermission, conversationId?: string): void;
	verifyCsrf(token: string): void;
}
export interface PocketSession {
	readonly person: PocketPerson;
	readonly token: string;
	readonly csrf: string;
	readonly expiresAt: number;
}
export interface PocketInvite {
	readonly id: string;
	readonly role: PocketRole;
	readonly resources: PocketResources;
	readonly expiresAt: number;
	readonly status: "pending" | "redeemed" | "revoked";
}
export interface PocketInviteInput {
	readonly requestId: string;
	readonly personId?: string;
	readonly role: PocketRole;
	readonly resources: PocketResources;
	readonly ttlMs: number;
}
export interface PocketAuthorityLease {
	/** Identity of the existing browser login, not a new credential or permission. */
	readonly id: string;
	readonly signal: AbortSignal;
	check(): void;
	close(): void;
}
export interface PocketPeople {
	/** Cancellation only, scoped to one live reader. Each disclosure still requires a read check. */
	watchRead(actor: PocketAuthority, resourceId: string, lifetime: AbortSignal): AbortSignal;
	/** A bounded, actively revocable scope for native asynchronous operations. */
	lease(
		actor: PocketAuthority,
		permission: PocketPermission,
		options?: { resourceId?: string; ttlMs?: number },
	): PocketAuthorityLease;
	/** Local trusted bootstrap only; never an unauthenticated network route. */
	initializeOwner(name: string): Promise<PocketSession>;
	authenticate(token: string): Promise<PocketAuthority>;
	/** Identity-bound synchronous checks for trusted services at publication/commit time. */
	current(actor: PocketAuthority): PocketPerson;
	/** Existing login identity for transient read continuations. Neither a token nor a resource grant. */
	loginId(actor: PocketAuthority): string;
	/** Existing Conversation grant identity; child Sessions cannot alias a bare native ID. */
	resourceId(ref: Pick<ConversationRef, "sessionId" | "conversationId">): string;
	check(actor: PocketAuthority, permission: PocketPermission, resourceId?: string): void;
	/** Read grant only. The caller must verify a known source and persisted identity; this grants no execution binding. */
	checkReadGrant(actor: PocketAuthority, ref: Pick<ConversationRef, "sessionId" | "conversationId">): void;
	/** Trusted service recheck of a persisted originating person. This issues no browser session/capability. */
	authorizePerson(id: string, permission: PocketPermission, resourceId?: string): PocketPerson;
	invite(
		actor: PocketAuthority,
		input: PocketInviteInput,
	): Promise<{ readonly invite: PocketInvite; readonly token: string | null }>;
	/** Observe an original invitation without creating it or returning its one-time secret. */
	lookupInvite(actor: PocketAuthority, original: PocketInviteInput): Promise<PocketInvite | null>;
	/** Commit authority and its original-request receipt in the same existing People CAS. */
	change(actor: PocketAuthority, change: PeopleChange, check?: () => void): Promise<PeopleReceipt>;
	lookupChange(actor: PocketAuthority, original: PeopleChange): Promise<PeopleReceipt | null>;
	setPerson(
		actor: PocketAuthority,
		id: string,
		input: { readonly role: PocketRole; readonly resources: PocketResources },
	): Promise<void>;
	settings(actor: PocketAuthority): Promise<PeopleSettings>;
	/** Current human mode and transition generation for collaboration leases. */
	mode(): { readonly personal: boolean; readonly generation: number };
	redeem(token: string, name?: string): Promise<PocketSession>;
	list(
		actor: PocketAuthority,
	): Promise<{ readonly people: readonly PocketPerson[]; readonly invites: readonly PocketInvite[] }>;
	revokeInvite(actor: PocketAuthority, id: string): Promise<void>;
	revokePerson(actor: PocketAuthority, id: string): Promise<void>;
	logout(actor: PocketAuthority): Promise<void>;
	rotate(actor: PocketAuthority): Promise<PocketSession>;
}
export interface PocketLoginSnapshot {
	readonly sessionId: string;
	readonly people: readonly { readonly id: string; readonly active: boolean; readonly canManage: boolean }[];
	readonly logins: readonly {
		readonly id: string;
		readonly personId: string;
		readonly expiresAt: number;
		readonly active: boolean;
	}[];
}
/** Trusted host-owned authority. Never receives browser secrets or business Session storage.
 * All calls are synchronous: authority failure refuses publication. Retirements are monotonic,
 * including when the subsequent People CAS fails. initialize must never resurrect known identities.
 */
export interface PocketLoginAuthority {
	initialize(snapshot: PocketLoginSnapshot): void;
	check(id: string, personId: string): void;
	prepare(
		before: PocketLoginSnapshot,
		after: PocketLoginSnapshot,
	): {
		/** Permit only retirements owned by this change during its synchronous CAS authorization. */
		checkRetired(id: string, personId: string): void;
		/** Publish newly issued identities only after the People CAS committed. */
		commit(): void;
	};
}
export interface PocketPeopleOptions {
	readonly loginAuthority?: PocketLoginAuthority;
	readonly runtime: Runtime;
	readonly namespace: string;
	readonly sessionTtlMs?: number;
	/** Trusted directory of registered native Sessions; no grants are implied by registration. */
	readonly resources?: () => readonly ConversationRef[];
	/** Trusted bootstrap receives the issuer separately from the ordinary People service. */
	readonly bindLocalDeviceIssuer?: (issue: (ownerId: string) => Promise<PocketSession>) => void;
	/** Trusted clock, primarily for deterministic issuer-expiry tests. */
	readonly now?: () => number;
}

type Person = { id: string; name: string; role: PocketRole; resources: "*" | string[]; active: boolean };
type Session = {
	id: string;
	personId: string;
	tokenHash: string;
	csrfHash: string;
	expiresAt: number;
	active: boolean;
};
type Invite = {
	id: string;
	issuerId: string;
	requestId: string;
	fingerprint: string;
	tokenHash: string;
	role: PocketRole;
	resources: "*" | string[];
	expiresAt: number;
	status: PocketInvite["status"];
	redeemedTo: string | null;
	targetPersonId: string | null;
};
type SavedPeopleReceipt = { [K in keyof PeopleReceipt]: PeopleReceipt[K] };
type State = {
	schema: 3;
	personalOwnerId: string | null;
	modeGeneration: number;
	sessionId: string;
	people: Person[];
	sessions: Session[];
	invites: Invite[];
	changes: SavedPeopleReceipt[];
};
const MAX_CHANGES = 512;
const MAX_PEOPLE = 128,
	MAX_SESSIONS = 512,
	MAX_INVITES = 512,
	MAX_BYTES = 262144;
const roles: readonly PocketRole[] = ["viewer", "sender", "driver", "admin"];
const permissions: Readonly<Record<PocketRole, readonly PocketPermission[]>> = {
	viewer: ["read"],
	sender: ["read", "send"],
	driver: ["read", "send", "steer"],
	admin: ["read", "send", "steer", "manage", "create", "invite", "extensions.install"],
};
const opened = new WeakMap<
	Runtime,
	Map<
		string,
		{
			ttl: number;
			now: () => number;
			resources: PocketPeopleOptions["resources"];
			issuer: PocketPeopleOptions["bindLocalDeviceIssuer"];
			value: Promise<PocketPeople>;
		}
	>
>();
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const isId = (v: unknown): v is string => typeof v === "string" && /^[-a-zA-Z0-9._:]{1,160}$/.test(v);
const isHash = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const isName = (v: unknown): v is string =>
	typeof v === "string" && v.trim().length > 0 && v.length <= 80 && !/[\x00-\x1f\x7f]/.test(v);
const isRole = (v: unknown): v is PocketRole => roles.includes(v as PocketRole);
const isTime = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isScope = (v: unknown): v is "*" | string[] =>
	v === "*" ||
	(Array.isArray(v) && v.length > 0 && v.length <= 128 && v.every(isId) && new Set(v).size === v.length);
function record(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === "object" && !Array.isArray(v);
}
function keys(v: Record<string, unknown>, allowed: string[]) {
	return Object.keys(v).length === allowed.length && Object.keys(v).every((k) => allowed.includes(k));
}
function freeze<T>(value: T): T {
	if (value && typeof value === "object") {
		for (const child of Object.values(value)) freeze(child);
		Object.freeze(value);
	}
	return value;
}
function deny(): never {
	throw new Error("WebUI authority denied");
}
function invitationIntent(input: PocketInviteInput) {
	if (
		!record(input) ||
		Object.keys(input).some(
			(key) => !["requestId", "personId", "role", "resources", "ttlMs"].includes(key),
		) ||
		!isId(input.requestId) ||
		!isRole(input.role) ||
		!isScope(input.resources) ||
		(input.personId !== undefined && !isId(input.personId)) ||
		!Number.isSafeInteger(input.ttlMs) ||
		input.ttlMs < 1 ||
		input.ttlMs > 7 * 24 * 60 * 60 * 1000
	)
		throw new Error("Invalid finite WebUI invitation");
	const { requestId, role, ttlMs } = input,
		targetPersonId = input.personId ?? null;
	const resources: "*" | string[] = input.resources === "*" ? "*" : [...input.resources].sort();
	return {
		requestId,
		role,
		ttlMs,
		targetPersonId,
		resources,
		fingerprint: digest(JSON.stringify({ role, resources, ttlMs, targetPersonId })),
	};
}
function personView(p: Person): PocketPerson {
	return freeze({ ...p, resources: p.resources === "*" ? "*" : [...p.resources] });
}
function inviteView(i: Invite): PocketInvite {
	return freeze({
		id: i.id,
		role: i.role,
		resources: i.resources === "*" ? "*" : [...i.resources],
		expiresAt: i.expiresAt,
		status: i.status,
	});
}
function decode(data: JsonObject, version: number, sessionId: string): State {
	if (version === 0 && Object.keys(data).length === 0)
		return {
			schema: 3,
			personalOwnerId: null,
			modeGeneration: 0,
			sessionId,
			people: [],
			sessions: [],
			invites: [],
			changes: [],
		};
	const bad = () => {
		throw new Error("Invalid persisted WebUI people state");
	};
	if (
		!record(data) ||
		!keys(
			data,
			data.schema === 1
				? ["schema", "sessionId", "people", "sessions", "invites"]
				: data.schema === 2
					? ["schema", "sessionId", "people", "sessions", "invites", "changes"]
					: [
							"schema",
							"sessionId",
							"people",
							"sessions",
							"invites",
							"changes",
							"personalOwnerId",
							"modeGeneration",
						],
		) ||
		(data.schema !== 1 && data.schema !== 2 && data.schema !== 3) ||
		data.sessionId !== sessionId ||
		!Array.isArray(data.people) ||
		!Array.isArray(data.sessions) ||
		!Array.isArray(data.invites) ||
		data.people.length < 1 ||
		data.people.length > MAX_PEOPLE ||
		data.sessions.length > MAX_SESSIONS ||
		data.invites.length > MAX_INVITES
	)
		return bad();
	const people: Person[] = [],
		sessions: Session[] = [],
		invites: Invite[] = [];
	for (const p of data.people) {
		if (
			!record(p) ||
			!keys(p, ["id", "name", "role", "resources", "active"]) ||
			!isId(p.id) ||
			!isName(p.name) ||
			!isRole(p.role) ||
			!isScope(p.resources) ||
			typeof p.active !== "boolean"
		)
			return bad();
		people.push({
			id: p.id,
			name: p.name,
			role: p.role,
			resources: p.resources === "*" ? "*" : [...p.resources],
			active: p.active,
		});
	}
	for (const s of data.sessions) {
		if (
			!record(s) ||
			!keys(s, ["id", "personId", "tokenHash", "csrfHash", "expiresAt", "active"]) ||
			!isId(s.id) ||
			!isId(s.personId) ||
			!isHash(s.tokenHash) ||
			!isHash(s.csrfHash) ||
			!isTime(s.expiresAt) ||
			typeof s.active !== "boolean" ||
			!people.some((p) => p.id === s.personId)
		)
			return bad();
		sessions.push({
			id: s.id,
			personId: s.personId,
			tokenHash: s.tokenHash,
			csrfHash: s.csrfHash,
			expiresAt: s.expiresAt,
			active: s.active,
		});
	}
	for (const i of data.invites) {
		if (
			!record(i) ||
			!keys(i, [
				"id",
				"issuerId",
				"requestId",
				"fingerprint",
				"tokenHash",
				"role",
				"resources",
				"expiresAt",
				"status",
				"redeemedTo",
				"targetPersonId",
			]) ||
			!isId(i.id) ||
			!isId(i.issuerId) ||
			!isId(i.requestId) ||
			!isHash(i.fingerprint) ||
			!isHash(i.tokenHash) ||
			!isRole(i.role) ||
			!isScope(i.resources) ||
			!isTime(i.expiresAt) ||
			!["pending", "redeemed", "revoked"].includes(i.status as string) ||
			!people.some((p) => p.id === i.issuerId) ||
			!(i.redeemedTo === null || (isId(i.redeemedTo) && people.some((p) => p.id === i.redeemedTo))) ||
			!(
				i.targetPersonId === null ||
				(isId(i.targetPersonId) && people.some((p) => p.id === i.targetPersonId))
			) ||
			(i.status === "redeemed") !== (i.redeemedTo !== null)
		)
			return bad();
		invites.push({
			id: i.id,
			issuerId: i.issuerId,
			requestId: i.requestId,
			fingerprint: i.fingerprint,
			tokenHash: i.tokenHash,
			role: i.role,
			resources: i.resources === "*" ? "*" : [...i.resources],
			expiresAt: i.expiresAt,
			status: i.status as Invite["status"],
			redeemedTo: i.redeemedTo,
			targetPersonId: i.targetPersonId as string | null,
		});
	}
	if (
		new Set(people.map((p) => p.id)).size !== people.length ||
		new Set(sessions.map((s) => s.id)).size !== sessions.length ||
		new Set(sessions.map((s) => s.tokenHash)).size !== sessions.length ||
		new Set(invites.map((i) => i.id)).size !== invites.length ||
		new Set(invites.map((i) => i.tokenHash)).size !== invites.length ||
		new Set(invites.map((i) => i.issuerId + ":" + i.requestId)).size !== invites.length ||
		!people.some((p) => p.active && p.role === "admin" && p.resources === "*")
	)
		return bad();
	const changes: SavedPeopleReceipt[] = [];
	if (data.schema !== 1) {
		if (!Array.isArray(data.changes) || data.changes.length > MAX_CHANGES) return bad();
		let previous = 0;
		for (const value of data.changes) {
			const receipt = decodePeopleReceipt(value);
			if (
				receipt.sessionId !== sessionId ||
				receipt.version <= previous ||
				receipt.version > version ||
				!people.some((person) => person.id === receipt.actorId)
			)
				return bad();
			changes.push(receipt);
			previous = receipt.version;
		}
		if (new Set(changes.map((row) => row.actorId + ":" + row.requestId)).size !== changes.length)
			return bad();
	}
	const personalOwnerId = data.schema === 3 ? data.personalOwnerId : null;
	const modeGeneration = data.schema === 3 ? data.modeGeneration : 0;
	if (
		(personalOwnerId !== null &&
			(!isId(personalOwnerId) ||
				people.filter((p) => p.active).length !== 1 ||
				!people.some(
					(p) => p.id === personalOwnerId && p.active && p.role === "admin" && p.resources === "*",
				))) ||
		typeof modeGeneration !== "number" ||
		!Number.isSafeInteger(modeGeneration) ||
		modeGeneration < 0
	)
		return bad();
	return { schema: 3, personalOwnerId, modeGeneration, sessionId, people, sessions, invites, changes };
}

function loginSnapshot(data: State): PocketLoginSnapshot {
	return freeze({
		sessionId: data.sessionId,
		people: data.people.map(({ id, active, role, resources }) => ({
			id,
			active,
			canManage: role === "admin" && resources === "*",
		})),
		logins: data.sessions.map(({ id, personId, expiresAt, active }) => ({
			id,
			personId,
			expiresAt,
			active,
		})),
	});
}

/** Trusted local maintenance; never exposed through an unauthenticated HTTP route. */
export interface PocketOwnerRecovery {
	readonly schema: 1;
	readonly sessionId: string;
	readonly ownerId: string;
	readonly recoveryId: string;
	readonly tokenHash: string;
	readonly issuedAt: number;
	readonly expiresAt: number;
}
export async function inspectPocketOwner(maintenance: StorageMaintenance) {
	const bootstrap = await maintenance.snapshot("pocket.bootstrap");
	if (
		bootstrap.version === 0 ||
		bootstrap.data.schema !== 2 ||
		bootstrap.data.phase !== "ready" ||
		!isId(bootstrap.data.ownerId)
	)
		throw new Error("Original product owner identity unavailable");
	const snapshot = await maintenance.snapshot("pocket.people");
	const state = decode(snapshot.data, snapshot.version, maintenance.identity.sessionId);
	const owner = state.people.find((person) => person.id === bootstrap.data.ownerId);
	if (!owner?.active || owner.role !== "admin" || owner.resources !== "*")
		throw new Error("Original owner is not an active global admin");
	return freeze({
		sessionId: state.sessionId,
		ownerId: owner.id,
		name: owner.name,
		activeLogins: state.sessions.filter((session) => session.personId === owner.id && session.active).length,
	});
}
export async function recoverPocketOwner(
	maintenance: StorageMaintenance,
	input: {
		readonly recoveryId: string;
		readonly token: string;
		readonly now?: number;
		readonly loginAuthority?: PocketLoginAuthority;
	},
): Promise<PocketOwnerRecovery> {
	const now = input.now ?? Date.now();
	if (!/^[0-9a-f-]{36}$/.test(input.recoveryId) || !/^[A-Za-z0-9_-]{43}$/.test(input.token) || !isTime(now))
		throw new Error("Invalid owner recovery identity");
	const owner = await inspectPocketOwner(maintenance);
	const namespace = "pocket.recovery." + input.recoveryId;
	const previous = await maintenance.snapshot(namespace);
	if (previous.version) {
		const receipt = previous.data;
		if (
			receipt.schema !== 1 ||
			receipt.sessionId !== owner.sessionId ||
			receipt.ownerId !== owner.ownerId ||
			receipt.recoveryId !== input.recoveryId ||
			receipt.tokenHash !== digest(input.token) ||
			!isTime(receipt.issuedAt) ||
			!isTime(receipt.expiresAt) ||
			receipt.expiresAt - receipt.issuedAt !== 600000
		)
			throw new Error("Owner recovery receipt conflict");
		return freeze({
			schema: 1,
			sessionId: owner.sessionId,
			ownerId: owner.ownerId,
			recoveryId: input.recoveryId,
			tokenHash: digest(input.token),
			issuedAt: receipt.issuedAt,
			expiresAt: receipt.expiresAt,
		});
	}
	const snapshot = await maintenance.snapshot("pocket.people");
	const state = decode(snapshot.data, snapshot.version, owner.sessionId);
	const before = loginSnapshot(state);
	for (const session of state.sessions) if (session.personId === owner.ownerId) session.active = false;
	// Removed inactive credentials remain denied; execution receipts are in independent stores.
	if (state.sessions.length >= MAX_SESSIONS)
		state.sessions = state.sessions.filter((session) => session.personId !== owner.ownerId);
	if (state.sessions.length >= MAX_SESSIONS) throw new Error("Active identity capacity exceeded");
	const receipt: PocketOwnerRecovery = {
		schema: 1,
		sessionId: owner.sessionId,
		ownerId: owner.ownerId,
		recoveryId: input.recoveryId,
		tokenHash: digest(input.token),
		issuedAt: now,
		expiresAt: now + 600000,
	};
	state.sessions.push({
		id: "recovery." + input.recoveryId,
		personId: owner.ownerId,
		tokenHash: receipt.tokenHash,
		csrfHash: digest(secret()),
		expiresAt: receipt.expiresAt,
		active: true,
	});
	decode(state, snapshot.version + 1, owner.sessionId);
	input.loginAuthority?.initialize(before);
	const change = input.loginAuthority?.prepare(before, loginSnapshot(state));
	await maintenance.commit([
		{ namespace: "pocket.people", expectedVersion: snapshot.version, data: state },
		{ namespace, expectedVersion: 0, data: { ...receipt } },
	]);
	change?.commit();
	return freeze(receipt);
}
/** Trusted restore invalidates browser logins and outstanding invitations, preserving people and grants. */
export async function revokeRestoredPocketAccess(maintenance: StorageMaintenance): Promise<void> {
	await inspectPocketOwner(maintenance);
	const snapshot = await maintenance.snapshot("pocket.people");
	const state = decode(snapshot.data, snapshot.version, maintenance.identity.sessionId);
	for (const session of state.sessions) session.active = false;
	for (const invite of state.invites) if (invite.status === "pending") invite.status = "revoked";
	await maintenance.commit([{ namespace: "pocket.people", expectedVersion: snapshot.version, data: state }]);
}

/** One owner per Runtime/namespace. Persistence stays behind the controlled Durable CAS port. */
export function createPocketPeople(options: PocketPeopleOptions): Promise<PocketPeople> {
	const ttl = options.sessionTtlMs ?? 7 * 24 * 60 * 60 * 1000,
		now = options.now ?? Date.now;
	if (!Number.isSafeInteger(ttl) || ttl < 1000 || ttl > 30 * 24 * 60 * 60 * 1000)
		throw new Error("Invalid finite WebUI session lifetime");
	let map = opened.get(options.runtime);
	if (!map) {
		map = new Map();
		opened.set(options.runtime, map);
	}
	const prior = map.get(options.namespace);
	if (prior) {
		if (
			prior.ttl !== ttl ||
			prior.now !== now ||
			prior.resources !== options.resources ||
			prior.issuer !== options.bindLocalDeviceIssuer
		)
			throw new Error("WebUI people owner options conflict");
		return prior.value;
	}
	const value = openPeople(options, ttl, now);
	map.set(options.namespace, {
		ttl,
		now,
		resources: options.resources,
		issuer: options.bindLocalDeviceIssuer,
		value,
	});
	return value;
}
async function openPeople(
	options: PocketPeopleOptions,
	ttl: number,
	now: () => number,
): Promise<PocketPeople> {
	const runtime = options.runtime,
		store = runtime.store({ namespace: options.namespace, maxBytes: MAX_BYTES }),
		sessionId = runtime.view().sessionId;
	let state!: State;
	let version = -1,
		available = true,
		tail: Promise<unknown> = Promise.resolve();
	const availableResources = () => options.resources?.() ?? runtime.view().conversations;
	const resourceId = (ref: Pick<ConversationRef, "sessionId" | "conversationId">) => {
		if (!isId(ref.sessionId) || !isId(ref.conversationId)) return deny();
		return ref.sessionId === sessionId
			? ref.conversationId
			: "resource-" + digest(JSON.stringify([ref.sessionId, ref.conversationId]));
	};
	const bindings = new WeakMap<PocketAuthority, string>(),
		blockedPeople = new Set<string>(),
		blockedSessions = new Set<string>(),
		blockedInvites = new Set<string>();
	const authorityWatchers = new Set<() => void>();
	let committingAuthority: ReturnType<PocketLoginAuthority["prepare"]> | undefined;
	function notifyAuthority() {
		for (const recheck of [...authorityWatchers]) recheck();
	}
	function ready() {
		if (!available || runtime.view().phase !== "ready") deny();
	}
	function time() {
		const value = now();
		if (!isTime(value)) throw new Error("Invalid WebUI issuer clock");
		return value;
	}
	async function refresh() {
		ready();
		try {
			const snapshot = await store.snapshot();
			const next = decode(snapshot.data, snapshot.version, sessionId);
			ready();
			if (snapshot.version >= version) {
				state = next;
				version = snapshot.version;
				notifyAuthority();
			}
		} catch (error) {
			available = false;
			notifyAuthority();
			throw error;
		}
	}
	function sessionFor(id: string) {
		ready();
		const s = state.sessions.find((row) => row.id === id),
			p = s && state.people.find((row) => row.id === s.personId);
		if (
			!s?.active ||
			!p?.active ||
			s.expiresAt <= time() ||
			blockedPeople.has(p.id) ||
			blockedSessions.has(s.id)
		)
			return deny();
		if (committingAuthority) committingAuthority.checkRetired(s.id, p.id);
		else options.loginAuthority?.check(s.id, p.id);
		return { s, p };
	}
	function personGranted(p: Person, permission: PocketPermission, resource?: string) {
		if (!p.active || blockedPeople.has(p.id) || !permissions[p.role].includes(permission)) return deny();
		if (["read", "send", "steer", "manage"].includes(permission)) {
			if (!resource || (p.resources !== "*" && !p.resources.includes(resource))) return deny();
		} else if (p.resources !== "*") return deny();
	}
	function personAllowed(p: Person, permission: PocketPermission, resource?: string) {
		personGranted(p, permission, resource);
		if (
			["read", "send", "steer", "manage"].includes(permission) &&
			!availableResources().some((ref) => resourceId(ref) === resource)
		)
			return deny();
	}
	function bound(actor: PocketAuthority, permission: PocketPermission, resource?: string) {
		const id = bindings.get(actor);
		if (!id) return deny();
		const { s, p } = sessionFor(id);
		personAllowed(p, permission, resource);
		return { s, p };
	}
	function makeSession(person: Person): { saved: Session; issued: PocketSession } {
		const token = secret(),
			csrf = secret(),
			expiresAt = time() + ttl;
		return {
			saved: {
				id: randomUUID(),
				personId: person.id,
				tokenHash: digest(token),
				csrfHash: digest(csrf),
				expiresAt,
				active: true,
			},
			issued: freeze({ person: personView(person), token, csrf, expiresAt }),
		};
	}
	function scope(resources: PocketResources): "*" | string[] {
		if (!isScope(resources)) throw new Error("Invalid WebUI resource scope");
		const approved = new Set(availableResources().map(resourceId));
		if (resources !== "*" && resources.some((id) => !approved.has(id))) return deny();
		return resources === "*" ? "*" : [...resources].sort();
	}
	function redeemable(data: State, hash: string): Invite {
		const invite = data.invites.find((row) => row.tokenHash === hash);
		if (
			!invite ||
			invite.status !== "pending" ||
			blockedInvites.has(invite.id) ||
			invite.expiresAt <= time() ||
			!data.people.some(
				(p) => p.id === invite.issuerId && p.active && p.role === "admin" && p.resources === "*",
			) ||
			blockedPeople.has(invite.issuerId)
		)
			return deny();
		if (
			invite.targetPersonId !== null &&
			!data.people.some(
				(p) =>
					p.id === invite.targetPersonId &&
					p.active &&
					!blockedPeople.has(p.id) &&
					p.role === invite.role &&
					JSON.stringify(p.resources) === JSON.stringify(invite.resources),
			)
		)
			return deny();
		return invite;
	}
	function mutate<T>(effect: (draft: State) => T, check: () => void): Promise<T> {
		const operation = tail.then(async () => {
			await refresh();
			check();
			const draft = structuredClone(state),
				before = JSON.stringify(state),
				result = effect(draft);
			if (
				draft.people.length > MAX_PEOPLE ||
				draft.sessions.length > MAX_SESSIONS ||
				draft.invites.length > MAX_INVITES
			)
				throw new Error("WebUI identity capacity exceeded");
			if (JSON.stringify(draft) !== before) {
				decode(draft, version + 1, sessionId);
				try {
					const change = options.loginAuthority?.prepare(loginSnapshot(state), loginSnapshot(draft));
					const next = await store.compareAndSet(version, draft, () => {
						// This override exists only on the synchronous commit-check stack, never across await.
						committingAuthority = change;
						try {
							check();
						} finally {
							committingAuthority = undefined;
						}
					});
					committingAuthority = change;
					try {
						check();
						change?.commit();
					} finally {
						committingAuthority = undefined;
					}
					state = decode(next.data, next.version, sessionId);
					version = next.version;
					notifyAuthority();
				} catch (error) {
					if (runtime.view().phase !== "ready") available = false;
					notifyAuthority();
					throw error;
				}
			}
			return result;
		});
		tail = operation.then(
			() => {},
			() => {},
		);
		return operation;
	}
	function applyAuthority(data: State, actor: PocketAuthority, action: PeopleAction, block: boolean) {
		const issuer = bound(actor, "invite");
		const refused = () => {
			throw new PocketPeopleChangeRefused("FORBIDDEN");
		};
		if (action.op === "mode.set") {
			if (action.expectedVersion !== version) throw new PocketPeopleChangeRefused("CONFLICT");
			if (action.mode === "personal" && data.people.some((p) => p.active && p.id !== issuer.p.id))
				throw new PocketPeopleChangeRefused("CONFLICT");
			data.personalOwnerId = action.mode === "personal" ? issuer.p.id : null;
			data.modeGeneration++;
			if (data.personalOwnerId) {
				for (const invite of data.invites) {
					if (invite.status === "pending" && invite.targetPersonId !== data.personalOwnerId) {
						invite.status = "revoked";
						if (block) blockedInvites.add(invite.id);
					}
				}
			}
			return;
		}
		if (action.op === "device.revoke") {
			const device = data.sessions.find((row) => row.id === action.id && row.personId === issuer.p.id);
			if (!device || device.id === issuer.s.id) return refused();
			device.active = false;
			if (block) {
				blockedSessions.add(device.id);
				notifyAuthority();
			}
			return;
		}
		if (data.personalOwnerId && action.op === "person.set") return refused();
		if (action.op === "invite.revoke") {
			const invite = data.invites.find((row) => row.id === action.id);
			if (!invite) return refused();
			if (block) blockedInvites.add(invite.id);
			if (invite.status === "pending") invite.status = "revoked";
			return;
		}
		const id = action.op === "person.set" ? action.personId : action.id;
		const target = data.people.find((person) => person.id === id);
		if (!target || issuer.p.id === id) return refused();
		if (action.op === "person.set") {
			if (!target.active) return refused();
			let resources: "*" | string[];
			try {
				resources = scope(action.resources);
			} catch {
				return refused();
			}
			target.role = action.role;
			target.resources = resources;
			if (block)
				for (const session of data.sessions) if (session.personId === id) blockedSessions.add(session.id);
			for (const invite of data.invites)
				if ((invite.issuerId === id || invite.targetPersonId === id) && invite.status === "pending")
					invite.status = "revoked";
		} else {
			if (
				target.active &&
				target.role === "admin" &&
				target.resources === "*" &&
				data.people.filter((person) => person.active && person.role === "admin" && person.resources === "*")
					.length < 2
			)
				return refused();
			target.active = false;
			if (block) blockedPeople.add(id);
			for (const invite of data.invites)
				if (invite.issuerId === id && invite.status === "pending") invite.status = "revoked";
		}
		for (const session of data.sessions) if (session.personId === id) session.active = false;
		if (block) notifyAuthority();
	}
	function previousChange(data: State, actorId: string, original: PeopleChange) {
		const prior = data.changes.find((row) => row.actorId === actorId && row.requestId === original.requestId);
		if (prior && peopleIntent(prior.action) !== peopleIntent(original.action))
			throw new PocketPeopleChangeRefused("CONFLICT");
		return prior ?? null;
	}
	function legacyChange(actor: PocketAuthority, action: PeopleAction) {
		const checked = decodePeopleChange({ requestId: "legacy-validation", action }).action;
		// Existing calls retain immediate local revocation while the durable CAS is pending.
		applyAuthority(structuredClone(state), actor, checked, true);
		return mutate(
			(draft) => applyAuthority(draft, actor, checked, false),
			() => {
				bound(actor, "invite");
			},
		);
	}
	await refresh();
	options.loginAuthority?.initialize(loginSnapshot(state));
	options.bindLocalDeviceIssuer?.((ownerId) => {
		const owner = () => {
			ready();
			const person = state.people.find((row) => row.id === ownerId);
			if (!person || (state.personalOwnerId && state.personalOwnerId !== ownerId)) return deny();
			personAllowed(person, "invite");
			return person;
		};
		return mutate((draft) => {
			const session = makeSession(owner());
			draft.sessions.push(session.saved);
			return session.issued;
		}, owner);
	});
	function watch(
		actor: PocketAuthority,
		permission: PocketPermission,
		resource: string | undefined,
		ttlMs: number | null,
	): PocketAuthorityLease {
		const { s } = bound(actor, permission, resource);
		if (
			authorityWatchers.size >= MAX_SESSIONS ||
			(ttlMs !== null && (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 600000))
		)
			throw new Error("Invalid bounded WebUI authorization scope");
		const deadline = ttlMs === null ? s.expiresAt : Math.min(s.expiresAt, time() + ttlMs);
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		let unsubscribe: (() => void) | undefined;
		function close() {
			if (controller.signal.aborted) return;
			authorityWatchers.delete(recheck);
			if (timer) clearTimeout(timer);
			unsubscribe?.();
			controller.abort(new Error("WebUI authorization ended"));
		}
		function check() {
			try {
				if (controller.signal.aborted || time() >= deadline) deny();
				bound(actor, permission, resource);
			} catch {
				close();
				deny();
			}
		}
		function recheck() {
			try {
				check();
			} catch {
				/* Cancellation is delivered by the signal. */
			}
		}
		// A login may last 30 days; Node treats a larger-than-int32 timeout as 1 ms.
		function arm() {
			const remaining = deadline - time();
			if (remaining <= 0) return close();
			timer = setTimeout(remaining > 0x7fffffff ? arm : close, Math.min(remaining, 0x7fffffff));
			timer.unref();
		}
		authorityWatchers.add(recheck);
		try {
			unsubscribe = runtime.root().subscribe(recheck);
			arm();
		} catch (error) {
			close();
			throw error;
		}
		return Object.freeze({ id: s.id, signal: controller.signal, check, close });
	}
	return Object.freeze({
		lease: (
			actor: PocketAuthority,
			permission: PocketPermission,
			options: { resourceId?: string; ttlMs?: number } = {},
		): PocketAuthorityLease => watch(actor, permission, options.resourceId, options.ttlMs ?? 600000),
		watchRead: (actor: PocketAuthority, resourceId: string, lifetime: AbortSignal) => {
			lifetime.throwIfAborted();
			const observer = watch(actor, "read", resourceId, null);
			lifetime.addEventListener("abort", observer.close, { once: true, signal: observer.signal });
			return observer.signal;
		},
		mode: () => {
			ready();
			return Object.freeze({ personal: state.personalOwnerId !== null, generation: state.modeGeneration });
		},
		settings: async (actor: PocketAuthority): Promise<PeopleSettings> => {
			await refresh();
			const id = bindings.get(actor);
			if (!id) return deny();
			const { p } = sessionFor(id);
			const canManage = p.role === "admin" && p.resources === "*";
			return freeze({
				version,
				mode: state.personalOwnerId ? "personal" : "collaboration",
				canManage,
				devices: canManage
					? state.sessions
							.filter(
								(s) => s.personId === p.id && s.active && s.expiresAt > time() && !blockedSessions.has(s.id),
							)
							.map((s) => ({ id: s.id, current: s.id === id, expiresAt: s.expiresAt }))
					: [],
			});
		},
		loginId: (actor: PocketAuthority) => {
			const id = bindings.get(actor);
			if (!id) return deny();
			return sessionFor(id).s.id;
		},
		current: (actor: PocketAuthority) => {
			const id = bindings.get(actor);
			if (!id) return deny();
			return personView(sessionFor(id).p);
		},
		resourceId,
		checkReadGrant: (actor: PocketAuthority, ref: Pick<ConversationRef, "sessionId" | "conversationId">) => {
			const id = bindings.get(actor);
			if (!id) return deny();
			personGranted(sessionFor(id).p, "read", resourceId(ref));
		},
		check: (actor: PocketAuthority, permission: PocketPermission, resource?: string) => {
			bound(actor, permission, resource);
		},
		authorizePerson: (id: string, permission: PocketPermission, resource?: string) => {
			ready();
			const p = state.people.find((person) => person.id === id);
			if (!p) return deny();
			personAllowed(p, permission, resource);
			return personView(p);
		},
		initializeOwner: async (name: string) => {
			if (!isName(name)) throw new Error("Invalid WebUI person name");
			return mutate((draft) => {
				if (draft.people.length) throw new Error("WebUI owner already initialized");
				const person: Person = {
					id: randomUUID(),
					name: name.trim(),
					role: "admin",
					resources: "*",
					active: true,
				};
				const issued = makeSession(person);
				draft.people.push(person);
				draft.sessions.push(issued.saved);
				return issued.issued;
			}, ready);
		},
		authenticate: async (token: string) => {
			if (typeof token !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return deny();
			await refresh();
			const found = state.sessions.find((row) => row.tokenHash === digest(token));
			if (!found) return deny();
			const { p } = sessionFor(found.id);
			const actor: PocketAuthority = Object.freeze({
				person: personView(p),
				check: (permission: PocketPermission, resource?: string) => {
					bound(actor, permission, resource);
				},
				verifyCsrf: (token: string) => {
					const { s } = sessionFor(found.id);
					if (
						typeof token !== "string" ||
						token.length > 256 ||
						!timingSafeEqual(Buffer.from(s.csrfHash, "hex"), Buffer.from(digest(token), "hex"))
					)
						return deny();
				},
			});
			bindings.set(actor, found.id);
			return actor;
		},
		lookupInvite: async (actor: PocketAuthority, original: PocketInviteInput) => {
			bound(actor, "invite");
			const { requestId, fingerprint } = invitationIntent(original);
			await refresh();
			const { p } = bound(actor, "invite");
			const prior = state.invites.find((row) => row.issuerId === p.id && row.requestId === requestId);
			if (prior && prior.fingerprint !== fingerprint) throw new Error("WebUI invitation request conflict");
			return prior ? inviteView(prior) : null;
		},
		invite: async (actor: PocketAuthority, input: PocketInviteInput) => {
			bound(actor, "invite");
			const { requestId, role, ttlMs, targetPersonId, resources, fingerprint } = invitationIntent(input);
			scope(resources);
			return mutate(
				(draft) => {
					const { p } = bound(actor, "invite");
					if (
						draft.personalOwnerId &&
						(targetPersonId !== draft.personalOwnerId || role !== "admin" || resources !== "*")
					)
						return deny();
					const prior = draft.invites.find((row) => row.issuerId === p.id && row.requestId === requestId);
					if (prior) {
						if (prior.fingerprint !== fingerprint) throw new Error("WebUI invitation request conflict");
						return freeze({ invite: inviteView(prior), token: null });
					}
					if (
						targetPersonId !== null &&
						!draft.people.some(
							(p) =>
								p.id === targetPersonId &&
								p.active &&
								!blockedPeople.has(p.id) &&
								p.role === role &&
								JSON.stringify(p.resources) === JSON.stringify(resources),
						)
					)
						return deny();
					const token = secret(),
						invite: Invite = {
							id: randomUUID(),
							issuerId: p.id,
							requestId,
							fingerprint,
							tokenHash: digest(token),
							role,
							resources,
							expiresAt: time() + ttlMs,
							status: "pending",
							redeemedTo: null,
							targetPersonId,
						};
					draft.invites.push(invite);
					return freeze({ invite: inviteView(invite), token });
				},
				() => {
					bound(actor, "invite");
				},
			);
		},
		redeem: async (token: string, name?: string) => {
			if (
				typeof token !== "string" ||
				!/^[a-zA-Z0-9_-]{43}$/.test(token) ||
				(name !== undefined && name !== "" && !isName(name))
			)
				return deny();
			const hash = digest(token),
				personName = name?.trim() || "我";
			return mutate(
				(draft) => {
					const invite = redeemable(draft, hash);
					if (draft.personalOwnerId && invite.targetPersonId !== draft.personalOwnerId) return deny();
					const existing =
						invite.targetPersonId === null
							? undefined
							: draft.people.find((p) => p.id === invite.targetPersonId);
					const person: Person = existing ?? {
						id: randomUUID(),
						name: personName,
						role: invite.role,
						resources: invite.resources === "*" ? "*" : [...invite.resources],
						active: true,
					};
					const issued = makeSession(person);
					if (!existing) draft.people.push(person);
					draft.sessions.push(issued.saved);
					invite.status = "redeemed";
					invite.redeemedTo = person.id;
					return issued.issued;
				},
				() => {
					ready();
					redeemable(state, hash);
				},
			);
		},
		change: async (
			actor: PocketAuthority,
			input: PeopleChange,
			check?: () => void,
		): Promise<PeopleReceipt> => {
			const original = decodePeopleChange(input);
			const actorId = bound(actor, "invite").p.id;
			return mutate(
				(draft) => {
					const prior = previousChange(draft, actorId, original);
					if (prior) return freeze(structuredClone(prior));
					if (draft.changes.length >= MAX_CHANGES) throw new PocketPeopleChangeRefused("FORBIDDEN");
					applyAuthority(draft, actor, original.action, true);
					const receipt = decodePeopleReceipt({
						...original,
						actorId,
						sessionId,
						version: version + 1,
						at: time(),
					});
					draft.changes.push(receipt);
					return receipt;
				},
				() => {
					bound(actor, "invite");
					check?.();
				},
			);
		},
		lookupChange: async (actor: PocketAuthority, input: PeopleChange): Promise<PeopleReceipt | null> => {
			const original = decodePeopleChange(input);
			await refresh();
			const prior = previousChange(state, bound(actor, "invite").p.id, original);
			return prior ? freeze(structuredClone(prior)) : null;
		},
		setPerson: async (
			actor: PocketAuthority,
			id: string,
			input: { readonly role: PocketRole; readonly resources: PocketResources },
		) => {
			if (!input || Object.keys(input).some((key) => !["role", "resources"].includes(key))) return deny();
			return legacyChange(actor, { op: "person.set", personId: id, ...input });
		},
		list: async (actor: PocketAuthority) => {
			await refresh();
			bound(actor, "invite");
			return freeze({ people: state.people.map(personView), invites: state.invites.map(inviteView) });
		},
		revokeInvite: async (actor: PocketAuthority, id: string) =>
			legacyChange(actor, { op: "invite.revoke", id }),
		revokePerson: async (actor: PocketAuthority, id: string) =>
			legacyChange(actor, { op: "person.revoke", id }),
		rotate: async (actor: PocketAuthority) => {
			const id = bindings.get(actor);
			if (!id) return deny();
			sessionFor(id);
			return mutate(
				(draft) => {
					const { p } = sessionFor(id),
						previous = draft.sessions.find((s) => s.id === id);
					if (!previous?.active) return deny();
					const issued = makeSession(p);
					previous.active = false;
					draft.sessions.push(issued.saved);
					return issued.issued;
				},
				() => {
					sessionFor(id);
				},
			);
		},
		logout: async (actor: PocketAuthority) => {
			const id = bindings.get(actor);
			if (!id) return deny();
			sessionFor(id);
			blockedSessions.add(id);
			notifyAuthority();
			await mutate((draft) => {
				const target = draft.sessions.find((s) => s.id === id);
				if (!target) return deny();
				target.active = false;
			}, ready);
		},
	});
}
