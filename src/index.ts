import "dotenv/config";
import type { Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { createServer } from "./server.js";
import { loadAllProducts } from "./lib/loadProducts.js";

/**
 * 무상태(stateless) Streamable HTTP 서버.
 * PlayMCP를 포함한 대부분의 원격 MCP 클라이언트는 매 요청마다 새 커넥션을 여는
 * 무상태 모드로 충분하다 (세션 유지가 필요한 리소스 구독 기능은 안 씀).
 *
 * host를 명시적으로 '0.0.0.0'으로 지정한다. createMcpExpressApp()의 기본값은
 * host: '127.0.0.1'인데, 이 경우 SDK가 DNS 리바인딩 방지 미들웨어를 자동으로 걸어서
 * Host 헤더가 localhost/127.0.0.1/[::1]이 아닌 모든 요청을 403으로 거부한다.
 * Render 같은 공개 배포 환경에서는 헬스체크·실제 클라이언트 요청 모두 Host 헤더가
 * 서비스 도메인(예: mart-compare-mcp.onrender.com)이라서, 이 방어막에 /health까지
 * 같이 막혀 배포 헬스체크가 계속 타임아웃났다 (2026-08-25 배포 실패 원인).
 *
 * 기본은 Host 검증 없음(위 이유). 허용 Host를 제한하고 싶으면 환경변수
 * ALLOWED_HOSTS="mart-compare-mcp.onrender.com,localhost" 처럼 쉼표로 지정한다.
 * 주의: Render 헬스체크가 쓰는 Host 값을 확인하지 않고 켜면 헬스체크가 403으로 실패할 수 있다.
 */
const allowedHosts = (process.env.ALLOWED_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

const app = createMcpExpressApp({
  host: "0.0.0.0",
  ...(allowedHosts.length ? { allowedHosts } : {}),
});

app.post("/mcp", async (req: Request, res: Response) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

  // 정상/예외/연결 끊김 어느 경로로든 정리가 정확히 한 번만 실행되게 한다.
  // 리스너는 connect/handleRequest 보다 먼저 등록해야 일찍 닫힌 응답도 놓치지 않는다.
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    transport.close().catch((e) => console.error("transport 종료 오류:", e));
    server.close().catch((e) => console.error("server 종료 오류:", e));
  };
  res.on("close", cleanup);

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP 요청 처리 중 오류:", error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    } else if (!res.writableEnded) {
      // 이미 스트림이 시작된 응답은 새 오류 본문을 쓸 수 없으니 닫아서 클라이언트가 무한 대기하지 않게 한다
      res.end();
    }
    cleanup();
  }
});

// GET/DELETE는 세션 기반(SSE 재연결/명시적 종료) 기능인데 무상태 모드라 지원 안 함
const methodNotAllowed = (_req: Request, res: Response) => {
  res
    .status(405)
    .set("Allow", "POST")
    .json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed (stateless server)." },
      id: null,
    });
};
app.get("/mcp", methodNotAllowed);
app.delete("/mcp", methodNotAllowed);

// 제품 데이터가 실제로 로드·검증된 상태일 때만 ok (로딩 실패 시 503)
app.get("/health", async (_req, res) => {
  try {
    const products = await loadAllProducts();
    res.json({ status: "ok", products: products.length });
  } catch (error) {
    console.error("헬스체크 실패 - 제품 데이터 로딩 오류:", error);
    res.status(503).json({ status: "error", message: "product data unavailable" });
  }
});

const PORT = Number(process.env.PORT ?? 3000);

// 잘못된 제품 데이터는 요청을 받기 전에 기동 단계에서 실패시킨다
try {
  const products = await loadAllProducts();
  console.log(`제품 데이터 ${products.length}건 로드·검증 완료`);
} catch (error) {
  console.error("제품 데이터 로딩/검증 실패 - 서버를 시작하지 않음:", error);
  process.exit(1);
}

const httpServer = app.listen(PORT, () => {
  console.log(`mart-compare-mcp listening on port ${PORT} (endpoint: /mcp)`);
});

// SIGINT(로컬 Ctrl+C)와 SIGTERM(Docker/Render 종료 신호) 모두: 새 연결을 막고 진행 중 요청을 마무리한 뒤 종료
function shutdown(signal: string) {
  console.log(`${signal} 수신 - 서버 종료 중`);
  httpServer.close(() => process.exit(0));
  httpServer.closeIdleConnections();
  setTimeout(() => process.exit(0), 10_000).unref(); // 10초 안에 안 끝나면 강제 종료
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
