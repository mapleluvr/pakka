import type { HostOptions, Runtime } from "@pakka/agent";
import type { Mas, Member, MemberSpec } from "@pakka/mas";

export interface RuntimeContributionSpec {
	/** Explicit trusted-host selection. Never supplied by an Agent or remote RPC. */
	readonly module: string;
	readonly options?: unknown;
}
export interface RuntimeContributionContext {
	readonly profiles: readonly string[];
	readonly members?: readonly { readonly key: string; readonly owner: string; readonly profile?: string }[];
	readonly masNamespace?: string;
	readonly getMas: () => Mas | undefined;
}
export interface RuntimeProfileContribution {
	readonly tools: NonNullable<HostOptions["tools"]>;
	readonly instructions: string;
}
export interface RuntimeContribution {
	readonly profiles: ReadonlyMap<string, RuntimeProfileContribution>;
	/** A host plugin may bind authority to a fixed set of approved profiles. */
	readonly fixedProfileAuthority?: boolean;
	readonly validateRetainedMembers?: (members: readonly Member[], roots: readonly MemberSpec[]) => void;
	/** Attach runtime or member-scoped services after Runtime and MAS roots are active. */
	readonly install?: (runtime: Runtime, mas: Mas) => void | Promise<void>;
	/** Drain or detach Runtime-bound leases before Runtime closes. */
	readonly beforeRuntimeClose?: () => void | Promise<void>;
	/** Revoke a specific root member's contribution lease while keeping the server running. */
	readonly revokeMember?: (key: string) => boolean | void;
	close?(): void | Promise<void>;
}
export interface LoadedRuntimeContributions extends RuntimeContribution {
	readonly hasRetainedMemberPolicy: boolean;
	readonly hasMemberRevocation: boolean;
	install(runtime: Runtime, mas: Mas): Promise<void>;
	beforeRuntimeClose(): Promise<void>;
	revokeMember(key: string): void;
	close(): Promise<void>;
}
function object(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}
function finiteJson(value: unknown, depth = 0): void {
	if (depth > 32) throw new Error("Contribution configuration nesting exceeds capacity");
	if (
		value === null ||
		typeof value === "string" ||
		typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value))
	)
		return;
	if (Array.isArray(value)) {
		for (const item of value) finiteJson(item, depth + 1);
		return;
	}
	if (object(value)) {
		for (const item of Object.values(value)) finiteJson(item, depth + 1);
		return;
	}
	throw new Error("Contribution options must be finite JSON");
}
export function validateRuntimeContributions(
	value: unknown,
): asserts value is readonly RuntimeContributionSpec[] | undefined {
	if (value === undefined) return;
	if (!Array.isArray(value) || value.length > 32) throw new Error("Invalid runtime contributions");
	for (const entry of value) {
		if (
			!object(entry) ||
			Object.keys(entry).some((key) => !["module", "options"].includes(key)) ||
			typeof entry.module !== "string"
		)
			throw new Error("Invalid runtime contribution");
		const name = entry.module;
		const packageName =
			/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)*$/;
		if (name.startsWith("file:")) {
			let url: URL;
			try {
				url = new URL(name);
			} catch {
				throw new Error("Invalid explicit contribution module");
			}
			if (
				url.protocol !== "file:" ||
				url.hostname ||
				url.search ||
				url.hash ||
				!/\.mjs$|\.js$/.test(url.pathname)
			)
				throw new Error("Invalid explicit contribution module");
		} else if (!packageName.test(name) || name.startsWith("node:"))
			throw new Error("Contribution module must be an installed package or explicit local file URL");
		if (entry.options !== undefined) finiteJson(entry.options);
	}
	if (Buffer.byteLength(JSON.stringify(value)) > 128 * 1024)
		throw new Error("Contribution configuration exceeds capacity");
}
/** Resolve only trusted host selections, identically in a process and its private worker. */
export async function loadRuntimeContributions(
	specs: readonly RuntimeContributionSpec[] | undefined,
	context: RuntimeContributionContext,
): Promise<LoadedRuntimeContributions> {
	validateRuntimeContributions(specs);
	const profiles = new Map<string, RuntimeProfileContribution>();
	const loaded: RuntimeContribution[] = [];
	let beforeClosed: Promise<void> | undefined;
	let closed: Promise<void> | undefined;
	const beforeRuntimeClose = () =>
		(beforeClosed ??= (async () => {
			const failures: unknown[] = [];
			for (let index = loaded.length - 1; index >= 0; index--) {
				const contribution = loaded[index]!;
				try {
					await contribution.beforeRuntimeClose?.();
				} catch (error) {
					failures.push(error);
				}
			}
			if (failures.length) throw new AggregateError(failures, "Contribution pre-runtime cleanup failed");
		})());
	const close = () =>
		(closed ??= (async () => {
			const failures: unknown[] = [];
			for (let index = loaded.length - 1; index >= 0; index--) {
				const contribution = loaded[index]!;
				try {
					await contribution.close?.();
				} catch (error) {
					failures.push(error);
				}
			}
			if (failures.length) throw new AggregateError(failures, "Contribution cleanup failed");
		})());
	try {
		const frozenMembers = context.members
			? Object.freeze(context.members.map((member) => Object.freeze({ ...member })))
			: undefined;
		for (const spec of specs ?? []) {
			const implementation = await import(spec.module);
			if (typeof implementation.createServerContribution !== "function")
				throw new Error("Missing public createServerContribution export: " + spec.module);
			const contribution = (await implementation.createServerContribution(
				structuredClone(spec.options),
				Object.freeze({
					...context,
					profiles: Object.freeze([...context.profiles]),
					...(frozenMembers ? { members: frozenMembers } : {}),
				}),
			)) as RuntimeContribution;
			if (!contribution || typeof contribution !== "object")
				throw new Error("Invalid runtime contribution result");
			loaded.push(contribution);
			if (!(contribution.profiles instanceof Map)) throw new Error("Contribution profiles must be a Map");
			if (
				contribution.fixedProfileAuthority !== undefined &&
				typeof contribution.fixedProfileAuthority !== "boolean"
			)
				throw new Error("Invalid contribution profile policy");
			for (const hook of [
				"validateRetainedMembers",
				"install",
				"beforeRuntimeClose",
				"revokeMember",
			] as const) {
				if (contribution[hook] !== undefined && typeof contribution[hook] !== "function")
					throw new Error("Invalid contribution lifecycle hook: " + hook);
			}
			for (const [id, profile] of contribution.profiles) {
				if (!context.profiles.includes(id)) throw new Error("Unapproved contribution profile: " + id);
				if (!profile || !Array.isArray(profile.tools) || typeof profile.instructions !== "string")
					throw new Error("Invalid profile contribution");
				const current = profiles.get(id);
				const tools = [...(current?.tools ?? []), ...profile.tools];
				if (new Set(tools.map((tool) => tool.name)).size !== tools.length)
					throw new Error("Conflicting contribution tools: " + id);
				profiles.set(
					id,
					Object.freeze({
						tools,
						instructions: [current?.instructions, profile.instructions].filter(Boolean).join("\n\n"),
					}),
				);
			}
		}
		return Object.freeze({
			profiles,
			fixedProfileAuthority: loaded.some((item) => item.fixedProfileAuthority),
			hasRetainedMemberPolicy: loaded.some((item) => Boolean(item.validateRetainedMembers)),
			hasMemberRevocation: loaded.some((item) => Boolean(item.revokeMember)),
			validateRetainedMembers(members: readonly Member[], roots: readonly MemberSpec[]) {
				for (const item of loaded) item.validateRetainedMembers?.(members, roots);
			},
			async install(runtime: Runtime, mas: Mas) {
				for (const item of loaded) await item.install?.(runtime, mas);
			},
			beforeRuntimeClose,
			revokeMember(key: string) {
				if (closed || beforeClosed) throw new Error("Runtime contributions closed");
				let revoked = false;
				for (const item of loaded) {
					if (!item.revokeMember) continue;
					const result = item.revokeMember(key);
					if (result !== false) revoked = true;
				}
				if (!revoked) throw new Error("No active contribution lease for member: " + key);
			},
			close,
		});
	} catch (error) {
		try {
			await close();
		} catch (cleanup) {
			throw new AggregateError([error, cleanup], "Contribution initialization and cleanup failed");
		}
		throw error;
	}
}
