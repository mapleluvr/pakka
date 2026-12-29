import assert from "node:assert/strict";
import { createRuntime } from "@pakka/agent";
import { createMas } from "@pakka/mas";
import { createBroker } from "@pakka/mas/broker";
import { decodeRequest } from "@pakka/protocol";
import { createClient } from "@pakka/client";
import { bootstrapServer } from "@pakka/server/bootstrap";
import { loadRuntimeContributions } from "@pakka/server/contributions";

for (const name of [
	"@pakka/webui",
	"@pakka/webui-sdk",
	"@pakka/dynamite",
	"@pakka/mas-devpack",
	"@pakka/memo",
	"@pakka/rsi",
	"react",
	"react-dom",
	"@astryxdesign/core",
	"preact",
	"@earendil-works/pi-coding-agent",
]) {
	assert.throws(() => import.meta.resolve(name), { code: "ERR_MODULE_NOT_FOUND" });
}
for (const fn of [
	createRuntime,
	createMas,
	createBroker,
	decodeRequest,
	createClient,
	bootstrapServer,
	loadRuntimeContributions,
]) {
	assert.equal(typeof fn, "function");
}
console.log("Core headless composition resolves without WebUI, browser, or downstream domain packages.");
