import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ConversationRef } from "@pakka/agent";
import type { PocketPeople, PocketAuthority, PocketAuthorityLease } from "@pakka/server/pocket";
import type { MaterialCommand, MaterialResult } from "@pakka/protocol/extension-rpc";
import { decodeMaterialCommand } from "@pakka/protocol/extension-rpc";
import { frozen, type MaterialHandle, type MaterialSource } from "@pakka/protocol/extensions";
import { hash, refuse, type AcceptedFacet } from "./extension-source.ts";
import { validateCrop } from "./material-png.ts";

interface Preview {
	readonly slot: string;
	readonly login: string;
	readonly grant: PocketAuthorityLease;
}
interface Publication {
	readonly handle: MaterialHandle;
	readonly requestId: string;
	readonly previous: string;
	readonly slot: string;
	readonly login: string;
	live?: { bytes: Buffer; grant: PocketAuthorityLease };
}
const ttl = 600000;
type Publish = Extract<MaterialCommand, { action: "publish" }>;
function bytesFor(input: Publish) {
	const bytes = Buffer.from(input.data, "base64");
	if (bytes.toString("base64") !== input.data) return refuse("INVALID_REQUEST");
	if (input.mediaType === "text/plain") {
		try {
			new TextDecoder("utf-8", { fatal: true }).decode(bytes);
		} catch {
			return refuse("INVALID_REQUEST");
		}
	} else validateCrop(bytes, input.source.region!);
	return bytes;
}
function same(publication: Publication, input: Publish, sha256: string) {
	const h = publication.handle;
	return (
		h.sha256 === sha256 &&
		h.mediaType === input.mediaType &&
		h.note === input.note &&
		isDeepStrictEqual(h.source, input.source)
	);
}
function protect<T>(fn: () => T): T {
	try {
		return fn();
	} catch {
		return refuse();
	}
}

