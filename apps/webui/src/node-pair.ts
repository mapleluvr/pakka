import { createHash, randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import QRCode from "qrcode";
import type { PocketSession } from "@pakka/server/pocket";

export function nodeEndpoints(origin: string, host: string, port: number, proxied: boolean) {
	if (proxied || (host !== "0.0.0.0" && host !== "::")) return [origin];
	const addresses = new Set(["127.0.0.1"]);
	for (const nic of Object.values(networkInterfaces()))
		for (const row of nic ?? []) if (row.family === "IPv4") addresses.add(row.address);
	return [...addresses].sort().map((ip) => "http://" + ip + ":" + port);
}
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export class NodePairs {
	private pending = new Map<string, { redeem: () => Promise<PocketSession>; expiresAt: number }>();
	async issue(
		redeem: () => Promise<PocketSession>,
		ttlSeconds: number,
		fields: { nodeId: string; fingerprint: string; displayName: string },
		endpoints: readonly string[],
	) {
		const now = Date.now();
		for (const [key, row] of this.pending) if (row.expiresAt <= now) this.pending.delete(key);
		if (this.pending.size >= 8) return null;
		const token = randomBytes(32).toString("base64url"),
			key = digest(token),
			expiresAt = now + ttlSeconds * 1000;
		this.pending.set(key, { redeem, expiresAt });
		try {
			const uri = new URL("pakka://pair");
			for (const [k, v] of Object.entries({ v: "1", node: fields.nodeId, fp: fields.fingerprint, token }))
				uri.searchParams.set(k, v);
			for (const ep of endpoints) uri.searchParams.append("ep", ep);
			uri.searchParams.set("name", fields.displayName);
			return {
				uri: uri.href,
				pairToken: token,
				expiresAt,
				endpoints,
				qrDataUri: await QRCode.toDataURL(uri.href),
			};
		} catch (error) {
			this.pending.delete(key);
			throw error;
		}
	}
	take(token: string) {
		const key = digest(token),
			row = this.pending.get(key);
		this.pending.delete(key);
		return row && row.expiresAt > Date.now() ? row.redeem : undefined;
	}
}
