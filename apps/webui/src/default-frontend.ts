import { fileURLToPath } from "node:url";
import type { WebUiArtifactSource } from "./assets.ts";

/** Product-selected static artifact; source and pairing are recorded in integrations/webui. */
export const DEFAULT_WEBUI_ARCHIVE = "pakka-webui-app-0.1.0-532aec3c8e5783d4.tgz";
export const DEFAULT_WEBUI_ARCHIVE_SHA256 =
	"532aec3c8e5783d4cc8682d1e65cd9a3f118e1f7a6ac189c456bbc65cb4e0fbe";
export const DEFAULT_WEBUI_MANIFEST_SHA256 =
	"95bebdb379aa9b66c507f2738d367a5d3f3bf452afaead67573543020474b027";

export function defaultWebUiArtifact(): WebUiArtifactSource {
	return {
		directory: fileURLToPath(new URL("./frontend/", import.meta.resolve("@pakka/webui"))),
		manifestSha256: DEFAULT_WEBUI_MANIFEST_SHA256,
	};
}
