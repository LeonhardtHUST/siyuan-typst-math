#!/usr/bin/env node
// 生成用于真机验证的包 tar.gz（不依赖第三方打包库，与解包层的 ustar 约定对应）。
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const tarEntry = (path, content) => {
  const data = Buffer.from(content, "utf8");
  const header = Buffer.alloc(512, 0);
  header.write(path.slice(0, 100), 0, "utf8");
  header.write("0000644", 100);
  header.write("0000000", 108);
  header.write("0000000", 116);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header.write("00000000000", 136);
  header.write("        ", 148);
  header.write("0", 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512, 0);
  return Buffer.concat([header, data, padding]);
};

const [outPath, name = "uiinst", version = "0.3.0"] = process.argv.slice(2);
if (!outPath) {
  console.error("用法: node scripts/make-package-fixture.mjs <输出路径.tar.gz> [name] [version]");
  process.exit(2);
}
const files = [
  { path: "typst.toml", content: `[package]\nname = "${name}"\nversion = "${version}"\nentrypoint = "lib.typ"\nauthors = ["Fixture <f@x.y>"]\n` },
  { path: "lib.typ", content: "#let triple(x) = x * 3\n" },
];
const tar = Buffer.concat([...files.map((file) => tarEntry(file.path, file.content)), Buffer.alloc(1024, 0)]);
const gz = gzipSync(tar);
writeFileSync(outPath, gz);
console.log(`写出 ${outPath}（${gz.byteLength} 字节）`);
