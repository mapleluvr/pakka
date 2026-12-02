import { lstat, readFile } from "node:fs/promises";
import { join, resolve, isAbsolute } from "node:path";
import QRCode from "qrcode";
import { assertPlainPath } from "./private-files.ts";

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
		if (!ownerFile) {
			const pointer = JSON.parse(await readFile(join(home, "maintenance-target.json"), "utf8"));
			if (typeof pointer.dataDir !== "string" || !isAbsolute(pointer.dataDir)) throw Error();
			ownerFile = join(pointer.dataDir, "owner-link.txt");
		}
		await assertPlainPath(ownerFile);
		const stat = await lstat(ownerFile);
		if (
			!stat.isFile() ||
			stat.nlink !== 1 ||
			stat.size > 4096 ||
			(process.platform !== "win32" && (stat.mode & 0o077) !== 0)
		)
			throw Error();
		const link = new URL((await readFile(ownerFile, "utf8")).trim());
		if (
			!["http:", "https:"].includes(link.protocol) ||
			link.username ||
			link.password ||
			link.pathname !== "/" ||
			link.search
		)
			throw Error();
		const token = /^#session=([A-Za-z0-9_-]{43})$/.exec(link.hash)?.[1];
		if (!token) throw Error();
		if (link.hostname === "0.0.0.0") link.hostname = "127.0.0.1";
		if (link.hostname === "[::]") link.hostname = "[::1]";
		const r = await fetch(link.origin + "/pakka-webui/pair", {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(10000),
			headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
			body: "{}",
		});
		if (!r.ok) throw Error();
		const pair = await r.json();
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
			"PAKKA_PAIR_UNAVAILABLE: 需要运行中的节点和有效 owner 登录文件。用法：pakka pair [--owner-file <path>] [--json]\n",
		);
		return 1;
	}
}
