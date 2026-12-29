import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	migrateRuntimeProfiles,
	readStoredRuntimeMetadata,
	type RuntimeOptions,
	type RuntimeProfileMigrationResult,
} from "@pakka/agent";
import { productBootstrap, childRuntimeOptions } from "./bootstrap.ts";
import { maintenanceProduct } from "./launcher.ts";
import { decodeSessionRegistrations, legacyDirectoryIdentity } from "./sessions.ts";
import { assertPlainPath } from "./private-files.ts";
import type { MaintenanceTarget } from "./maintenance-gate.ts";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Approval = RuntimeProfileMigrationResult["targetApproval"];

// The maintenance report can cross a process boundary. Never echo credential-bearing URLs or prompts.
function describe(value: Approval | null): Record<string, unknown> | null {
	if (!value) return null;
	return {
		roots: value.effectiveCwdRoots,
		explicitRoots: value.explicitCwdRoots,
		profiles: Object.entries(value.profiles).map(([id, p]) => {
			const access = p.modelAccess;
			return {
				id,
				cwd: p.cwd,
				executionFingerprint: p.executionFingerprint,
				modelAccess:
					access.mode === "native-v1"
						? { mode: access.mode }
						: {
								mode: access.mode,
								model: access.model,
								origin: new URL(access.endpoint).origin,
								endpointDigest: digest(access.endpoint),
							},
				tools: p.tools,
				agentFacets: p.agentFacets,
				contextSources: p.contextSources,
				codemode: p.codemode,
				inferenceDigest: digest(p.inference),
			};
		}),
	};
}
function summary(plan: RuntimeProfileMigrationResult) {
	const { sessionId, reopen, pendingTasks, queuedInputs, pendingRecords, legacyUnprovable } = plan;
	return {
		sessionId,
		reopen,
		pendingTasks,
		queuedInputs,
		pendingRecords,
		legacyUnprovable,
		changes: plan.changes.map(({ profile, kind, inUse }) => ({ profile, kind, inUse })),
		blockedConversations: plan.blockedConversations.map(({ conversationId, profile, reason }) => ({
			conversationId,
			profile,
			reason,
		})),
		...(reopen === "compatible"
			? {}
			: { previous: describe(plan.currentApproval), proposed: describe(plan.targetApproval) }),
	};
}

/** Candidate-owned assembly. No caller-provided bootstrap, extension host, model warmup or task recovery. */
export async function productProfiles(
	home: string,
	target: MaintenanceTarget,
	releaseId: string | null,
	approve?: string,
) {
	const product = await maintenanceProduct(home);
	try {
		const { runtime } = product,
			bootstrap = productBootstrap(product);
		if (
			runtime.dataDir !== target.dataDir ||
			(runtime.reopenSessionFile !== undefined && runtime.reopenSessionFile !== target.sessionFile) ||
			(runtime.reservedSessionId !== undefined && runtime.reservedSessionId !== target.sessionId)
		)
			throw Error(
				"Saved configuration does not target the original Session; restore launch.json and the original configuration",
			);
		const control = await readStoredRuntimeMetadata({
			storageDir: dirname(target.sessionFile),
			expectedSessionId: target.sessionId,
			stores: [
				{ namespace: "pocket.bootstrap", maxBytes: 65536 },
				{ namespace: "pocket.sessions", maxBytes: 65536 },
			],
		});
		const saved = control.stores["pocket.bootstrap"],
			registry = control.stores["pocket.sessions"];
		bootstrap.ownerId(saved.data, control.conversationIds);
		const rows = decodeSessionRegistrations(registry.data, registry.version);
		if (rows.some((row) => row.id === target.sessionId || row.status !== "ready"))
			throw Error(
				"Managed Session registration is unconfirmed or aliases the controller; reconcile it before upgrading",
			);
		const entries: {
			options: { storageDir: string; expectedSessionId: string; runtime: RuntimeOptions };
			plan: RuntimeProfileMigrationResult;
			directoryIdentity?: "unverified";
		}[] = [];
		async function inspect(id: string, options: RuntimeOptions) {
			const storageDir = join(target.dataDir, "sessions", id);
			await assertPlainPath(join(storageDir, "main.sqlite"));
			const input = { storageDir, expectedSessionId: id, runtime: options };
			try {
				const entry: (typeof entries)[number] = { options: input, plan: await migrateRuntimeProfiles(input) };
				entries.push(entry);
				return entry;
			} catch {
				throw Error(
					"Session " +
						id +
						" 无法核对原身份、工作目录、执行配置或已用 Profile。请恢复原配置和目录后重新预检。",
				);
			}
		}
		await inspect(target.sessionId, runtime);
		// Match Runtime.directoryRoots(profiles): fixed roots take precedence, legacy rows use the product ceiling.
		const descriptor = entries[0].plan.targetApproval;
		const roots = descriptor.explicitCwdRoots ?? [
			...new Set(
				Object.entries(descriptor.profiles)
					.filter(([id]) => bootstrap.profiles.includes(id))
					.map(([, p]) => realpathSync(p.cwd)),
			),
		];
		for (const row of rows) {
			const child = await childRuntimeOptions(row.bootstrap?.cwd ?? row.cwd, row.bootstrap?.cwdRoots, roots);
			const entry = await inspect(row.id, {
				...runtime,
				...child,
				reservedSessionId: row.id,
				reopenSessionFile: join(target.dataDir, "sessions", row.id, "main.sqlite"),
			});
			if (!row.bootstrap) {
				const { targetApproval, current, target } = entry.plan;
				const identity = await legacyDirectoryIdentity(
					row.cwd,
					resolve(targetApproval.profiles.default!.cwd),
					targetApproval.effectiveCwdRoots,
					roots,
				);
				// A new grant cannot provide evidence of a formerly unrecorded external directory.
				if (!identity || (!identity.pin && current["@cwdRoots"] !== target["@cwdRoots"]))
					entry.directoryIdentity = "unverified";
			}
		}
		const sessions = entries.map((e) =>
			e.directoryIdentity
				? { ...summary(e.plan), reopen: "blocked" as const, directoryIdentity: e.directoryIdentity }
				: summary(e.plan),
		);
		const needed = entries.filter((e) => e.plan.reopen === "approval-required");
		const blocked = sessions.some(
			(s) =>
				s.reopen === "blocked" ||
				(needed.length > 0 && s.pendingTasks + s.queuedInputs + s.pendingRecords > 0),
		);
		const status = blocked ? "blocked" : needed.length ? "approval-required" : "compatible";
		const binding = digest({
			protocol: 1,
			releaseId,
			target,
			bootstrap: saved,
			registry,
			approvals: entries.map(({ plan }, i) => [plan.sessionId, plan.digest, sessions[i].reopen]),
		});
		if (approve !== undefined) {
			if (status !== "approval-required" || !releaseId || approve !== binding)
				throw Error("Approval changed; repeat the candidate preflight");
			for (const { plan, options } of needed) {
				await migrateRuntimeProfiles({ ...options, confirmDigest: plan.digest });
			}
		}
		return { reopenProtocol: 1, sessionId: target.sessionId, releaseId, status, sessions, binding };
	} finally {
		await product.modelConfiguration?.close();
	}
}
