import { createHash } from "node:crypto";
import { MasRequestDenied } from "@pakka/mas";

function principal(ref) {
	return (
		"worker-agent-" +
		createHash("sha256")
			.update(JSON.stringify([ref.sessionId, ref.conversationId]))
			.digest("hex")
			.slice(0, 48)
	);
}

function validateRetainedRoots(members, roots) {
	const expected = new Map(roots.map((root) => [root.key, root]));
	const configured = members.filter((member) => expected.has(member.key));
	if (
		configured.length !== roots.length ||
		configured.some((member) => {
			const root = expected.get(member.key);
			return (
				member.owner !== root.owner ||
				member.ref.profile !== (root.profile ?? "default") ||
				member.lifetime !== "persistent" ||
				member.phase !== "active"
			);
		})
	)
		throw new Error("Product reopen roots conflict");
	const parents = new Map(members.map((member) => [principal(member.ref), member]));
	for (const member of members) {
		if (["preparing", "ready", "stopping", "failed", "unknown"].includes(member.phase))
			throw new Error("Product reopen member state unconfirmed");
		let current = member;
		const seen = new Set();
		while (!expected.has(current.key)) {
			if (seen.has(current.owner)) throw new Error("Product reopen ownership cycle");
			seen.add(current.owner);
			const parent = parents.get(current.owner);
			if (!parent) throw new Error("Product reopen descendant owner unknown");
			current = parent;
		}
	}
}

function effectiveGrants(member, members, profiles) {
	const parents = new Map(members.map((candidate) => [principal(candidate.ref), candidate]));
	let grants = [...(profiles[member.ref.profile] ?? [])],
		current = member;
	const seen = new Set();
	while (current.owner.startsWith("worker-agent-")) {
		if (seen.has(current.owner)) throw new Error("Contribution grant ownership cycle");
		seen.add(current.owner);
		const parent = parents.get(current.owner);
		if (!parent) throw new Error("Contribution grant owner unknown");
		const ceiling = new Set(profiles[parent.ref.profile] ?? []);
		grants = grants.filter((grant) => ceiling.has(grant));
		current = parent;
	}
	return grants;
}

const referenceSchema = {
	type: "object",
	properties: {
		key: { type: "string" },
		sessionId: { type: "string" },
		conversationId: { type: "string" },
		incarnation: { type: "string" },
		profile: { type: "string" },
	},
	required: ["key", "sessionId", "conversationId", "incarnation", "profile"],
	additionalProperties: false,
};

export function createServerContribution(options, context) {
	const configuredProfiles = options?.profiles ?? {};
	let closed = false;
	const revokedMembers = new Set();
	async function resolveClient(profileId, invocation) {
		if (closed) throw new Error("Contribution closed");
		const mas = context.getMas();
		if (!mas) throw new Error("MAS not initialized");
		const members = (await mas.view()).members;
		for (const member of members) {
			if (member.ref.profile !== profileId || revokedMembers.has(member.key)) continue;
			try {
				return mas
					.connect({
						principal: principal(member.ref),
						source: member.ref,
						grants: effectiveGrants(member, members, configuredProfiles),
					})
					.forInvocation(invocation);
			} catch {
				continue;
			}
		}
		throw new Error("Foreign contribution invocation");
	}
	function buildTools(profileId) {
		const wrap = (name, parameters, required, run) =>
			Object.freeze({
				name,
				description: name,
				parameters: { type: "object", properties: parameters, required, additionalProperties: false },
				execute: async (args, _signal, invocation) => {
					try {
						const client = await resolveClient(profileId, invocation);
						return JSON.stringify(await run(client, args));
					} catch (error) {
						return JSON.stringify({
							status: error instanceof MasRequestDenied ? "denied" : "denied",
							reason: String(error).slice(0, 512),
						});
					}
				},
			});
		return [
			wrap(
				"mas_spawn",
				{
					key: { type: "string" },
					profile: { type: "string" },
					lifetime: { enum: ["persistent", "temporary", "task-bound", "background"] },
				},
				["key"],
				(client, args) =>
					client.spawn({
						key: args.key,
						...(args.profile ? { profile: args.profile } : {}),
						...(args.lifetime ? { lifetime: args.lifetime } : {}),
					}),
			),
			wrap(
				"mas_send",
				{
					target: referenceSchema,
					requestId: { type: "string" },
					text: { type: "string" },
					mode: { enum: ["prompt", "steer", "followUp"] },
				},
				["target", "requestId", "text"],
				(client, args) =>
					client.send(args.target, {
						requestId: args.requestId,
						text: args.text,
						...(args.mode ? { mode: args.mode } : {}),
					}),
			),
			wrap("mas_retire", { target: referenceSchema }, ["target"], (client, args) =>
				client.retire(args.target),
			),
		];
	}
	const profiles = new Map(
		Object.keys(configuredProfiles).map((id) => [
			id,
			{ tools: buildTools(id), instructions: "HOST-CONTRIBUTION-" + id },
		]),
	);
	return Object.freeze({
		profiles,
		fixedProfileAuthority: true,
		validateRetainedMembers: validateRetainedRoots,
		async install(_runtime, mas) {
			await mas.view();
		},
		revokeMember(key) {
			if (!(context.members ?? []).some((m) => m.key === key) || revokedMembers.has(key)) return false;
			revokedMembers.add(key);
			return true;
		},
		beforeRuntimeClose() {},
		close() {
			closed = true;
		},
	});
}
