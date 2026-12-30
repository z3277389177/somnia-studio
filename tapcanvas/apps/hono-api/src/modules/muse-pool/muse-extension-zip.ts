import fs from "node:fs";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

// 浏览器扩展源码随 hono-api 一起发布：本地运行与 Docker 镜像均从 assets/ 读取，
// 请求时用 Node 内置 zlib 现场打成标准 ZIP（不引入压缩库）。

const EXTENSION_DIR_NAME = "muse-cookie-extension";
export const MUSE_EXTENSION_ZIP_FILENAME = "somnia-muse-cookie-extension.zip";

type ZipEntry = { name: string; data: Buffer; mtime: Date };

function dosDateTime(date: Date): { time: number; date: number } {
	const year = Math.max(1980, date.getFullYear());
	return {
		time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
		date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
	};
}

/** 最小 ZIP 写入器：仅文件条目、deflate 或 store 取更小者、UTF-8 文件名（通用标志位 11）。 */
export function buildZip(entries: ZipEntry[]): Buffer {
	const local = new Array<Buffer>();
	const central = new Array<Buffer>();
	let offset = 0;
	let centralSize = 0;

	for (const entry of entries) {
		const name = Buffer.from(entry.name, "utf8");
		const deflated = deflateRawSync(entry.data);
		const useDeflate = deflated.length < entry.data.length;
		const data = useDeflate ? deflated : entry.data;
		const { time, date } = dosDateTime(entry.mtime);

		const header = Buffer.alloc(30);
		header.writeUInt32LE(0x04034b50, 0);
		header.writeUInt16LE(20, 4);
		header.writeUInt16LE(0x0800, 6);
		header.writeUInt16LE(useDeflate ? 8 : 0, 8);
		header.writeUInt16LE(time, 10);
		header.writeUInt16LE(date, 12);
		header.writeUInt32LE(crc32(entry.data), 14);
		header.writeUInt32LE(data.length, 18);
		header.writeUInt32LE(entry.data.length, 22);
		header.writeUInt16LE(name.length, 26);
		header.writeUInt16LE(0, 28);
		local.push(header, name, data);

		const directory = Buffer.alloc(46);
		directory.writeUInt32LE(0x02014b50, 0);
		directory.writeUInt16LE((3 << 8) | 20, 4);
		directory.writeUInt16LE(20, 6);
		directory.writeUInt16LE(0x0800, 8);
		directory.writeUInt16LE(useDeflate ? 8 : 0, 10);
		directory.writeUInt16LE(time, 12);
		directory.writeUInt16LE(date, 14);
		directory.writeUInt32LE(crc32(entry.data), 16);
		directory.writeUInt32LE(data.length, 20);
		directory.writeUInt32LE(entry.data.length, 24);
		directory.writeUInt16LE(name.length, 28);
		directory.writeUInt16LE(0, 30);
		directory.writeUInt16LE(0, 32);
		directory.writeUInt16LE(0, 34);
		directory.writeUInt16LE(0, 36);
		directory.writeUInt32LE((0o100644 << 16) >>> 0, 38);
		directory.writeUInt32LE(offset, 42);
		central.push(directory, name);
		centralSize += directory.length + name.length;
		offset += header.length + name.length + data.length;
	}

	const centralOffset = offset;
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(centralSize, 12);
	eocd.writeUInt32LE(centralOffset, 16);

	return Buffer.concat([...local, ...central, eocd]);
}

export function resolveMuseExtensionDir(): string {
	const candidates = [
		path.resolve(process.cwd(), "assets", EXTENSION_DIR_NAME),
		path.resolve(process.cwd(), "apps/hono-api/assets", EXTENSION_DIR_NAME),
		path.resolve(process.cwd(), "../hono-api/assets", EXTENSION_DIR_NAME),
	];
	const existing = candidates.find((dir) => fs.existsSync(path.join(dir, "manifest.json")));
	if (!existing) {
		throw new Error("muse-cookie-extension assets directory not found");
	}
	return existing;
}

export function buildMuseExtensionZip(): Buffer {
	const dir = resolveMuseExtensionDir();
	const names = fs.readdirSync(dir).filter((name) => !name.startsWith(".") && fs.statSync(path.join(dir, name)).isFile()).sort();
	const entries = names.map((name) => {
		const file = path.join(dir, name);
		return { name, data: fs.readFileSync(file), mtime: fs.statSync(file).mtime };
	});
	if (!entries.length) throw new Error("muse-cookie-extension assets directory is empty");
	return buildZip(entries);
}