/** Ephemeral source authorizations only. Receiving a copy and recording its receipt belong to the recipient. */
export function createMaterials(
	people: PocketPeople,
	authorize: (actor: PocketAuthority, permission: "read" | "send", target: ConversationRef) => void,
	entry: (extension: string, facet: "webui", generation: string) => AcceptedFacet,
) {
	const previews = new Map<string, Preview>();
	const records = new Map<string, Publication>();
	const expire = (p: Publication) => {
		const active = p.live;
		delete p.live;
		active?.grant.close();
	};
	function drop(id: string) {
		const p = previews.get(id);
		previews.delete(id);
		p?.grant.close();
	}
	function prune() {
		const now = Date.now();
		for (const [id, p] of records) {
			if (p.handle.expiresAt <= now) expire(p);
			// Metadata outlives reads for lost replies. A retired preview can never be published again.
			if (p.handle.expiresAt + 2 * ttl <= now) records.delete(id);
		}
	}
	function sourceReady(s: Pick<MaterialSource, "extension" | "generation">) {
		const accepted = entry(s.extension, "webui", s.generation);
		if (accepted.view.manifest.facets.webui?.api !== 2) return refuse();
	}
	function operate(actor: PocketAuthority, raw: MaterialCommand, serverId: string): MaterialResult {
		const input = decodeMaterialCommand(raw);
		const target = "handle" in input ? input.handle.target : input.target;
		const actorId = people.current(actor).id,
			resourceId = people.resourceId(target);
		authorize(actor, "read", target);
		const loginGrant = protect(() => people.lease(actor, "read", { resourceId }));
		const login = loginGrant.id;
		loginGrant.close();
		prune();
		const mine = (p: Publication) =>
			p.login === login &&
			p.handle.serverId === serverId &&
			p.handle.actorId === actorId &&
			isDeepStrictEqual(p.handle.target, target);
		const all = Array.from(records.values());
		const receipt = (p: Publication, action: "publish" | "lookup" | "check"): MaterialResult => ({
			action,
			handle: p.handle,
			requestId: p.requestId,
		});
		if (input.action === "lookup") {
			const p = all.find((p) => mine(p) && p.requestId === input.requestId);
			return p ? receipt(p, "lookup") : refuse();
		}
		if (input.action === "revoke") {
			const p = records.get(input.id);
			if (!p || !mine(p)) return refuse();
			expire(p);
			return { action: "revoke", id: input.id };
		}
		authorize(actor, "send", target);
		if (input.action === "check" || input.action === "chunk") {
			const p = records.get(input.handle.id);
			if (!p || !mine(p) || !p.live || !isDeepStrictEqual(p.handle, input.handle)) return refuse();
			sourceReady(p.handle.source);
			protect(() => p.live!.grant.check());
			if (input.action === "check") return receipt(p, "check");
			const { offset, length } = input,
				live = p.live;
			if (offset >= live.bytes.length) return refuse("INVALID_REQUEST");
			const end = Math.min(offset + length, live.bytes.length);
			return {
				action: "chunk",
				id: p.handle.id,
				offset,
				nextOffset: end < live.bytes.length ? end : null,
				data: live.bytes.toString("base64", offset, end),
			};
		}
		const slot = JSON.stringify([
			serverId,
			actorId,
			target.sessionId,
			target.conversationId,
			target.profile,
			target.key,
			target.incarnation,
			input.source.extension,
			input.source.resource,
		]);
		if (input.action === "head") {
			const { source } = input;
			sourceReady(source);
			// An opaque live comparison, including the empty state. Never recycle it after expiry or eviction.
			const ids = Array.from(previews).filter(([, p]) => p.login === login);
			if (ids.length >= 16) drop(ids[0]![0]);
			if (previews.size >= 64) return refuse("CONFLICT");
			const previous = randomUUID(),
				grant = protect(() => people.lease(actor, "send", { resourceId, ttlMs: ttl }));
			previews.set(previous, { slot: JSON.stringify([slot, source.generation]), login, grant });
			grant.signal.addEventListener("abort", () => previews.delete(previous), { once: true });
			return { action: "head", previous };
		}
		const { requestId, previous, source } = input;
		const bytes = bytesFor(input),
			sha256 = hash(bytes);
		const original = all.find((p) => p.handle.actorId === actorId && p.requestId === requestId);
		if (original) {
			if (
				!mine(original) ||
				previous !== original.previous ||
				!same(original, input, sha256) ||
				original.handle.mode !== input.mode
			)
				return refuse("CONFLICT");
			return receipt(original, "publish");
		}
		sourceReady(source);
		if (!previous) return refuse("CONFLICT");
		const preview = previews.get(previous);
		if (!preview || preview.slot !== JSON.stringify([slot, source.generation]) || preview.login !== login)
			return refuse("CONFLICT");
		protect(() => preview.grant.check());
		const related = all.filter((p) => p.slot === slot);
		if (
			related.some(
				(p) =>
					p.handle.source.revision === source.revision &&
					p.handle.source.generation === source.generation &&
					!same(p, input, sha256),
			)
		)
			return refuse("CONFLICT");
		const replacing = related.filter(
			(p) => p.handle.source.revision !== source.revision || p.handle.source.generation !== source.generation,
		);
		const live = all.filter((p) => p.live && !replacing.includes(p)),
			own = live.filter((p) => p.login === login);
		const charge = (rows: Publication[]) => rows.reduce((sum, p) => sum + p.handle.byteLength, bytes.length);
		if (
			records.size >= 1024 ||
			all.filter((p) => p.login === login).length >= 256 ||
			live.length >= 64 ||
			own.length >= 16 ||
			charge(live) > 8 * 1024 * 1024 ||
			charge(own) > 2 * 1024 * 1024
		)
			return refuse("CONFLICT");
		const grant = protect(() => people.lease(actor, "send", { resourceId, ttlMs: ttl }));
		const id = randomUUID();
		const handle = frozen({
			id,
			actorId,
			serverId,
			target,
			source,
			mode: input.mode,
			mediaType: input.mediaType,
			note: input.note,
			byteLength: bytes.length,
			sha256,
			expiresAt: Date.now() + ttl,
		});
		const p: Publication = { handle, requestId, previous, slot, login, live: { bytes, grant } };
		grant.signal.addEventListener("abort", () => expire(p), { once: true });
		// Synchronous publication: withdraw competing previews and obsolete live bytes together.
		for (const [key, r] of previews) if (r.slot === preview.slot) drop(key);
		for (const row of replacing) expire(row);
		records.set(id, p);
		return receipt(p, "publish");
	}
	return {
		operate,
		close() {
			for (const id of previews.keys()) drop(id);
			for (const p of records.values()) expire(p);
			records.clear();
		},
	};
}
