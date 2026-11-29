import { fileURLToPath } from "node:url";
import type { WebUiArtifactSource } from "./assets.ts";

/** Product-selected static artifact; source and pairing are recorded in integrations/webui. */
export const DEFAULT_WEBUI_ARCHIVE = "pakka-webui-app-0.1.0-da3a9b3d4c4d0162.tgz";
export const DEFAULT_WEBUI_ARCHIVE_SHA256 =
	"da3a9b3d4c4d01620f4af30de8c975a50b7adb21bbe62f294b73a19f2a1d0b68";
export const DEFAULT_WEBUI_MANIFEST_SHA256 =
	"f4630c1af8f42b58ef946e903929350cad69c8b0551f63a029bf3af7315611c2";

export function defaultWebUiArtifact(): WebUiArtifactSource {
	return {
		directory: fileURLToPath(new URL("./frontend/", import.meta.resolve("@pakka/webui"))),
		manifestSha256: DEFAULT_WEBUI_MANIFEST_SHA256,
	};
}
