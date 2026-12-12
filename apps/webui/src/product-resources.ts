import type { SettingsManager } from "@earendil-works/pi-coding-agent";
import type { RuntimeContextSource } from "@pakka/agent";

/** Data-only view: disabling extensions alone would still let Pi resolve and install packages. */
function resourceSettings(settings: ReturnType<SettingsManager["getGlobalSettings"]>): string {
	return JSON.stringify({ skills: settings.skills ?? [], prompts: settings.prompts ?? [] });
}

/** Native discovery on snapshot fill or skill listing; Runtime owns explicit snapshot refresh. */
export function localResources(agentDir: string): RuntimeContextSource {
	async function load(cwd: string) {
		const { DefaultResourceLoader, SettingsManager } = await import("@earendil-works/pi-coding-agent");
		const native = SettingsManager.create(cwd, agentDir, { projectTrusted: true });
		if (native.drainErrors().length) throw new Error("Local resource settings are unavailable");
		const global = resourceSettings(native.getGlobalSettings());
		const project = resourceSettings(native.getProjectSettings());
		const settings = SettingsManager.fromStorage(
			{
				withLock(scope, fn) {
					const current = scope === "global" ? global : project;
					const next = fn(current);
					if (next !== undefined && next !== current)
						throw new Error("Local resource settings are read-only");
				},
			},
			{ projectTrusted: true },
		);
		const loader = new DefaultResourceLoader({
			cwd,
			agentDir,
			settingsManager: settings,
			noExtensions: true,
			noThemes: true,
		});
		await loader.reload();
		return loader;
	}
	return {
		id: "pakka.local-resources",
		placement: "durable-prefix",
		refresh: "explicit",
		version: 1,
		profiles: ["default", "read-only"],
		async skillIds(cwd) {
			const loader = await load(cwd);
			return loader
				.getSkills()
				.skills.map((skill) => skill.name)
				.filter(
					(id) =>
						/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(id) &&
						!["constructor", "prototype", "__proto__"].includes(id),
				);
		},
		async render({ cwd, signal, skills: selected }) {
			signal?.throwIfAborted();
			const { formatSkillsForPrompt } = await import("@earendil-works/pi-coding-agent");
			signal?.throwIfAborted();
			const loader = await load(cwd);
			signal?.throwIfAborted();
			const skills = loader.getSkills();
			const prompts = loader.getPrompts();
			const parts = [
				...loader
					.getAgentsFiles()
					.agentsFiles.map((file) => `# Local instructions: ${file.path}\n${file.content}`),
				loader.getSystemPrompt(),
				...loader.getAppendSystemPrompt(),
				formatSkillsForPrompt(
					selected ? skills.skills.filter((skill) => selected.includes(skill.name)) : skills.skills,
				),
				...(prompts.prompts.length
					? [
							"# Local prompt templates\nRead a selected template with the read tool when relevant. Templates are not executed or automatically expanded by Pakka.",
							...prompts.prompts.map(
								(prompt) => `- ${prompt.name}: ${prompt.description}\n  File: ${prompt.filePath}`,
							),
						]
					: []),
				...([...skills.diagnostics, ...prompts.diagnostics].length
					? [
							"# Local resource diagnostics",
							...[...skills.diagnostics, ...prompts.diagnostics]
								.slice(0, 16)
								.map((issue) => `- ${issue.type}: ${issue.message}${issue.path ? ` (${issue.path})` : ""}`),
						]
					: []),
			];
			// This is an immutable data snapshot for one generation, not a permission grant.
			// Runtime separately rechecks the original Conversation, cwd and request authority at dispatch.
			return { text: parts.filter(Boolean).join("\n\n") || null, check: () => {} };
		},
	};
}
