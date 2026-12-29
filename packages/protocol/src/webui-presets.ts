import { frozen, isRecord } from "./extensions.ts";
import { identity } from "./index.ts";
import { decodeTarget } from "./extension-rpc.ts";
import type { AgentRef } from "./pocket.ts";

export const profileFields = ["model", "thinkingLevel", "cwd", "instructions", "plugins", "skills"] as const;
export type ProfileField = (typeof profileFields)[number];
const thinkingLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export interface ProfileValues {
	readonly model: string;
	readonly thinkingLevel: (typeof thinkingLevels)[number] | null;
	readonly cwd: string | null;
	readonly instructions: string;
	/** null follows the Runtime's approved and active Agent facets. */
	readonly plugins: readonly string[] | null;
	/** null follows the host's discovered Skills. */
	readonly skills: readonly string[] | null;
}

export interface ProfileSource {
	readonly id: string;
	readonly revision: number;
	readonly values: ProfileValues;
}

export type ConversationProfileMode = "append" | "fork";
export interface ProfileConflict {
	readonly field: ProfileField;
	readonly fromRevision: number;
}
export interface ConversationProfileState {
	readonly mode: ConversationProfileMode;
	readonly source: ProfileSource;
	readonly desired: ProfileValues;
	readonly conflicts: readonly ProfileConflict[];
}

export function sameProfileValue(a: ProfileValues[ProfileField], b: ProfileValues[ProfileField]): boolean {
	if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((id) => b.includes(id));
	return a === b;
}

export function profileOverrides(source: ProfileValues, desired: ProfileValues): ProfileField[] {
	return profileFields.filter((field) => !sameProfileValue(source[field], desired[field]));
}

function useProfileField<Field extends ProfileField>(
	values: ProfileValues,
	field: Field,
	value: ProfileValues[Field],
) {
	return { ...values, [field]: value };
}

export function rebaseConversationProfile(
	profile: ConversationProfileState,
	source: ProfileSource,
): ConversationProfileState {
	if (
		profile.mode === "fork" ||
		profile.source.id !== source.id ||
		source.revision <= profile.source.revision
	)
		return profile;
	let desired = profile.desired;
	const conflicts: ProfileConflict[] = [];
	for (const field of profileFields) {
		const previous = profile.source.values[field],
			next = source.values[field],
			local = desired[field];
		if (sameProfileValue(local, previous)) {
			desired = useProfileField(desired, field, next);
			continue;
		}
		if (sameProfileValue(local, next)) continue;
		const existing = profile.conflicts.find((item) => item.field === field);
		if (existing) conflicts.push(existing);
		else if (!sameProfileValue(previous, next))
			conflicts.push({ field, fromRevision: profile.source.revision });
	}
	return { ...profile, source, desired, conflicts };
}

export function resolveProfileConflict(
	profile: ConversationProfileState,
	field: ProfileField,
	choice: "local" | "source",
): ConversationProfileState {
	if (!profile.conflicts.some((item) => item.field === field)) return profile;
	return {
		...profile,
		desired:
			choice === "local"
				? profile.desired
				: useProfileField(profile.desired, field, profile.source.values[field]),
		conflicts: profile.conflicts.filter((item) => item.field !== field),
	};
}

export function setConversationProfileMode(
	profile: ConversationProfileState,
	mode: ConversationProfileMode,
	currentSource: ProfileSource,
): ConversationProfileState {
	if (mode === profile.mode) return profile;
	if (currentSource.id !== profile.source.id) throw new Error("Unrelated profile source");
	const current = rebaseConversationProfile(profile, currentSource);
	return { ...current, mode, source: currentSource, conflicts: [] };
}

export const agentPresetFileSchema = "pakka.agent-preset.v1";
export const maxAgentPresets = 64;
export type PortableProfileValues = Omit<ProfileValues, "cwd"> & { readonly cwd?: string | null };
export interface PortableAgentPreset {
	readonly name: string;
	readonly description: string;
	readonly values: PortableProfileValues;
}
export interface AgentPresetFile {
	readonly schema: typeof agentPresetFileSchema;
	readonly presets: readonly PortableAgentPreset[];
}

