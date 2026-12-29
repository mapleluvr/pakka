import { createHash } from "node:crypto";
import { RecordsRequestRefusedError, type JsonObject, type Runtime } from "@pakka/agent";
import {
	PocketConfigurationRefused,
	type PocketAuthority,
	type PocketPeople,
	type PocketWorkspace,
} from "@pakka/server/pocket";
import type { AgentRef } from "@pakka/protocol/pocket";
import {
	decodeAgentPreset,
	decodeConversationProfileState,
	decodePresetChange,
	decodeProfileChange,
	maxAgentPresets,
	presetIntent,
	rebaseConversationProfile,
	type AgentPreset,
	type ConversationProfileState,
	type ConversationProfileView,
	type PresetEdit,
	type ProfileChange,
	type ProfileIssue,
	type ProfileSource,
	type WebUiCommand,
	type WebUiResult,
} from "@pakka/protocol/webui";
import { WebUiServiceRefusal } from "./service-refusal.ts";

export type PresetCommand = Extract<
	WebUiCommand,
	{ op: `agent-presets.${string}` | `conversation-profile.${string}` }
>;
const hash = (value: unknown) => createHash("sha256").update(presetIntent(value)).digest("hex");
const sourceOf = ({ id, revision, values }: ProfileSource): ProfileSource => ({ id, revision, values });
const same = (a: unknown, b: unknown) => presetIntent(a) === presetIntent(b);
const catalogKey = "catalog";
const emptyLibrary = { presets: [] as AgentPreset[], retired: [] as string[] };
const asRecord = (preset: AgentPreset): JsonObject => ({ ...preset, values: { ...preset.values } });

