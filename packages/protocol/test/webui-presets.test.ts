import assert from "node:assert/strict";
import { test } from "node:test";
import {
	decodePresetFile,
	rebaseConversationProfile,
	resolveProfileConflict,
	setConversationProfileMode,
	type ProfileSource,
} from "../src/webui-presets.ts";

const source: ProfileSource = {
	id: "team",
	revision: 3,
	values: {
		model: "provider/model",
		thinkingLevel: "low",
		cwd: "/work",
		instructions: "Use the shared guide.",
		plugins: ["memo"],
		skills: ["release"],
	},
};

test("an append profile inherits clean fields and preserves overlapping edits across revisions", () => {
	const desired = { ...source.values, thinkingLevel: "high" as const, skills: [] };
	const profile = { source, desired, mode: "append" as const, conflicts: [] };
	const updated = {
		...source,
		revision: 4,
		values: { ...source.values, thinkingLevel: "medium" as const, plugins: ["memo", "review"] },
	};
	const current = rebaseConversationProfile(profile, updated);
	assert.deepEqual(current.desired, { ...desired, plugins: ["memo", "review"] });
	assert.deepEqual(current.conflicts, [{ field: "thinkingLevel", fromRevision: 3 }]);
	const later = rebaseConversationProfile(current, {
		...updated,
		revision: 5,
		values: { ...updated.values, instructions: "Prefer the latest guide." },
	});
	assert.equal(later.desired.instructions, "Prefer the latest guide.");
	assert.deepEqual(later.conflicts, current.conflicts);
	assert.deepEqual(resolveProfileConflict(later, "thinkingLevel", "local").conflicts, []);
	assert.equal(resolveProfileConflict(later, "thinkingLevel", "source").desired.thinkingLevel, "medium");
});

test("a fork freezes the current values and folds back into local overrides against the latest source", () => {
	const profile = {
		source,
		desired: { ...source.values, plugins: [] },
		mode: "append" as const,
		conflicts: [],
	};
	const fork = setConversationProfileMode(profile, "fork", source);
	const updated = { ...source, revision: 4, values: { ...source.values, instructions: "New guide." } };
	assert.deepEqual(rebaseConversationProfile(fork, updated), fork);
	const appended = setConversationProfileMode(fork, "append", updated);
	assert.equal(appended.source.revision, 4);
	assert.deepEqual(appended.desired, profile.desired);
	assert.deepEqual(appended.conflicts, []);
});

test("portable JSON supports omitted cwd and refuses unknown capabilities or embedded settings fields", () => {
	const { cwd: _cwd, ...values } = source.values;
	const file = {
		schema: "pakka.agent-preset.v1",
		presets: [{ name: "Team", description: "Shared", values }],
	};
	assert.equal(decodePresetFile(file).presets[0]?.values.cwd, undefined);
	assert.throws(() => decodePresetFile({ ...file, schema: "unknown" }));
	assert.throws(() => decodePresetFile({ ...file, presets: [{ ...file.presets[0], apiKey: "unexpected" }] }));
	assert.throws(() =>
		decodePresetFile({
			...file,
			presets: [{ ...file.presets[0], values: { ...values, plugins: ["memo", "memo"] } }],
		}),
	);
});