export interface AgentPreset extends ProfileSource {
	readonly name: string;
	readonly description: string;
	readonly fromFork: boolean;
}

function shape(
	value: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): asserts value is Record<string, unknown> {
	if (
		!isRecord(value) ||
		required.some((key) => !Object.hasOwn(value, key)) ||
		Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))
	)
		throw new Error("Invalid profile fields");
}

const singleLine = (value: unknown, max: number): value is string =>
	typeof value === "string" &&
	value.length <= max &&
	value.trim() === value &&
	!/[\x00-\x1f\x7f]/.test(value);
const multiline = (value: unknown, max: number): value is string =>
	typeof value === "string" && value.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const revision = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const capabilityList = (value: unknown): value is readonly string[] | null =>
	value === null ||
	(Array.isArray(value) &&
		value.length <= 64 &&
		value.every(identity) &&
		new Set(value).size === value.length);

export function decodeProfileValues(value: unknown): ProfileValues {
	shape(value, profileFields);
	const { model, thinkingLevel, cwd, instructions, plugins, skills } = value;
	const thinking = thinkingLevels.find((level) => level === thinkingLevel);
	if (
		!singleLine(model, 256) ||
		(thinkingLevel !== null && !thinking) ||
		(cwd !== null && (!singleLine(cwd, 8192) || !cwd)) ||
		!multiline(instructions, 8192) ||
		!capabilityList(plugins) ||
		!capabilityList(skills)
	)
		throw new Error("Invalid profile configuration");
	return frozen({
		model,
		thinkingLevel: thinking ?? null,
		cwd,
		instructions,
		plugins: plugins && [...plugins],
		skills: skills && [...skills],
	});
}

export function decodeProfileSource(value: unknown): ProfileSource {
	shape(value, ["id", "revision", "values"]);
	if (!identity(value.id) || !revision(value.revision)) throw new Error("Invalid profile source");
	return frozen({ id: value.id, revision: value.revision, values: decodeProfileValues(value.values) });
}

export function decodeConversationProfileState(value: unknown): ConversationProfileState {
	shape(value, ["mode", "source", "desired", "conflicts"]);
	const source = decodeProfileSource(value.source);
	const desired = decodeProfileValues(value.desired);
	if (
		(value.mode !== "append" && value.mode !== "fork") ||
		!Array.isArray(value.conflicts) ||
		value.conflicts.length > profileFields.length ||
		(value.mode === "fork" && value.conflicts.length)
	)
		throw new Error("Invalid Conversation profile mode or conflicts");
	const overrides = profileOverrides(source.values, desired);
	const conflicts = value.conflicts.map((item: unknown): ProfileConflict => {
		shape(item, ["field", "fromRevision"]);
		const field = overrides.find((field) => field === item.field);
		if (!field || !revision(item.fromRevision) || item.fromRevision >= source.revision)
			throw new Error("Invalid profile conflict");
		return { field, fromRevision: item.fromRevision };
	});
	if (new Set(conflicts.map(({ field }) => field)).size !== conflicts.length)
		throw new Error("Duplicate profile conflict");
	return frozen({ source, desired, mode: value.mode, conflicts });
}

function decodePresetLabel(name: unknown, description: unknown): { name: string; description: string } {
	if (!singleLine(name, 96) || !name || !multiline(description, 512))
		throw new Error("Invalid Agent Preset name or description");
	return { name, description };
}

export function decodeAgentPreset(value: unknown): AgentPreset {
	shape(value, ["id", "revision", "name", "description", "values", "fromFork"]);
	if (typeof value.fromFork !== "boolean") throw new Error("Invalid Agent Preset origin");
	const { id, revision, name, description, values, fromFork } = value;
	return frozen({
		...decodeProfileSource({ id, revision, values }),
		...decodePresetLabel(name, description),
		fromFork,
	});
}

export interface PresetRow extends AgentPreset {
	readonly references: number;
}

