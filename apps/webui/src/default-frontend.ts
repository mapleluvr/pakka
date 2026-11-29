import { fileURLToPath } from "node:url";
import type { WebUiArtifactSource } from "./assets.ts";

/** Product-selected static artifact; source and pairing are recorded in integrations/webui. */
export const DEFAULT_WEBUI_ARCHIVE = "pakka-webui-app-0.1.0-10cba42562ad9540.tgz";
export const DEFAULT_WEBUI_ARCHIVE_SHA256 =
	"10cba42562ad95400ed356b48dee858f6cbda3702374e7488f520a7533b6dda8";
export const DEFAULT_WEBUI_MANIFEST_SHA256 =
	"60d473ac8faa80f9cf3bf83d6492cd28c15525b48a6023c8d442de921d83817f";

export function defaultWebUiArtifact(): WebUiArtifactSource {
	return {
		directory: fileURLToPath(new URL("./frontend/", import.meta.resolve("@pakka/webui"))),
		manifestSha256: DEFAULT_WEBUI_MANIFEST_SHA256,
	};
}
