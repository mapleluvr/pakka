import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai";
import { createRuntime, ModelCatalogUnavailableError, type ModelCatalogReadiness } from "@pakka/agent";
import {
	createPocketPeople,
	createPocketWorkspace,
	PocketConfigurationRefused,
	PocketModelNotAllowedError,
} from "@pakka/server/pocket";
import { POCKET_VERSION } from "@pakka/protocol/pocket";
import { WEBUI_SERVICE_API, WEBUI_SERVICE_PATH } from "@pakka/protocol/webui";
import { startPocket } from "../src/bootstrap.ts";
import { createLocalProduct } from "../dist/product-runtime.js";
import { isolated, configuration } from "./product-model-fixture.ts";

async function loginHttp(
	origin: string,
	token: string,
	people: Awaited<ReturnType<typeof startPocket>>["people"],
	serverId: string,
) {
	const signedIn = await fetch(origin + "/pocket/exchange", {
		method: "POST",
		headers: { Origin: origin, "Content-Type": "application/json" },
		body: JSON.stringify({ kind: "session", token }),
	});
	assert.equal(signedIn.status, 200);
	const cookies = signedIn.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0])
		.join("; ");
	const csrf = /pakka_csrf=([^;]+)/.exec(cookies)![1]!;
	const sessionToken = /pakka_pocket=([^;]+)/.exec(cookies)![1]!;
	const actor = await people.authenticate(sessionToken);
	const personId = people.current(actor).id;
	return {
		actor,
		token: sessionToken,
		async rpc(command: object, requestId = crypto.randomUUID()) {
			const response = await fetch(origin + "/pocket/rpc", {
				method: "POST",
				headers: {
					Origin: origin,
					Cookie: cookies,
					"X-Pakka-CSRF": csrf,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ version: POCKET_VERSION, requestId, command }),
			});
			return { status: response.status, body: (await response.json()) as Record<string, unknown> };
		},
		async service(command: object, requestId = crypto.randomUUID()) {
			const response = await fetch(origin + WEBUI_SERVICE_PATH, {
				method: "POST",
				headers: {
					Origin: origin,
					Cookie: cookies,
					"X-Pakka-CSRF": csrf,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					api: WEBUI_SERVICE_API,
					requestId,
					binding: { serverId, personId },
					command,
				}),
			});
			return { status: response.status, body: (await response.json()) as Record<string, unknown> };
		},
	};
}