export type PresetEdit =
	| {
			readonly kind: "create";
			readonly id: string;
			readonly name: string;
			readonly description: string;
			readonly values: ProfileValues;
	  }
	| {
			readonly kind: "update";
			readonly id: string;
			readonly expectedRevision: number;
			readonly name: string;
			readonly description: string;
			readonly values: ProfileValues;
	  }
	| { readonly kind: "delete"; readonly id: string; readonly expectedRevision: number }
	| {
			readonly kind: "promote";
			readonly id: string;
			readonly name: string;
			readonly description: string;
			readonly target: AgentRef;
	  };

export interface PresetChange {
	readonly requestId: string;
	readonly edits: readonly PresetEdit[];
}

export type ProfileIssue = {
	readonly field: ProfileField;
	readonly code:
		| "unavailable-plugin"
		| "unavailable-skill"
		| "incompatible-model"
		| "incompatible-directory"
		| "incompatible-thinking";
	readonly values: readonly string[];
	readonly blocking: boolean;
};

export interface ConversationProfileView {
	readonly target: AgentRef;
	readonly canConfigure: boolean;
	readonly profile: ConversationProfileState;
	readonly effective: ProfileValues;
	readonly latestSource: ProfileSource | null;
	readonly sourceDeleted: boolean;
	readonly issues: readonly ProfileIssue[];
	readonly plugins: readonly { readonly id: string; readonly available: boolean }[];
	readonly skills: readonly string[];
}

export interface ProfileChange {
	readonly requestId: string;
	readonly target: AgentRef;
	readonly profile: ConversationProfileState;
}

export function decodeProfileChange(value: unknown): ProfileChange {
	shape(value, ["requestId", "target", "profile"]);
	if (!identity(value.requestId)) throw new Error("Invalid Profile request");
	return frozen({
		requestId: value.requestId,
		target: decodeTarget(value.target),
		profile: decodeConversationProfileState(value.profile),
	});
}

export interface ProfileReceipt {
	readonly actorId: string;
	readonly original: ProfileChange;
	readonly ref: AgentRef;
	readonly at: number;
}

export function checkProfileReceipt(value: unknown): void {
	shape(value, ["actorId", "original", "ref", "at"]);
	const original = decodeProfileChange(value.original),
		ref = decodeTarget(value.ref);
	if (
		!identity(value.actorId) ||
		typeof value.at !== "number" ||
		!Number.isSafeInteger(value.at) ||
		value.at < 0 ||
		ref.key !== original.target.key ||
		ref.sessionId !== original.target.sessionId ||
		ref.conversationId !== original.target.conversationId ||
		ref.profile !== original.target.profile ||
		ref.incarnation === original.target.incarnation
	)
		throw new Error("Wrong Profile receipt binding");
}

export interface PresetCatalog {
	readonly canManage: boolean;
	readonly presets: readonly PresetRow[];
}

export function presetIntent(value: unknown): string {
	return JSON.stringify(value, (_key, item: unknown) =>
		isRecord(item)
			? Object.fromEntries(
					Object.keys(item)
						.sort()
						.map((key) => [key, item[key]]),
				)
			: item,
	);
}

export function decodePresetChange(value: unknown): PresetChange {
	shape(value, ["requestId", "edits"]);
	if (
		!identity(value.requestId) ||
		!Array.isArray(value.edits) ||
		!value.edits.length ||
		value.edits.length > maxAgentPresets
	)
		throw new Error("Invalid Agent Preset change");
	const ids = new Set<string>();
	const edits = value.edits.map((item: unknown): PresetEdit => {
		if (!isRecord(item) || !identity(item.id) || ids.has(item.id))
			throw new Error("Invalid Agent Preset edit identity");
		const { kind, id } = item;
		ids.add(id);
		if (kind === "delete" || kind === "update") {
			shape(
				item,
				kind === "delete"
					? ["kind", "id", "expectedRevision"]
					: ["kind", "id", "expectedRevision", "name", "description", "values"],
			);
			if (!revision(item.expectedRevision)) throw new Error("Invalid expected Preset revision");
			if (kind === "delete") return { kind, id, expectedRevision: item.expectedRevision };
			return {
				kind,
				id,
				expectedRevision: item.expectedRevision,
				...decodePresetLabel(item.name, item.description),
				values: decodeProfileValues(item.values),
			};
		}
		if (kind === "create") {
			shape(item, ["kind", "id", "name", "description", "values"]);
			return {
				kind,
				id,
				...decodePresetLabel(item.name, item.description),
				values: decodeProfileValues(item.values),
			};
		}
		if (kind === "promote") {
			shape(item, ["kind", "id", "name", "description", "target"]);
			return {
				kind,
				id,
				...decodePresetLabel(item.name, item.description),
				target: decodeTarget(item.target),
			};
		}
		throw new Error("Invalid Agent Preset edit");
	});
	return frozen({ requestId: value.requestId, edits });
}

