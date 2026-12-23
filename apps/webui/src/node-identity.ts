import {
	createHash,
	createPrivateKey,
	createPublicKey,
	generateKeyPairSync,
	randomUUID,
	sign,
} from "node:crypto";
import { hostname } from "node:os";
import { join } from "node:path";
import { open, readFile, lstat } from "node:fs/promises";
import { pingSigningText, type GuiNodePingResponse } from "@pakka/protocol/gui";
import { privateDirectory, verifyPrivatePath } from "./private-files.ts";

const bootId = randomUUID();
export async function nodeIdentity(dataDir: string | undefined, name = hostname()) {
	const generate = () => generateKeyPairSync("ed25519").privateKey;
	async function load(dir: string) {
		const privateDir = join(dir, "node-identity");
		await privateDirectory(privateDir);
		const file = join(privateDir, "key.json");
		try {
			const stat = await lstat(file);
			if (!stat.isFile() || stat.size > 2048) throw Error("Invalid node key file");
			await verifyPrivatePath(file);
			const saved: unknown = JSON.parse(await readFile(file, "utf8"));
			if (typeof saved !== "string") throw Error("Invalid node key");
			const key = createPrivateKey(saved);
			if (key.asymmetricKeyType !== "ed25519") throw Error("Invalid node key algorithm");
			return key;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		}
		const key = generate();
		// The verified directory supplies an owner-only inherited Windows ACL.
		const handle = await open(file, "wx", 0o600);
		try {
			await handle.writeFile(JSON.stringify(key.export({ format: "pem", type: "pkcs8" })));
			await handle.sync();
		} finally {
			await handle.close();
		}
		return key;
	}
	const key = dataDir ? await load(dataDir) : generate();
	const der = createPublicKey(key).export({ format: "der", type: "spki" });
	const digest = createHash("sha256").update(der).digest();
	const fields = {
		nodeId: "node_" + digest.subarray(0, 16).toString("base64url"),
		bootId,
		fingerprint: "ed25519-sha256:" + digest.toString("hex"),
		displayName: Array.from(name.trim() || "Pakka")
			.slice(0, 64)
			.join(""),
	};
	return {
		fields,
		ping(extra: Pick<GuiNodePingResponse, "serverId" | "protocol" | "summary">): GuiNodePingResponse {
			const timestamp = Date.now();
			return {
				kind: "pakka.node.ping",
				schema: 1,
				...fields,
				...extra,
				publicKey: der.toString("base64"),
				timestamp,
				signature: sign(null, Buffer.from(pingSigningText({ ...fields, timestamp })), key).toString(
					"base64url",
				),
			};
		},
	};
}