test("Deferred models: management entry stays ready while cold create, configure, inherit, fork and defaults prepare models first", async () => {
	const p = await isolated();
	let firstOptions: Awaited<ReturnType<typeof createLocalProduct>> | undefined;
	let firstApp: Awaited<ReturnType<typeof startPocket>> | undefined;
	let secondOptions: Awaited<ReturnType<typeof createLocalProduct>> | undefined;
	let secondApp: Awaited<ReturnType<typeof startPocket>> | undefined;
	try {
		await configuration(p.agentDir, p.f.endpoint);
		firstOptions = await createLocalProduct({
			cwd: p.f.cwd,
			dataDir: p.f.dataDir,
			agentDir: p.agentDir,
			deferModels: true,
		});
		firstApp = await startPocket(firstOptions);
		assert.equal(firstApp.runtime.modelCatalogReadiness(), "preparing");
		assert.ok(firstApp.initialOwner);
		let ownerToken = firstApp.initialOwner.token;
		const owner = await loginHttp(firstApp.http.origin, ownerToken, firstApp.people, firstApp.http.serverId);
		ownerToken = owner.token;
		const client = firstApp.workspace.bind(owner.actor);

		// Management entry and non-model operations stay ready without forcing model load.
		assert.equal((await owner.rpc({ op: "list" })).status, 200);
		assert.equal(firstApp.runtime.modelCatalogReadiness(), "preparing");

		// Unauthorized caller is denied immediately without triggering model preparation.
		const invite = await firstApp.people.invite(owner.actor, {
			requestId: "viewer-invite",
			role: "viewer",
			resources: "*",
			ttlMs: 60000,
		});
		const viewerSession = await firstApp.people.redeem(invite.token!, "Viewer");
		const viewerActor = await firstApp.people.authenticate(viewerSession.token);
		const viewerClient = firstApp.workspace.bind(viewerActor);
		await assert.rejects(
			viewerClient.create({
				requestId: "viewer-cold-create",
				name: "Denied",
				profile: "default",
				configuration: { model: "alpha/reasoner" },
			}),
			/WebUI (?:workspace )?authority denied/,
		);
		assert.equal(
			firstApp.runtime.modelCatalogReadiness(),
			"preparing",
			"unauthorized callers must not trigger deferred model preparation",
		);

		// Cold create with explicit model prepares the catalog and succeeds.
		const created = await client.create({
			requestId: "cold-create-explicit",
			name: "Cold Explicit",
			profile: "default",
			configuration: { model: "alpha/reasoner" },
		});
		assert.equal(firstApp.runtime.modelCatalogReadiness(), "ready");
		assert.equal((await client.configuration(created)).current.model, "alpha/reasoner");

		// Save personal model defaults (beta/model-001) and configure created conversation to beta/model-001.
		const savedDefault = await owner.service({
			op: "model-defaults.write",
			change: {
				requestId: "save-personal-default",
				expectedVersion: 0,
				model: { provider: "beta", id: "model-001" },
				thinkingLevel: "low",
			},
		});
		assert.equal(savedDefault.status, 200);

		const configured = await client.configureAgent(created, { model: "beta/model-001" });
		assert.equal((await client.configuration(configured)).current.model, "beta/model-001");

		const sessionFile = firstApp.runtime.view().sessionFile;
		await firstApp.close();
		firstApp = undefined;
		await firstOptions.modelConfiguration?.close();
		firstOptions = undefined;

		// Reopen cold with deferModels: true and test cold inheritance, cold personal defaults, and cold changeConfiguration.
		secondOptions = await createLocalProduct({
			cwd: p.f.cwd,
			dataDir: p.f.dataDir,
			agentDir: p.agentDir,
			deferModels: true,
		});
		secondApp = await startPocket({
			...secondOptions,
			runtime: { ...secondOptions.runtime, reopenSessionFile: sessionFile },
		});
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "preparing");
		const owner2 = await loginHttp(
			secondApp.http.origin,
			ownerToken,
			secondApp.people,
			secondApp.http.serverId,
		);
		ownerToken = owner2.token;
		const client2 = secondApp.workspace.bind(owner2.actor);

		// Cold cwd-only change does not force model loading.
		const cwdChanged = await client2.configureAgent(configured, { cwd: p.f.cwd });
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "preparing");

		// Cold inheritance of beta/model-001 prepares models and succeeds.
		const inherited = await client2.create({
			requestId: "cold-inherit",
			name: "Cold Inherited",
			profile: "default",
			inherit: cwdChanged,
		});
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "ready");
		assert.equal((await client2.configuration(inherited)).current.model, "beta/model-001");

		// Cold creationDefaults path (reopen once more to test truly cold defaults).
		await secondApp.close();
		secondApp = undefined;
		await secondOptions.modelConfiguration?.close();
		secondOptions = undefined;

		secondOptions = await createLocalProduct({
			cwd: p.f.cwd,
			dataDir: p.f.dataDir,
			agentDir: p.agentDir,
			deferModels: true,
		});
		secondApp = await startPocket({
			...secondOptions,
			runtime: { ...secondOptions.runtime, reopenSessionFile: sessionFile },
		});
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "preparing");
		const owner3 = await loginHttp(
			secondApp.http.origin,
			ownerToken,
			secondApp.people,
			secondApp.http.serverId,
		);
		ownerToken = owner3.token;
		const client3 = secondApp.workspace.bind(owner3.actor);

		// Cold create relying on saved personal creationDefaults prepares models and succeeds.
		const fromDefaults = await client3.create({
			requestId: "cold-personal-defaults",
			name: "Cold Defaults",
			profile: "default",
		});
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "ready");
		assert.equal((await client3.configuration(fromDefaults)).current.model, "beta/model-001");

		// Cold changeConfiguration via WebUI service (reopen once more to verify cold path).
		await secondApp.close();
		secondApp = undefined;
		await secondOptions.modelConfiguration?.close();
		secondOptions = undefined;

		secondOptions = await createLocalProduct({
			cwd: p.f.cwd,
			dataDir: p.f.dataDir,
			agentDir: p.agentDir,
			deferModels: true,
		});
		secondApp = await startPocket({
			...secondOptions,
			runtime: { ...secondOptions.runtime, reopenSessionFile: sessionFile },
		});
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "preparing");
		const owner4 = await loginHttp(
			secondApp.http.origin,
			ownerToken,
			secondApp.people,
			secondApp.http.serverId,
		);
		const changed = await owner4.service({
			op: "conversation-configuration.write",
			change: {
				requestId: "cold-config-write",
				target: fromDefaults,
				selection: { kind: "agent", change: { model: "alpha/reasoner" } },
			},
		});
		assert.equal(changed.status, 200, JSON.stringify(changed.body));
		assert.equal(secondApp.runtime.modelCatalogReadiness(), "ready");
		assert.equal(p.f.requests.length, 0);
	} finally {
		await secondApp?.close();
		await secondOptions?.modelConfiguration?.close();
		await firstApp?.close();
		await firstOptions?.modelConfiguration?.close();
		await p.f.close();
	}
});

