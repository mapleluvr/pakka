import { fileURLToPath } from "node:url";
import type { WebUiArtifactSource } from "./assets.ts";

/** Product-selected static artifact; source and pairing are recorded in product/webui-pairing.json. */
export const DEFAULT_WEBUI_ARCHIVE = "pakka-webui-app-0.1.0-cfedf4487c22bf24.tgz";
export const DEFAULT_WEBUI_ARCHIVE_SHA256 =
	"cfedf4487c22bf24ca302d62b10371a34ae7e0685e59262aa5a66a0a86783f54";
export const DEFAULT_WEBUI_MANIFEST_SHA256 =
	"8e0b4d16e680a973be5e260831705a49a45cd2d959576bfd2d87b319648fd647";

export function defaultWebUiArtifact(): WebUiArtifactSource {
	return {
		directory: fileURLToPath(new URL("./frontend/", import.meta.resolve("@pakka/webui"))),
		manifestSha256: DEFAULT_WEBUI_MANIFEST_SHA256,
	};
}
