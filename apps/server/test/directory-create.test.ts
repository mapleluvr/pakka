import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, rm, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDirectory } from "../src/pocket-directories.ts";

test("directory creation creates one child; refuses traversal, conflicts and escaping links", async () => {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pakka-directory-create-")));
	try {
		const parent = join(root, "allowed"),
			outside = join(root, "outside");
		await mkdir(parent);
		await mkdir(outside);
		await symlink(outside, join(parent, "escape"), process.platform === "win32" ? "junction" : "dir");
		const path = await createDirectory([parent], { parent, name: "新项目" }, () => {});
		assert.equal(path, join(parent, "新项目"));
		await assert.rejects(
			createDirectory([parent], { parent, name: "新项目" }, () => {}),
			/CONFLICT/,
		);
		for (const name of ["../escape", "a/b", "a\\b", ".", "..", "CON", "trailing.", ""]) {
			await assert.rejects(
				createDirectory([parent], { parent, name }, () => {}),
				/INVALID_REQUEST/,
			);
		}
		await assert.rejects(
			createDirectory([parent], { parent: join(parent, "escape"), name: "no" }, () => {}),
			/FORBIDDEN/,
		);
		assert.deepEqual(await readdir(outside), []);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
test("revocation after parent resolution prevents creation; publication failure preserves the created directory", async () => {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pakka-directory-create-")));
	try {
		let checks = 0;
		await assert.rejects(
			createDirectory([root], { parent: root, name: "denied" }, () => {
				if (++checks === 2) throw Error("revoked");
			}),
			/revoked/,
		);
		assert.deepEqual(await readdir(root), []);
		checks = 0;
		await assert.rejects(
			createDirectory([root], { parent: root, name: "committed" }, () => {
				if (++checks === 3) throw Error("revoked");
			}),
			/revoked/,
		);
		assert.deepEqual(await readdir(root), ["committed"]);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