test("Deferred models: distinguishes load failure (redacted + recoverable), healthy empty catalog, missing model and permission denial", async () => {
	const p = await isolated();
	let options: Awaited<ReturnType<typeof createLocalProduct>> | undefined;
	let app: Awaited<ReturnType<typeof startPocket>> | undefined;
	try {
		// Write malformed models.json with a secret marker that must never be disclosed.
		await writeFile(join(p.agentDir, "models.json"), '{"providers":{"secret-marker-never-display":');
		options = await createLocalProduct({
			cwd: p.f.cwd,
			dataDir: p.f.dataDir,
			agentDir: p.agentDir,
			deferModels: true,
		});
		app = await startPocket({ ...options, initial: [{ name: "Initial", profile: "default" }] });
		assert.equal(app.runtime.modelCatalogReadiness(), "preparing");
		assert.ok(app.initialOwner);
		const owner = await loginHttp(app.http.origin, app.initialOwner.token, app.people, app.http.serverId);
		const client = app.workspace.bind(owner.actor);
		const initialRef = (await client.list())[0]!;

		// 1. Load failure is classified as unavailable (503, outcome: denied), never FORBIDDEN, never leaking config text.
		await assert.rejects(
			client.create({
				requestId: "broken-catalog-create",
				name: "Broken",
				profile: "default",
				configuration: { model: "alpha/reasoner" },
			}),
			(err: unknown) => err instanceof ModelCatalogUnavailableError,
		);
		assert.equal(app.runtime.modelCatalogReadiness(), "unavailable");

		const httpCreate = await owner.rpc({
			op: "create",
			requestId: "broken-catalog-http",
			name: "Broken HTTP",
			profile: "default",
			configuration: { model: "alpha/reasoner" },
		});
		assert.equal(httpCreate.status, 503);
		assert.deepEqual(httpCreate.body.error, {
			code: "UNKNOWN",
			outcome: "denied",
			message: "WebUI request refused",
		});
		assert.doesNotMatch(JSON.stringify(httpCreate.body), /secret-marker-never-display/);

		const httpConfig = await owner.service({
			op: "conversation-configuration.write",
			change: {
				requestId: "broken-catalog-config",
				target: initialRef,
				selection: { kind: "agent", change: { model: "alpha/reasoner" } },
			},
		});
		assert.equal(httpConfig.status, 503);
		assert.deepEqual(httpConfig.body.error, {
			code: "UNKNOWN",
			outcome: "denied",
			message: "WebUI request refused",
		});
		assert.doesNotMatch(JSON.stringify(httpConfig.body), /secret-marker-never-display/);

		// 2. Recovery: fix models.json and refresh -> readiness transitions back to "ready".
		await configuration(p.agentDir, p.f.endpoint);
		const control = options.modelConfiguration!.bind({ id: "owner", check: () => {} });
		await control.refresh();
		assert.equal(app.runtime.modelCatalogReadiness(), "ready");

		const recovered = await client.create({
			requestId: "recovered-create",
			name: "Recovered",
			profile: "default",
			configuration: { model: "alpha/reasoner" },
		});
		assert.equal((await client.configuration(recovered)).current.model, "alpha/reasoner");

		// 3. Healthy populated catalog with missing model -> PocketModelNotAllowedError / 400 INVALID_REQUEST (not FORBIDDEN or unavailable).
		await assert.rejects(
			client.create({
				requestId: "missing-model-create",
				name: "Missing",
				profile: "default",
				configuration: { model: "alpha/nonexistent" },
			}),
			(err: unknown) => err instanceof PocketModelNotAllowedError,
		);
		const httpMissing = await owner.rpc({
			op: "create",
			requestId: "missing-model-http",
			name: "Missing HTTP",
			profile: "default",
			configuration: { model: "alpha/nonexistent" },
		});
		assert.equal(httpMissing.status, 400);
		assert.equal((httpMissing.body.error as { code: string; outcome: string }).code, "INVALID_REQUEST");
		assert.equal((httpMissing.body.error as { code: string; outcome: string }).outcome, "denied");

		const httpConfigMissing = await owner.service({
			op: "conversation-configuration.write",
			change: {
				requestId: "missing-model-config",
				target: recovered,
				selection: { kind: "agent", change: { model: "alpha/nonexistent" } },
			},
		});
		assert.equal(httpConfigMissing.status, 400);
		assert.equal((httpConfigMissing.body.error as { code: string; outcome: string }).code, "INVALID_REQUEST");
		assert.equal((httpConfigMissing.body.error as { code: string; outcome: string }).outcome, "denied");

		assert.equal(p.f.requests.length, 0);
	} finally {
		await app?.close();
		await options?.modelConfiguration?.close();
		await p.f.close();
	}
});

