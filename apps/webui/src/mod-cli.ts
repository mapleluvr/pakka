import { resolve } from "node:path";
import { lstat, readFile } from "node:fs/promises";
import { identity } from "@pakka/protocol";
import { isRecord } from "@pakka/protocol/extensions";
import { decodeOffers, decodeTarget } from "@pakka/protocol/extension-rpc";
import { createExtensionClient } from "@pakka/client/extensions";
import { assertPlainPath, readPrivateJson } from "./private-files.ts";
import { inspectModSession, type PocketProductOptions } from "./bootstrap.ts";

async function admission(connection: string, input: string) {
	const c = await readPrivateJson(resolve(connection));
	if (
		!isRecord(c) ||
		Object.keys(c).sort().join(",") !== "bearerToken,endpoint,personId,serverId" ||
		typeof c.endpoint !== "string" ||
		typeof c.bearerToken !== "string" ||
		!identity(c.personId) ||
		!identity(c.serverId)
	)
		throw Error("Invalid Mod login");
	const url = new URL(c.endpoint);
	if (
		url.pathname !== "/pakka-webui/extensions/rpc" ||
		(url.protocol !== "https:" &&
			!(url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname)))
	)
		throw Error("Mod admission requires TLS or loopback");
	await assertPlainPath(input);
	const stat = await lstat(input);
	if (!stat.isFile() || stat.size > 131072) throw Error("Invalid Mod request");
	const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readFile(input)));
	if (!isRecord(raw) || Object.keys(raw).sort().join(",") !== "offers,target")
		throw Error("Invalid Mod selection");
	const { personId, serverId } = c;
	const client = createExtensionClient({
		endpoint: c.endpoint,
		bearerToken: c.bearerToken,
		personId: () => personId,
		serverId: () => serverId,
	});
	return client.admission!(decodeTarget(raw.target), decodeOffers(raw.offers));
}
/** Local operator only. Never prints a proof, login or stored Mod values. No invocation or automatic fallback. */
export async function runModCli(
	args: readonly string[],
	load: (path: string) => Promise<PocketProductOptions>,
) {
	try {
		let report;
		if (
			args[0] === "inspect" &&
			args[1] === "--config" &&
			args[2] &&
			(args.length === 3 || (args.length === 5 && args[3] === "--session" && args[4]))
		) {
			report = await inspectModSession(await load(args[2]), args[4]);
		} else if (
			args.length === 5 &&
			args[0] === "admission" &&
			args[1] === "--connection" &&
			args[2] &&
			args[3] === "--request" &&
			args[4]
		) {
			report = await admission(args[2], args[4]);
		} else throw Error("Invalid arguments");
		process.stdout.write(JSON.stringify(report) + "\n");
		return 0;
	} catch (error) {
		const denied =
			error instanceof Error &&
			"code" in error &&
			(error.code === "FORBIDDEN" || error.code === "UNAUTHORIZED");
		process.stderr.write(
			denied
				? "PAKKA_MOD_DENIED: 重新核对登录和目标权限。\n"
				: "PAKKA_MOD_UNKNOWN: 请核对原配置、存储、登录和当前服务端代，再检查。没有提交业务操作。\n",
		);
		return denied ? 2 : 3;
	}
}
