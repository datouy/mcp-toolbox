// 构建后给 dist/index.js 注入 shebang，确保 npm bin shim 能用 node 执行
import fs from "node:fs";

const SHEBANG = "#!/usr/bin/env node\n";
const target = process.argv[2];

if (!target) {
  console.error("用法: node add-shebang.mjs <入口文件>");
  process.exit(1);
}

if (!fs.existsSync(target)) {
  console.error(`文件不存在: ${target}`);
  process.exit(1);
}

let code = fs.readFileSync(target, "utf-8");
if (code.startsWith("#!")) {
  console.log(`[shebang] 已存在，跳过: ${target}`);
  process.exit(0);
}

fs.writeFileSync(target, SHEBANG + code, "utf-8");
// Unix 下需要可执行位（Windows 上无影响）
try {
  fs.chmodSync(target, 0o755);
} catch {
  // Windows 上可能不支持，忽略
}
console.log(`[shebang] 已注入: ${target}`);
