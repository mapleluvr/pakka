import { crc32, inflateSync } from "node:zlib";
import type { MaterialSource } from "@pakka/protocol/extensions";
import { refuse } from "./extension-source.ts";

/** A single, bounded 8-bit RGB(A) raster. No external locators or embedded secondary images. */
export function validateCrop(bytes: Buffer, box: NonNullable<MaterialSource["region"]>) {
	const bad = () => refuse("INVALID_REQUEST");
	if (bytes.length < 57 || bytes.readBigUInt64BE() !== 0x89504e470d0a1a0an) return bad();
	let offset = 8,
		channels = 0,
		chunks = 0;
	const data: Buffer[] = [];
	while (offset + 12 <= bytes.length && ++chunks <= 256) {
		const length = bytes.readUInt32BE(offset),
			end = offset + 8 + length;
		if (end + 4 > bytes.length || crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end))
			return bad();
		const tag = bytes.toString("latin1", offset + 4, offset + 8),
			payload = bytes.subarray(offset + 8, end);
		offset = end + 4;
		if (chunks === 1) {
			if (
				tag !== "IHDR" ||
				length !== 13 ||
				payload.readUInt32BE() !== box.width ||
				payload.readUInt32BE(4) !== box.height ||
				payload[8] !== 8 ||
				(payload[9] !== 2 && payload[9] !== 6) ||
				payload[10] ||
				payload[11] ||
				payload[12]
			)
				return bad();
			channels = payload[9] === 2 ? 3 : 4;
		} else if (tag === "IDAT") data.push(payload);
		else if (tag === "IEND") {
			if (length || offset !== bytes.length || !data.length) return bad();
			const stride = 1 + box.width * channels,
				maxOutputLength = stride * box.height;
			try {
				const raw = inflateSync(Buffer.concat(data), { maxOutputLength });
				if (raw.length !== maxOutputLength) return bad();
				for (let i = 0; i < raw.length; i += stride) if (raw[i]! > 4) return bad();
			} catch {
				return bad();
			}
			return;
		} else if (
			data.length ||
			!(
				(tag === "pHYs" && length === 9) ||
				(tag === "sRGB" && length === 1) ||
				(tag === "gAMA" && length === 4) ||
				(tag === "cHRM" && length === 32)
			)
		)
			return bad();
	}
	return bad();
}
