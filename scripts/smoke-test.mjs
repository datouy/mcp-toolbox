// 冒烟测试：对三个 server 做 MCP initialize + tools/list 握手，验证构建产物可用。
// 用法：node scripts/smoke-test.mjs   （需先 npm run build）
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const servers = ["social-media-mcp", "wechat-mcp", "rag-mcp"];

const init = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "0.1" } } });
const notif = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });
const list = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });

function testServer(name) {
  return new Promise((resolve) => {
    const entry = path.join(root, "servers", name, "dist", "index.js");
    const child = spawn(process.execPath, [entry], { stdio: ["pipe", "pipe", "ignore"] });
    let buf = "";
    const timer = setTimeout(() => { child.kill(); resolve({ name, ok: false, error: "timeout" }); }, 10000);
    child.stdout.on("data", (d) => {
      buf += d.toString();
      const line = buf.split("\n").find((l) => l.includes('"id":2'));
      if (line) {
        clearTimeout(timer);
        child.kill();
        try {
          const tools = JSON.parse(line).result.tools.map((t) => t.name);
          resolve({ name, ok: true, tools });
        } catch (e) {
          resolve({ name, ok: false, error: String(e) });
        }
      }
    });
    child.on("error", (e) => { clearTimeout(timer); resolve({ name, ok: false, error: String(e) }); });
    child.stdin.write([init, notif, list].join("\n") + "\n");
    child.stdin.end();
  });
}

let fail = 0;
for (const s of servers) {
  const r = await testServer(s);
  if (r.ok) {
    console.log(`[OK]   ${s} — ${r.tools.length} tools`);
  } else {
    console.error(`[FAIL] ${s} — ${r.error}`);
    fail++;
  }
}
process.exit(fail ? 1 : 0);
