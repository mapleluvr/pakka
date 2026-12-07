import { createHash, X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join, isAbsolute, resolve } from "node:path";
import { HostLoginAuthority } from "@pakka/server/pocket";
import {
	assertPlainPath,
	privateDirectory,
	readPrivateJson,
	writePrivateJson,
	writeNewPrivateText,
} from "./private-files.ts";
import { inspectProductRelease } from "./maintenance-release.ts";
import type { MaintenanceTarget } from "./maintenance-gate.ts";

export interface HostEnrollmentInput {
	readonly cli: string;
	readonly endpoint: string;
	readonly listenHost: string;
	readonly cert: string;
	readonly key: string;
	readonly releases: readonly string[];
}
export interface HostEnrollment {
	readonly schema: 1;
	readonly home: string;
	readonly cli: string;
	readonly cliSha256: string;
	readonly target: MaintenanceTarget;
	readonly endpoint: string;
	readonly listenHost: string;
	readonly certificateSha256: string;
	readonly releases: readonly { id: string; version: string; manifest: string }[];
}
export const hostDirectory = (home: string) => join(home, "host-management");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
async function boundedFile(path: string, cap = 1048576) {
	await assertPlainPath(path);
	const stat = await lstat(path);
	if (!stat.isFile() || stat.size > cap) throw Error("Invalid enrollment file");
	const bytes = await readFile(path);
	if (bytes.length > cap) throw Error("Invalid enrollment file");
	return bytes;
}
function endpointOf(value: string) {
	const url = new URL(value);
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		url.pathname !== "/host-management" ||
		url.search ||
		url.hash ||
		!url.port
	)
		throw Error("Explicit TLS host management endpoint required");
	return url;
}
async function targetFor(home: string): Promise<MaintenanceTarget> {
	const target = JSON.parse((await boundedFile(join(home, "maintenance-target.json"))).toString("utf8"));
	if (
		target.version !== 1 ||
		typeof target.dataDir !== "string" ||
		!isAbsolute(target.dataDir) ||
		!/^[a-f0-9-]{36}$/.test(target.sessionId) ||
		target.sessionFile !== join(target.dataDir, "sessions", target.sessionId, "main.sqlite")
	)
		throw Error("Invalid enrolled Session identity");
	await assertPlainPath(target.dataDir);
	return {
		version: 1,
		dataDir: target.dataDir,
		sessionId: target.sessionId,
		sessionFile: target.sessionFile,
	};
}
/** OS-only enrollment; requires a stopped, already initialized product. No network registration API. */
export async function enrollHost(
	home: string,
	input: HostEnrollmentInput,
	confirm: string,
): Promise<HostEnrollment> {
	home = resolve(home);
	await assertPlainPath(home);
	const target = await targetFor(home);
	if (confirm !== target.sessionId) throw Error("Confirmation must match original Session");
	try {
		await lstat(join(target.dataDir, "pair-control", "active.json"));
		throw Error("Stop the Runtime before enrollment");
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
	}
	const endpoint = endpointOf(input.endpoint).href;
	if (typeof input.listenHost !== "string" || !input.listenHost || /[\s/\\]/.test(input.listenHost))
		throw Error("Invalid listen address");
	const cli = await realpath(input.cli),
		cliSha256 = sha(await boundedFile(cli));
	const cert = await boundedFile(input.cert),
		key = await boundedFile(input.key);
	createSecureContext({ cert, key, minVersion: "TLSv1.2" });
	const certificate = new X509Certificate(cert);
	const hostname = new URL(endpoint).hostname;
	if (certificate.ca || Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) <= Date.now() || !(certificate.checkHost(hostname) || certificate.checkIP(hostname))) throw Error("Valid TLS server leaf certificate matching endpoint required");
	const certificateSha256 = sha(certificate.raw);
	const releases = [];
	if (!Array.isArray(input.releases) || input.releases.length > 100) throw Error("Invalid approved releases");
	for (const path of input.releases) {
		const manifest = await realpath(path);
		const { id, release } = await inspectProductRelease(manifest);
		releases.push({ id, version: release.version, manifest });
	}
	const dir = hostDirectory(home);
	await privateDirectory(dir);
	const authority = new HostLoginAuthority(join(dir, "authority.sqlite"), target.sessionId, { enroll: true });
	authority.close();
	await writeNewPrivateText(join(dir, "tls-cert.pem"), cert.toString("utf8"));
	await writeNewPrivateText(join(dir, "tls-key.pem"), key.toString("utf8"));
	const record: HostEnrollment = {
		schema: 1,
		home,
		cli,
		cliSha256,
		target,
		endpoint,
		listenHost: input.listenHost,
		certificateSha256,
		releases,
	};
	await writePrivateJson(join(dir, "enrollment.json"), record);
	return record;
}
export async function readHostEnrollment(home: string): Promise<HostEnrollment> {
	home = resolve(home);
	await assertPlainPath(home);
	const dir = hostDirectory(home);
	const record = (await readPrivateJson(join(dir, "enrollment.json"))) as HostEnrollment;
	if (
		record.schema !== 1 ||
		record.home !== home ||
		!isAbsolute(record.cli) ||
		!Array.isArray(record.releases) ||
		record.releases.length > 100
	)
		throw Error("Invalid host enrollment");
	endpointOf(record.endpoint);
	if (JSON.stringify(await targetFor(home)) !== JSON.stringify(record.target))
		throw Error("Enrolled Session identity changed");
	if (sha(await boundedFile(record.cli)) !== record.cliSha256) throw Error("Enrolled CLI digest changed");
	const cert = await boundedFile(join(dir, "tls-cert.pem"));
	if (sha(new X509Certificate(cert).raw) !== record.certificateSha256)
		throw Error("Enrolled TLS digest changed");
	await assertPlainPath(join(dir, "authority.sqlite"));
	for (const approved of record.releases) {
		const { id } = await inspectProductRelease(approved.manifest);
		if (id !== approved.id) throw Error("Approved release digest changed");
	}
	return record;
}
