import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { findProducts, listCategories } from "../lib/loadProducts.js";
import { fetchLiveData } from "../lib/liveData.js";
import type { ComparedProduct, ProductSpec } from "../data/schema.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** 검색/비교 응답에서 같은 규칙으로 검증 상태를 표현한다 */
function dataStatus(p: ProductSpec): "verified" | "unverified" | "unverified_no_sources" {
  if (!p.needsVerification) return "verified";
  return p.sources.length === 0 ? "unverified_no_sources" : "unverified";
}

function errorResult(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

export function registerTools(server: McpServer) {
  // 1) 카테고리 목록
  server.registerTool(
    "list_categories",
    {
      title: "비교 가능한 제품 카테고리 목록",
      description:
        "[마트 제품 비교] 현재 DB에 등록된 제품 카테고리 목록을 반환한다 (예: milk, water, canned-ham). 사용자가 어떤 카테고리를 비교할 수 있는지 모를 때 먼저 호출.",
      inputSchema: {},
      annotations: { title: "비교 가능한 제품 카테고리 목록", ...READ_ONLY },
    },
    async () => {
      const categories = await listCategories();
      return { content: [{ type: "text", text: JSON.stringify({ categories }, null, 2) }] };
    }
  );

  // 2) 제품 검색
  server.registerTool(
    "search_products",
    {
      title: "카테고리 내 제품 검색",
      description:
        "[마트 제품 비교] 카테고리(및 선택적으로 국가, 검색어)로 제품 목록을 찾는다. compare_products에 넘길 id를 확인할 때 사용.",
      inputSchema: {
        category: z.string().trim().min(1).describe("카테고리 id (예: 'milk', 'water', 'canned-ham')"),
        country: z.enum(["KR", "JP"]).optional().describe("국가 필터"),
        query: z.string().trim().optional().describe("제품명/브랜드 검색어"),
      },
      annotations: { title: "카테고리 내 제품 검색", ...READ_ONLY },
    },
    async ({ category, country, query }) => {
      const products = await findProducts({ category, country, query });
      const summary = products.map((p) => ({
        id: p.id,
        name: p.name,
        brand: p.brand,
        country: p.country,
        needsVerification: p.needsVerification,
        dataStatus: dataStatus(p),
      }));
      return { content: [{ type: "text", text: JSON.stringify({ products: summary }, null, 2) }] };
    }
  );

  // 3) 제품 비교 (핵심 툴) - 스펙은 DB에서 반환. 가격/리뷰는 아직 미지원(live 항상 null)
  server.registerTool(
    "compare_products",
    {
      title: "제품 N개 비교",
      description:
        "[마트 제품 비교] product_ids로 넘긴 제품들의 스펙(원산지/인증/영양정보)을 합쳐서 반환한다. " +
        "서로 다른 제품이 2개 이상 조회돼야 하며, 아니면 오류를 반환한다. " +
        "※ 현재 가격/리뷰 실시간 조회는 지원하지 않는다 (응답의 live 필드는 항상 null). " +
        "또한 제품 대부분은 출처 검증이 끝나지 않은 데이터이며 dataStatus 필드로 구분된다. " +
        "이 툴은 사실 데이터만 반환하고, 어떤 제품이 더 나은지에 대한 추천 문장은 만들지 않는다 - " +
        "추천 판단과 설명은 이 데이터를 받은 모델(호출한 AI)이 사용자 맥락에 맞게 작성해야 한다.",
      inputSchema: {
        product_ids: z
          .array(z.string().trim().min(1))
          .min(2)
          .describe("비교할 제품 id 목록 (search_products로 먼저 확인). 중복 제외 2개 이상 필요."),
      },
      annotations: { title: "제품 N개 비교", ...READ_ONLY },
    },
    async ({ product_ids }) => {
      // 중복 id 제거 (입력 순서 유지)
      const ids = [...new Set(product_ids)];
      const found = new Map((await findProducts({ ids })).map((p) => [p.id, p]));
      const products = ids.map((id) => found.get(id)).filter((p): p is ProductSpec => p !== undefined);
      const missing = ids.filter((id) => !found.has(id));

      if (products.length < 2) {
        return errorResult(
          `비교하려면 DB에 있는 서로 다른 제품 id가 2개 이상 필요함. 조회된 제품 ${products.length}개` +
            (missing.length ? `, 없는 id: ${missing.join(", ")}` : "") +
            (ids.length < product_ids.length ? " (중복 id는 하나로 취급됨)" : "") +
            ". search_products로 id를 먼저 확인할 것."
        );
      }

      const compared: ComparedProduct[] = await Promise.all(
        products.map(async (p) => ({ ...p, live: await fetchLiveData(p) }))
      );

      const result = {
        compared: compared.map((p) => ({ ...p, dataStatus: dataStatus(p) })),
        missingIds: missing.length ? missing : undefined,
        duplicateIdsIgnored: ids.length < product_ids.length ? true : undefined,
        note:
          "live 필드는 현재 항상 null (가격/리뷰 실시간 API 미연결, lib/liveData.ts 참고). " +
          "dataStatus가 unverified / unverified_no_sources인 제품은 출처 검증이 안 끝난 데이터이므로 " +
          "(검증 상태는 제품 단위), 그 제품의 값을 사실로 단정해 답변하지 말 것.",
      };

      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
