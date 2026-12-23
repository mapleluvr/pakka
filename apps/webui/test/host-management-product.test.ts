import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostLoginAuthority, createHostManagementHandler } from "@pakka/server/pocket";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { startPocket } from "../src/bootstrap.ts";

test(
	"product native grant and independent host listener use the same login authority across stop and reopen",
	{ timeout: 15000 },
	async () => {
		const m = await runtimeFixture();
		const sessionId = randomUUID();
		await m.runtime.close();
		const dir = await mkdtemp(join(tmpdir(), "pakka-host-product-"));
		const authority = new HostLoginAuthority(join(dir, "authority.sqlite"), sessionId, { enroll: true });
		const options = {
			runtime: { ...m.config, reservedSessionId: sessionId },
			owner: "Owner",
			initial: [],
			hostManagement: { authority, targetId: sessionId, endpoint: "https://host.example/host-management" },
		};
		let app: Awaited<ReturnType<typeof startPocket>>;
		try {
			app = await startPocket(options);
		} catch (error) {
			authority.close();
			await m.close();
			await rm(dir, { recursive: true, force: true });
			throw error;
		}
		const sessionFile = app.runtime.view().sessionFile;
		const server = createServer(
			createHostManagementHandler({
				authority,
				targetId: sessionId,
				releases: [],
				execute: async (action) => {
					if (action.op === "stop") await app.close();
					else if (action.op === "start")
						app = await startPocket({
							...options,
							runtime: { ...options.runtime, reopenSessionFile: sessionFile },
						});
					else throw Error("No approved release");
				},
			}),
		);
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const endpoint = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/host-management`;
		const operation = (token: string, body: object) =>
			fetch(endpoint, {
				method: "POST",
				headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
				body: JSON.stringify({ ...body, targetId: sessionId }),
			});
		try {
			const one = app.initialOwner!;
			assert.ok(one);
			const actor1 = await app.people.authenticate(one.token);
			const invite = await app.people.invite(actor1, {
				requestId: "independent-login",
				personId: one.person.id,
				role: "admin",
				resources: "*",
				ttlMs: 60000,
			});
			const two = await app.people.redeem(invite.token!);
			const grant = async (token: string) => {
				const result = await fetch(app.http.origin + "/pakka-webui/host-management/grant", {
					method: "POST",
					headers: {
						authorization: `Bearer ${token}`,
						"content-type": "application/json",
						"x-pakka-person": one.person.id,
						"x-pakka-server": app.http.serverId,
					},
					body: "{}",
				});
				assert.equal(result.status, 200);
				return (await result.json()).token as string;
			};
			const a = await grant(one.token),
				b = await grant(two.token);
			const actor2 = await app.people.authenticate(two.token);
			const firstId = (await app.people.settings(actor2)).devices.find((d) => !d.current)!.id;
			const complete = async (requestId: string) => {
				for (let i = 0; i < 200; i++) {
					const receipt = await (await operation(b, { op: "lookup", requestId })).json();
					if (receipt.phase === "completed") return;
					assert.equal(receipt.phase, "accepted");
					await new Promise((resolve) => setTimeout(resolve, 10));
				}
				assert.fail("host operation timeout");
			};
			assert.equal((await operation(a, { op: "stop", requestId: "stop" })).status, 202);
			await complete("stop");
			assert.equal(
				(await operation(b, { op: "revoke", requestId: "retire-one", loginId: firstId })).status,
				200,
			);
			assert.equal((await operation(a, { op: "start", requestId: "revoked-start" })).status, 403);
			assert.equal((await operation(b, { op: "start", requestId: "reopen" })).status, 202);
			await complete("reopen");
			assert.equal(app.runtime.view().sessionId, sessionId);
			await assert.rejects(app.people.authenticate(one.token), /denied/);
			(await app.people.authenticate(two.token)).check("invite");
			assert.equal(m.f.requests.length, 0);
		} finally {
			server.closeAllConnections();
			await new Promise<void>((resolve) => server.close(() => resolve()));
			await app.close();
			authority.close();
			await m.close();
			await rm(dir, { recursive: true, force: true });
		}
	},
);
