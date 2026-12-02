// 本地 webhook 接收端：验证小红书 adapter 的真实 HTTP 发布链路
import http from "node:http";

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const parsed = JSON.parse(body || "{}");
    console.log("[webhook-received]", JSON.stringify({
      platform: parsed.platform,
      title: parsed.title,
      hashtags: parsed.hashtags,
      signature: req.headers["x-signature"] ?? null,
    }));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: "xhs_note_123", url: "https://xhs.test/notes/xhs_note_123" }));
  });
});
server.listen(18765, "127.0.0.1", () => {
  console.log("[webhook] listening on http://127.0.0.1:18765/hook");
});
