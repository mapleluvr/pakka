import { join } from "node:path";
import { startPocket } from "../src/bootstrap.ts";

// Only the isolated writer dies; the test parent observes the provider throughout.
if (!process.send) throw Error("This fixture requires a parent");
process.on("disconnect", () => process.exit(1));
const cwd = process.argv[2]!;
const endpoint = "http://127.0.0.1:" + Number(process.argv[3]) + "/v1";
const app = await startPocket({
	runtime: { cwd, dataDir: join(cwd, "data"), endpoint, model: "sample", apiKey: "fixture" },
	owner: "operator",
	initial: [{ name: "Question", profile: "default" }],
});
process.send({
	file: app.runtime.view().sessionFile,
	token: app.initialOwner?.token,
	origin: app.http.origin,
});
