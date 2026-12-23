import { request } from "node:http";
import { lstat, readFile } from "node:fs/promises";
import { dirname, join, resolve, isAbsolute } from "node:path";
import QRCode from "qrcode";
import { assertPlainPath, readPrivateJson, verifyPrivatePath } from "./private-files.ts";

async function issuePair(port: number, secret: string) {
	// Connect directly to the recorded loopback listener. Never follow a proxy or redirect with this secret.
	const res = await new Promise<import("node:http").IncomingMessage>((done, reject) => {
		request(
			{
				hostname: "127.0.0.1",
				port,
				path: "/pakka-webui/pair-codes",
				method: "POST",
				agent: false,
				headers: { "X-Pakka-Pair-Control": secret },
				signal: AbortSignal.timeout(10000),
			},
			done,
		)
			.once("error", reject)
			.end();
	});
	try {
		if (res.statusCode !== 200) throw Error();
		let bytes = 0;
		const chunks: Buffer[] = [];
		for await (const chunk of res) {
			bytes += chunk.length;
			if (bytes > 131072) throw Error();
			chunks.push(chunk);
		}
		return JSON.parse(Buffer.concat(chunks).toString("utf8"));
	} finally {
		res.destroy();
	}
}

async function pairDataDir(home: string, ownerFile?: string) {
	// --owner-file selects a local node. Its browser login secret is never read or reused.
	if (ownerFile) {
		await verifyPrivatePath(ownerFile);
		if (!(await lstat(ownerFile)).isFile()) throw Error();
	}
	const target = join(home, "maintenance-target.json");
	try {
		await assertPlainPath(target);
		const stat = await lstat(target);
		if (!stat.isFile() || stat.size > 131072) throw Error();
		const pointer = JSON.parse(await readFile(target, "utf8"));
		if (pointer.version !== 1 || typeof pointer.dataDir !== "string" || !isAbsolute(pointer.dataDir))
			throw Error();
		return pointer.dataDir;
	} catch (error) {
		if (!ownerFile || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return dirname(ownerFile);
	}
}

async function pairCredential(home: string, ownerFile?: string) {
	const dataDir = await pairDataDir(home, ownerFile);
	const control = await readPrivateJson(join(dataDir, "pair-control", "active.json"));
	if (
		!control ||
		typeof control !== "object" ||
		!("port" in control) ||
		typeof control.port !== "number" ||
		!Number.isSafeInteger(control.port) ||
		control.port < 1 ||
		control.port > 65535 ||
		!("secret" in control) ||
		typeof control.secret !== "string" ||
		!/^[A-Za-z0-9_-]{43}$/.test(control.secret) ||
		!("ownerFile" in control) ||
		("phase" in control && control.phase === "shutdown_unconfirmed") ||
		(ownerFile && control.ownerFile !== ownerFile)
	)
		throw Error();
	return { port: control.port, secret: control.secret };
}

export async function pairCli(args: readonly string[], home: string) {
	try {
		let ownerFile: string | undefined,
			json = false;
		for (let index = 0; index < args.length; index++) {
			const flag = args[index];
			if (flag === "--json" && !json) json = true;
			else if (flag === "--owner-file" && !ownerFile && args[index + 1] && !args[index + 1]!.startsWith("--"))
				ownerFile = resolve(args[++index]!);
			else throw Error();
		}
		const control = await pairCredential(home, ownerFile);
		const pair = await issuePair(control.port, control.secret);
		const uri = new URL(pair.uri);
		if (
			uri.protocol !== "pakka:" ||
			uri.host !== "pair" ||
			uri.searchParams.get("token") !== pair.pairToken ||
			/[\x00-\x1f\x7f]/.test(pair.uri)
		)
			throw Error();
		process.stdout.write(
			json
				? JSON.stringify(pair) + "\n"
				: (await QRCode.toString(uri.href, { type: "utf8" })) + "\n" + uri.href + "\n",
		);
		return 0;
	} catch {
		process.stderr.write(
			"PAKKA_PAIR_UNAVAILABLE: 需要运行中的本机节点和私密配对控制文件。用法：pakka pair [--owner-file <path>] [--json]\n",
		);
		return 1;
	}
}
