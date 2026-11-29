import { fileURLToPath } from "node:url";
import type { WebUiArtifactSource } from "./assets.ts";

/** Product-selected static artifact; source and pairing are recorded in integrations/webui. */
export const DEFAULT_WEBUI_ARCHIVE = "pakka-webui-app-0.1.0-a1ede0ee14ec6458.tgz";
export const DEFAULT_WEBUI_ARCHIVE_SHA256 =
	"a1ede0ee14ec64586caae8c9ebb11e6e5d1c7717f0fa6b7a74cfb003b0c7a851";
export const DEFAULT_WEBUI_MANIFEST_SHA256 =
	"1d2be5d3edd3765452c4bcf237fe11be2f6d3b483288d6f986b34be7b3c1c268";

export function defaultWebUiArtifact(): WebUiArtifactSource {
	return {
		directory: fileURLToPath(new URL("./frontend/", import.meta.resolve("@pakka/webui"))),
		manifestSha256: DEFAULT_WEBUI_MANIFEST_SHA256,
	};
}
