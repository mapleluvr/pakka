import type { PocketPerson } from "./pocket.ts";
import type { ExtensionMetadata, ExtensionInterface } from "./extensions.ts";

/** Launcher observation of the entry matching a fixed release at boot; not package attestation. */
export interface GuiRunningRelease {
	readonly id: string;
	readonly version: string;
	readonly entrySha256: string;
}

export interface GuiLocalStatusResponse {
	readonly kind: "pakka.local.status";
	readonly schema: 1;
	readonly pid: number;
	readonly nodeId: string;
	readonly bootId: string;
	readonly fingerprint: string;
	readonly serverId: string;
	readonly origin: string;
	readonly endpoints: readonly string[];
	readonly sessionId: string;
	readonly phase: "ready" | "stopping";
	/** Omitted by older hosts; null when the running entry cannot be mapped to a fixed release. */
	readonly runningRelease?: GuiRunningRelease | null;
}

export interface GuiLocalStoppingResponse {
	readonly kind: "pakka.local.stopping";
	readonly schema: 1;
	readonly pid: number;
	readonly bootId: string;
}

export interface GuiNodePingResponse {
	readonly kind: "pakka.node.ping";
	readonly schema: 1;
	readonly nodeId: string;
	readonly bootId: string;
	readonly serverId: string;
	readonly displayName: string;
	readonly fingerprint: string;
	readonly publicKey: string;
	readonly timestamp: number;
	readonly signature: string;
	readonly protocol: {
		readonly pocketVersion: number;
		readonly pocketMin: number;
		readonly pocketMax: number;
		readonly webuiServiceApi: number;
		readonly extensionRpcApi: number;
		readonly modAdmissionApi?: 1;
		readonly materialApi?: 1;
		readonly uiApiSupported: readonly number[];
	};
	readonly summary: {
		readonly personalMode: boolean;
		readonly extensionCount: number;
	};
}

export interface GuiTokenExchangeRequest {
	readonly kind: "session" | "invite" | "pair";
	readonly token: string;
	readonly name?: string;
	readonly deviceName?: string;
}

export interface GuiTokenExchangeResponse {
	readonly kind: "pakka.token.issued";
	readonly sessionToken: string;
	readonly expiresAt: number;
	readonly nodeId: string;
	readonly bootId: string;
	readonly serverId: string;
	readonly fingerprint: string;
	readonly person: PocketPerson;
}

export interface GuiModpackAsset {
	/** Same-origin, SHA-256 pinned asset URL. */
	readonly url: string;
	readonly path: string;
	readonly sha256: string;
	readonly bytes: number;
	readonly contentType: string;
}

export interface GuiModpackWebUiFacet {
	readonly uiApi: number;
	readonly runtime: string;
	readonly entryAsset: string;
	readonly styleAssets: readonly string[];
	readonly bundleSha256: string;
	readonly assets: readonly GuiModpackAsset[];
}

export interface GuiModpackEntry {
	readonly id: string;
	readonly version: string;
	readonly generation: string;
	readonly enabled: boolean;
	readonly state: "loading" | "ready" | "unknown" | "disabled";
	readonly facets: {
		readonly backend: boolean;
		readonly agent: boolean;
		readonly client: boolean;
		readonly webui: GuiModpackWebUiFacet | null;
	};
	readonly metadata?: ExtensionMetadata;
	readonly interfaces: readonly ExtensionInterface[];
}

export interface GuiModpackManifest {
	readonly kind: "pakka.node.modpack";
	readonly schema: 1;
	readonly nodeId: string;
	readonly bootId: string;
	readonly serverId: string;
	readonly extensions: readonly GuiModpackEntry[];
}

export function pingSigningText(ping: Pick<GuiNodePingResponse, "nodeId" | "bootId" | "timestamp">): string {
	return ["pakka-ping-v1", ping.nodeId, ping.bootId, ping.timestamp].join("\n");
}

/** Verifies the signature and both public-key derivations. The caller owns TOFU pinning and freshness policy. */
export async function verifyGuiNodePing(ping: GuiNodePingResponse): Promise<boolean> {
	try {
		if (
			!Number.isSafeInteger(ping.timestamp) ||
			!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ping.bootId) ||
			ping.publicKey.length !== 60 ||
			!/^[A-Za-z0-9_-]{86}$/.test(ping.signature)
		)
			return false;
		const der = Uint8Array.from(atob(ping.publicKey), (c) => c.charCodeAt(0));
		const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", der));
		const fingerprint = `ed25519-sha256:${Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")}`;
		const id =
			"node_" +
			btoa(String.fromCharCode(...digest.subarray(0, 16)))
				.replaceAll("+", "-")
				.replaceAll("/", "_")
				.replace(/=+$/, "");
		if (ping.fingerprint !== fingerprint || ping.nodeId !== id) return false;
		const key = await crypto.subtle.importKey("spki", der, "Ed25519", false, ["verify"]);
		const sig = Uint8Array.from(atob(ping.signature.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
			c.charCodeAt(0),
		);
		return crypto.subtle.verify("Ed25519", key, sig, new TextEncoder().encode(pingSigningText(ping)));
	} catch {
		return false;
	}
}