export function checkPresetCatalog(value: unknown): void {
	shape(value, ["canManage", "presets"]);
	if (
		typeof value.canManage !== "boolean" ||
		!Array.isArray(value.presets) ||
		value.presets.length > maxAgentPresets
	)
		throw new Error("Invalid Agent Preset catalog");
	const ids = new Set<string>();
	for (const row of value.presets) {
		shape(row, ["id", "revision", "values", "name", "description", "fromFork", "references"]);
		const { references, ...preset } = row;
		const checked = decodeAgentPreset(preset);
		if (
			typeof references !== "number" ||
			!Number.isSafeInteger(references) ||
			references < 0 ||
			ids.has(checked.id)
		)
			throw new Error("Invalid Agent Preset references");
		ids.add(checked.id);
	}
}

export function checkConversationProfileView(value: unknown): void {
	shape(value, [
		"target",
		"canConfigure",
		"profile",
		"effective",
		"latestSource",
		"sourceDeleted",
		"issues",
		"plugins",
		"skills",
	]);
	decodeTarget(value.target);
	const profile = decodeConversationProfileState(value.profile);
	decodeProfileValues(value.effective);
	if (value.latestSource !== null) {
		const latest = decodeProfileSource(value.latestSource);
		if (latest.id !== profile.source.id || latest.revision < profile.source.revision || value.sourceDeleted)
			throw new Error("Invalid latest Profile source");
	}
	if (
		typeof value.canConfigure !== "boolean" ||
		typeof value.sourceDeleted !== "boolean" ||
		!Array.isArray(value.issues) ||
		value.issues.length > 8 ||
		!Array.isArray(value.plugins) ||
		value.plugins.length > 64 ||
		!Array.isArray(value.skills) ||
		!capabilityList(value.skills)
	)
		throw new Error("Invalid Conversation Profile view");
	for (const choice of value.plugins) {
		shape(choice, ["id", "available"]);
		if (!identity(choice.id) || typeof choice.available !== "boolean")
			throw new Error("Invalid Profile plugin");
	}
	for (const issue of value.issues) {
		shape(issue, ["field", "code", "values", "blocking"]);
		if (
			!profileFields.some((field) => issue.field === field) ||
			![
				"unavailable-plugin",
				"unavailable-skill",
				"incompatible-model",
				"incompatible-directory",
				"incompatible-thinking",
			].some((code) => code === issue.code) ||
			typeof issue.blocking !== "boolean" ||
			!Array.isArray(issue.values) ||
			issue.values.length > 64 ||
			!issue.values.every((item) => singleLine(item, 8192))
		)
			throw new Error("Invalid Profile compatibility issue");
	}
}

export function decodePresetFile(value: unknown): AgentPresetFile {
	shape(value, ["schema", "presets"]);
	if (
		value.schema !== agentPresetFileSchema ||
		!Array.isArray(value.presets) ||
		!value.presets.length ||
		value.presets.length > maxAgentPresets
	)
		throw new Error("Invalid Agent Preset file");
	const presets = value.presets.map((row: unknown): PortableAgentPreset => {
		shape(row, ["name", "description", "values"]);
		const label = decodePresetLabel(row.name, row.description);
		shape(
			row.values,
			profileFields.filter((field) => field !== "cwd"),
			["cwd"],
		);
		const { cwd, ...rest } = decodeProfileValues({ cwd: null, ...row.values });
		return { ...label, values: Object.hasOwn(row.values, "cwd") ? { ...rest, cwd } : rest };
	});
	return frozen({ schema: agentPresetFileSchema, presets });
}
