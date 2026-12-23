import type { ConversationProfileWrite } from "./types.ts";

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

function ids(value: unknown): boolean {
	return (
		value === null ||
		(Array.isArray(value) &&
			value.length <= 64 &&
			new Set(value).size === value.length &&
			value.every((id) => typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(id)))
	);
}

/** This validates the durable SDK input independently of the public HTTP decoder. */
export function validProfileWrite(raw: ConversationProfileWrite): boolean {
	if (!object(raw) || Object.keys(raw).sort().join(",") !== "metadata,values" || !object(raw.metadata))
		return false;
	const values = raw.values;
	return (
		object(values) &&
		Object.keys(values).sort().join(",") === "cwd,instructions,model,plugins,skills,thinkingLevel" &&
		typeof values.model === "string" &&
		values.model.length <= 256 &&
		(values.thinkingLevel === null ||
			["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(values.thinkingLevel)) &&
		(values.cwd === null ||
			(typeof values.cwd === "string" && values.cwd.length > 0 && values.cwd.length <= 8192)) &&
		typeof values.instructions === "string" &&
		values.instructions.length <= 8192 &&
		!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(values.instructions) &&
		ids(values.plugins) &&
		ids(values.skills) &&
		JSON.stringify(raw.metadata).length <= 32768
	);
}

export const profileExtensionName = (profile: string) =>
	profile === "default" ? "pakka-core-extension" : "pakka-profile-" + profile;
export const profileBaseName = (profile: string) => `pakka-composed-profile-${profile}`;
export const profileFacetName = (facet: string) => `pakka-composed-facet-${facet}`;
