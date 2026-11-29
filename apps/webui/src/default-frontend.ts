import { fileURLToPath } from "node:url";
import type { WebUiArtifactSource } from "./assets.ts";

/** Product-selected static artifact; source and pairing are recorded in integrations/webui. */
export const DEFAULT_WEBUI_ARCHIVE = "pakka-webui-app-0.1.0-c42b591927053b3c.tgz";
export const DEFAULT_WEBUI_ARCHIVE_SHA256 =
	"c42b591927053b3c5ae2e697dce5e32fa1dd1644154c1c896f6b43a66db7d96d";
export const DEFAULT_WEBUI_MANIFEST_SHA256 =
	"cddead509dbd937c5ea068919ee346390017d247519d00845db12d85a6ffb24f";

export function defaultWebUiArtifact(): WebUiArtifactSource {
	return {
		directory: fileURLToPath(new URL("./frontend/", import.meta.resolve("@pakka/webui"))),
		manifestSha256: DEFAULT_WEBUI_MANIFEST_SHA256,
	};
}