export function createPresetService(options: {
	readonly runtime: Runtime;
	readonly runtimeFor: (ref: AgentRef) => Runtime;
	readonly people: PocketPeople;
	readonly workspace: PocketWorkspace;
}) {
	const { runtime, people, workspace, runtimeFor } = options;
	const records = runtime.records({ namespace: "pakka-webui.agent-presets" });
	async function library(check: () => void) {
		const record = await records.get(catalogKey, check);
		const data = record.data;
		if (data === null) return { version: record.version, ...emptyLibrary };
		if (
			data.schema !== 1 ||
			!Array.isArray(data.presets) ||
			!Array.isArray(data.retired) ||
			!data.retired.every((id): id is string => typeof id === "string")
		)
			throw new Error("Invalid Preset catalog record");
		return {
			version: record.version,
			presets: data.presets.map(decodeAgentPreset),
			retired: [...data.retired],
		};
	}
	function mapRefusal(error: unknown): never {
		if (error instanceof WebUiServiceRefusal) throw error;
		if (error instanceof PocketConfigurationRefused) throw new WebUiServiceRefusal(error.code);
		throw error;
	}

	return async (
		actor: PocketAuthority,
		command: PresetCommand,
		signal?: AbortSignal,
	): Promise<WebUiResult> => {
		const check = () => {
			signal?.throwIfAborted();
			people.current(actor);
		};
		const admin = () => {
			check();
			try {
				people.check(actor, "extensions.install");
			} catch {
				throw new WebUiServiceRefusal("FORBIDDEN");
			}
		};
		const client = workspace.bind(actor);
		const readProfile = async (ref: AgentRef) => {
			if (!client.composedProfile) throw new WebUiServiceRefusal("UNSUPPORTED");
			try {
				return await client.composedProfile(ref, check);
			} catch (error) {
				return mapRefusal(error);
			}
		};
		const operate = async (change: ProfileChange, lookup: boolean) => {
			if (!client.composedProfileOperation) throw new WebUiServiceRefusal("UNSUPPORTED");
			try {
				return await client.composedProfileOperation(change, check, lookup);
			} catch (error) {
				if (error instanceof PocketConfigurationRefused) throw new WebUiServiceRefusal(error.code);
				if (!lookup) throw new WebUiServiceRefusal("UNKNOWN");
				throw error;
			}
		};
		async function currentProfile(ref: AgentRef) {
			const snapshot = await readProfile(ref);
			const recorded = snapshot.saved;
			const defaultSource = {
				id: ref.profile,
				revision: 1,
				values: { ...snapshot.effective, plugins: null, skills: null },
			};
			if (!recorded)
				return {
					snapshot,
					profile: decodeConversationProfileState({
						mode: "append",
						source: defaultSource,
						desired: defaultSource.values,
						conflicts: [],
					}),
				};
			const { mode, source, conflicts } = recorded.metadata;
			return {
				snapshot,
				profile: decodeConversationProfileState({ mode, source, conflicts, desired: recorded.values }),
			};
		}
		async function compatibility(
			ref: AgentRef,
			profile: ConversationProfileState,
			snapshot: Awaited<ReturnType<typeof readProfile>>,
		) {
			const desired = profile.desired;
			const issues: ProfileIssue[] = [];
			const knownPlugins = new Set(snapshot.plugins.filter((item) => item.available).map((item) => item.id));
			const missingPlugins = desired.plugins?.filter((id) => !knownPlugins.has(id)) ?? [];
			const missingSkills = desired.skills?.filter((id) => !snapshot.skills.includes(id)) ?? [];
			if (missingPlugins.length)
				issues.push({
					field: "plugins",
					code: "unavailable-plugin",
					blocking: false,
					values: missingPlugins,
				});
			if (missingSkills.length)
				issues.push({ field: "skills", code: "unavailable-skill", blocking: false, values: missingSkills });
			const selectedRuntime = runtimeFor(ref);
			if (client.profileDirectoryAllowed && !(await client.profileDirectoryAllowed(ref, desired.cwd, check)))
				issues.push({
					field: "cwd",
					code: "incompatible-directory",
					values: desired.cwd ? [desired.cwd] : [],
					blocking: true,
				});
			if (desired.model || desired.thinkingLevel !== null) {
				const model = (await selectedRuntime.modelChoices()).find(
					(item) => item.key === (desired.model || snapshot.effective.model),
				);
				if (desired.model && (!model || !model.available))
					issues.push({
						field: "model",
						code: "incompatible-model",
						values: [desired.model],
						blocking: true,
					});
				else if (
					desired.thinkingLevel !== null &&
					desired.thinkingLevel !== "off" &&
					!model?.thinkingLevels?.includes(desired.thinkingLevel)
				)
					issues.push({
						field: "thinkingLevel",
						code: "incompatible-thinking",
						values: [desired.thinkingLevel],
						blocking: true,
					});
			}
			check();
			return issues;
		}
		async function reconcile(
			ref: AgentRef,
			current: Awaited<ReturnType<typeof currentProfile>>,
			catalog: Awaited<ReturnType<typeof library>>,
		) {
			const { profile, snapshot } = current;
			const latest = catalog.presets.find(({ id }) => id === profile.source.id);
			const sourceDeleted = catalog.retired.includes(profile.source.id);
			const latestSource = latest ? sourceOf(latest) : null;
			let next = latestSource ? rebaseConversationProfile(profile, latestSource) : profile;
			if (sourceDeleted && profile.mode === "append") next = { ...profile, mode: "fork", conflicts: [] };
			const issues = await compatibility(ref, next, snapshot);
			if (next !== profile && issues.every((issue) => !issue.blocking)) {
				try {
					const change = { target: ref, requestId: `sync-${hash([ref, next])}`, profile: next };
					const receipt = await operate(change, false);
					if (!receipt) throw new WebUiServiceRefusal("UNKNOWN");
					return {
						target: receipt.ref,
						...(await currentProfile(receipt.ref)),
						latestSource,
						sourceDeleted,
						issues,
					};
				} catch (error) {
					if (!(error instanceof WebUiServiceRefusal) || error.code !== "CONFLICT") throw error;
				}
			}
			return { target: ref, profile, snapshot, latestSource, sourceDeleted, issues };
		}
		const actorId = people.current(actor).id;
		if (command.op === "conversation-profile.lookup") {
			const original = decodeProfileChange(command.original);
			return {
				kind: "conversation-profile-operation",
				actorId,
				original,
				receipt: await operate(original, true),
			};
		}
		if (command.op === "conversation-profile.write") {
			const change = decodeProfileChange(command.change);
			const { target, profile } = change;
			const prior = await operate(change, true);
			if (prior) return { kind: "conversation-profile-receipt", receipt: prior };
			const current = await currentProfile(target);
			const catalog = await library(check);
			const source = catalog.presets.find((item) => item.id === profile.source.id);
			const savedSource = current.profile.source;
			if (catalog.retired.includes(profile.source.id) && profile.mode !== "fork")
				throw new WebUiServiceRefusal("CONFLICT");
			const staysForked = current.profile.mode === "fork" && profile.mode === "fork";
			let approvedSource = savedSource;
			if (source && !(staysForked && savedSource.id === source.id)) approvedSource = sourceOf(source);
			if (!same(profile.source, approvedSource)) throw new WebUiServiceRefusal("CONFLICT");
			if (source && savedSource.id !== source.id) admin();
			if ((await compatibility(target, profile, current.snapshot)).some((issue) => issue.blocking))
				throw new WebUiServiceRefusal("INVALID_REQUEST");
			const receipt = await operate(change, false);
			if (!receipt) throw new WebUiServiceRefusal("UNKNOWN");
			return { kind: "conversation-profile-receipt", receipt };
		}
		if (command.op === "conversation-profile.read") {
			const { target, profile, snapshot, latestSource, sourceDeleted, issues } = await reconcile(
				command.target,
				await currentProfile(command.target),
				await library(check),
			);
			const view: ConversationProfileView = {
				target,
				canConfigure: true,
				profile,
				effective: snapshot.effective,
				latestSource,
				sourceDeleted,
				issues,
				plugins: snapshot.plugins,
				skills: snapshot.skills,
			};
			return { kind: "conversation-profile", view };
		}
		admin();
		if (command.op === "agent-presets.read") {
			const { presets } = await library(admin);
			const references = new Map<string, number>();
			for (const ref of await client.list()) {
				try {
					const { profile, snapshot } = await currentProfile(ref);
					if (snapshot.saved && profile.mode === "append")
						references.set(profile.source.id, (references.get(profile.source.id) ?? 0) + 1);
				} catch (error) {
					if (!(error instanceof WebUiServiceRefusal) || !["UNSUPPORTED", "CONFLICT"].includes(error.code))
						throw error;
				}
			}
			admin();
			return {
				kind: "agent-presets",
				catalog: {
					canManage: true,
					presets: presets.map((item) => ({ ...item, references: references.get(item.id) ?? 0 })),
				},
			};
		}
		const original = decodePresetChange(
			command.op === "agent-presets.write" ? command.change : command.original,
		);
		const requestKey = `operation.${hash([actorId, original.requestId])}`;
		const fingerprint = hash(original);
		const record = await records.get(requestKey, admin);
		if (record.data && record.data.fingerprint !== fingerprint) throw new WebUiServiceRefusal("CONFLICT");
		if (command.op === "agent-presets.lookup")
			return { kind: "agent-presets-operation", actorId, original, committed: record.data !== null };
		const result = { kind: "agent-presets-receipt" as const, actorId, original };
		if (record.data) return result;
		const catalog = await library(admin);
		const presets = new Map(catalog.presets.map((item) => [item.id, item]));
		const retired = new Set(catalog.retired);
		for (const edit of original.edits) {
			const previous = presets.get(edit.id);
			if (edit.kind === "delete" || edit.kind === "update") {
				if (!previous || previous.revision !== edit.expectedRevision)
					throw new WebUiServiceRefusal("CONFLICT");
			} else if (
				previous ||
				retired.has(edit.id) ||
				runtime.profileChoices().some((item) => item.id === edit.id)
			) {
				throw new WebUiServiceRefusal("CONFLICT");
			}
			if (edit.kind === "delete") {
				presets.delete(edit.id);
				retired.add(edit.id);
				continue;
			}
			let values: Extract<PresetEdit, { kind: "create" }>["values"];
			if (edit.kind === "promote") {
				const { profile, snapshot } = await currentProfile(edit.target);
				if (profile.mode !== "fork" || !snapshot.saved) throw new WebUiServiceRefusal("CONFLICT");
				values = profile.desired;
			} else values = edit.values;
			presets.set(
				edit.id,
				decodeAgentPreset({
					id: edit.id,
					revision: (previous?.revision ?? 0) + 1,
					name: edit.name,
					description: edit.description,
					values,
					fromFork: edit.kind === "promote" || (previous?.fromFork ?? false),
				}),
			);
		}
		const rows = [...presets.values()];
		if (rows.length > maxAgentPresets || retired.size > 8192) throw new WebUiServiceRefusal("CAPACITY");
		const names = new Set(rows.map(({ name }) => name.normalize("NFKC").toLowerCase()));
		if (names.size !== rows.length) throw new WebUiServiceRefusal("CONFLICT");
		try {
			await records.commit(
				{
					requestId: requestKey,
					reads: [
						{ key: catalogKey, version: catalog.version },
						{ key: requestKey, version: record.version },
					],
					writes: [
						{ key: catalogKey, data: { schema: 1, presets: rows.map(asRecord), retired: [...retired] } },
						{ key: requestKey, data: { fingerprint } },
					],
					append: [],
				},
				admin,
			);
		} catch (error) {
			if (error instanceof RecordsRequestRefusedError) {
				if (error.code === "denied") throw new WebUiServiceRefusal("FORBIDDEN");
				if (error.code === "capacity") throw new WebUiServiceRefusal("CAPACITY");
				throw new WebUiServiceRefusal("CONFLICT");
			}
			throw new WebUiServiceRefusal("UNKNOWN");
		}
		try {
			admin();
			const revised = new Set(
				original.edits.filter(({ kind }) => kind === "update" || kind === "delete").map(({ id }) => id),
			);
			if (revised.size > 0) {
				try {
					const refs = await client.list();
					const committed = await library(admin);
					for (const ref of refs) {
						try {
							const current = await currentProfile(ref);
							if (current.profile.mode === "append" && revised.has(current.profile.source.id))
								await reconcile(ref, current, committed);
						} catch {
							// A busy or unavailable Conversation reconciles on its next authorized Profile read.
						}
					}
				} catch {
					// The catalog receipt remains independent of which Sessions are loaded.
				}
			}
			admin();
		} catch {
			throw new WebUiServiceRefusal("UNKNOWN");
		}
		return result;
	};
}