test("Deferred models: healthy empty catalog is distinct from load failure and mid-flight revocation fails closed", async () => {
	const p = await isolated();
	let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
	try {
		const emptyModels = createModels();
		let state: ModelCatalogReadiness = "preparing";
		let releasePrepare: (() => void) | undefined;
		let prepareStarted: (() => void) | undefined;
		const startedPromise = new Promise<void>((resolve) => {
			prepareStarted = resolve;
		});
		const gate = new Promise<void>((resolve) => {
			releasePrepare = resolve;
		});

		runtime = await createRuntime({
			cwd: p.f.cwd,
			dataDir: p.f.dataDir,
			model: "",
			models: () => emptyModels,
			modelCatalogReadiness: () => state,
			prepareModels: async () => {
				prepareStarted?.();
				await gate;
				state = "ready";
				return "ready";
			},
		});
		const people = await createPocketPeople({ runtime, namespace: "readiness-people" });
		const ownerSession = await people.initializeOwner("Owner");
		const ownerActor = await people.authenticate(ownerSession.token);
		const invite = await people.invite(ownerActor, {
			requestId: "admin-invite",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		const secondSession = await people.redeem(invite.token!, "Second");
		const secondActor = await people.authenticate(secondSession.token);

		const workspace = createPocketWorkspace({
			runtime,
			people,
			catalog: { namespace: "readiness-workspace", maxPending: 16 },
			profileCeiling: () => ["default"],
		});
		const ownerClient = workspace.bind(ownerActor);
		const secondClient = workspace.bind(secondActor);

		assert.equal(runtime.modelCatalogReadiness(), "preparing");
		const ref = await ownerClient.create({ requestId: "base-conv", name: "Base", profile: "default" });
		assert.equal(runtime.modelCatalogReadiness(), "preparing");

		// Start a cold model change as secondActor, then revoke secondActor while prepareModels() is awaited!
		const inFlight = secondClient.changeConfiguration({
			requestId: "revoked-mid-prepare",
			target: ref,
			selection: { kind: "agent", change: { model: "alpha/any" } },
		});
		await startedPromise;
		await people.setPerson(ownerActor, secondActor.person.id, { role: "viewer", resources: "*" });
		releasePrepare!();

		await assert.rejects(
			inFlight,
			(err: unknown) => err instanceof PocketConfigurationRefused && err.code === "FORBIDDEN",
		);
		assert.equal(runtime.modelCatalogReadiness(), "ready");

		// Healthy empty catalog (readiness === "ready", 0 models) rejects missing model as INVALID_REQUEST / PocketModelNotAllowedError, NOT unavailable or FORBIDDEN.
		await assert.rejects(
			ownerClient.create({
				requestId: "empty-catalog-create",
				name: "Empty Catalog",
				profile: "default",
				configuration: { model: "alpha/any" },
			}),
			(err: unknown) => err instanceof PocketModelNotAllowedError,
		);
		await assert.rejects(
			ownerClient.changeConfiguration({
				requestId: "empty-catalog-change",
				target: ref,
				selection: { kind: "agent", change: { model: "alpha/any" } },
			}),
			(err: unknown) => err instanceof PocketConfigurationRefused && err.code === "INVALID_REQUEST",
		);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await runtime?.close();
		await p.f.close();
	}
});
