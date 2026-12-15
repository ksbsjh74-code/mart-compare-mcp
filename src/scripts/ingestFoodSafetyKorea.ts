/**
 * 식품의약품안전처_식품영양성분DB정보 Open API 수집 스크립트 (로컬 전용, 서버 런타임과 무관)
 *
 * ⚠️ 2026-08-21 수정: 이전 버전은 오래된 블로그 예제(I2790, NUTR_CONT1~9 필드)를 기준으로
 * 작성했었는데, 실제로 공공데이터포털(data.go.kr)에서 브라우저로 API 명세를 직접 확인해보니
 * 그 엔드포인트가 아니었음. 아래가 실제로 확인한 정식 스펙:
 *
 * - 신청처: https://www.data.go.kr/data/15127578/openapi.do (공공데이터포털 - 식약처 사이트 자체 검색 아님)
 * - Base URL: https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo02 (https 응답 확인: 2026-12-16, 키 없이 401)
 * - 엔드포인트: GET /getFoodNtrCpntDbInq02
 * - 요청 파라미터: serviceKey, type(json), FOOD_NM_KR(식품명), MAKER_NM(제조사),
 *   FOOD_CAT1_NM(식품대분류), pageNo, numOfRows 등
 * - 응답: { header: { resultCode }, body: { items, totalCount, pageNo, numOfRows } }
 *   resultCode가 '00'이 아니면 에러. items는 배열이거나, 1건이면 객체 하나이거나, { item: ... } 로
 *   한 번 더 감싸져 올 수 있어서 세 형태 모두 처리한다 (README에 적힌 응답 확인 이력과 코드가 달랐던 부분).
 * - 영양성분 필드명은 AMT_NUM1~157. 이 매핑표는 공식 문서(엑셀)에 있는데 브라우저로는 바로 못 열어봐서,
 *   같은 API를 이미 구현해둔 오픈소스(ISC 라이선스) 프로젝트의 매핑 코드로 교차 확인함:
 *   https://github.com/slicequeue/k-mfds-fooddb-mcp-server (src/external/mfds/types/AmtNumDataType.ts)
 *   단 AMT_NUM23/24(포화/트랜스지방산)는 값 이상이 확인돼서 변환하지 않는다 (README §3).
 *
 * 사용법:
 *   FOODSAFETY_API_KEY=발급받은키 npx tsx src/scripts/ingestFoodSafetyKorea.ts 우유 milk [식품대분류명] [--force]
 *   이미 같은 카테고리 초안이 있으면 --force 없이는 덮어쓰지 않는다 (수동 검수 내용 보호).
 */

import "dotenv/config";
import { writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_DIR = path.join(__dirname, "..", "data", "staging");

const API_BASE = "https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo02";
const REQUEST_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 200;
const MAX_PAGES = 50; // 안전장치: 비정상 totalCount로 무한 루프 방지

// AMT_NUM 매핑 - 우리 비교에 필요한 핵심 항목만 (전체 157개 중 일부).
// 출처: https://github.com/slicequeue/k-mfds-fooddb-mcp-server (ISC License)
const AMT_NUM_LABELS: Record<string, string> = {
  AMT_NUM1: "열량(kcal)",
  AMT_NUM3: "단백질(g)",
  AMT_NUM4: "지방(g)",
  AMT_NUM6: "탄수화물(g)",
  AMT_NUM7: "당류(g)",
  AMT_NUM8: "식이섬유(g)",
  AMT_NUM13: "나트륨(mg)",
  AMT_NUM22: "콜레스테롤(mg)",
  // AMT_NUM23/24(포화/트랜스지방산)는 공식 매핑 미확인 + 원본 값 이상(포화지방>총지방)이라 변환하지 않는다. README §3 참고.
};

/** 실패 유형을 구분해서 사용자에게 보여주기 위한 에러 */
export class IngestError extends Error {
  constructor(
    public kind: "network" | "timeout" | "http" | "json" | "structure" | "api" | "save" | "usage",
    message: string
  ) {
    super(message);
  }
}

export interface FoodItem {
  FOOD_CD: string;
  FOOD_NM_KR: string;
  MAKER_NM?: string;
  SERVING_SIZE?: string;
  SUB_REF_NAME?: string;
  NATION_NM?: string; // 원산지국명
  IMP_YN?: string; // 수입여부
  RESEARCH_YMD?: string;
  [amtNum: string]: string | undefined; // AMT_NUM1..157
}

const foodItemSchema = z
  .object({ FOOD_CD: z.string().min(1), FOOD_NM_KR: z.string().min(1) })
  .passthrough();

const apiResponseSchema = z.object({
  header: z.object({ resultCode: z.string(), resultMsg: z.string().optional() }),
  body: z
    .object({
      items: z.unknown().optional(),
      totalCount: z.union([z.string(), z.number()]).optional(),
    })
    .optional(),
});

/** items가 배열 / 단일 객체 / { item: 배열|객체 } 중 어느 형태로 와도 배열로 편다. 필수 필드가 없으면 구조 오류. */
function normalizeItems(raw: unknown): FoodItem[] {
  if (raw == null || raw === "") return [];
  let list: unknown = raw;
  if (!Array.isArray(raw) && typeof raw === "object" && "item" in (raw as object)) {
    list = (raw as { item: unknown }).item;
  }
  const arr = Array.isArray(list) ? list : [list];
  return arr.map((x, i) => {
    const parsed = foodItemSchema.safeParse(x);
    if (!parsed.success) {
      throw new IngestError("structure", `items[${i}] 형식 이상 (FOOD_CD/FOOD_NM_KR 없음) - 응답 구조가 달라졌을 수 있음`);
    }
    return parsed.data as FoodItem;
  });
}

/** 응답 JSON 검증 + 정규화. 정상적인 0건과 구조 오류를 구분한다 (body가 아예 없으면 구조 오류). */
export function parseApiResponse(data: unknown): { items: FoodItem[]; totalCount: number } {
  const parsed = apiResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new IngestError("structure", "응답에 header.resultCode가 없음 - 예상과 다른 응답 구조");
  }
  const { header, body } = parsed.data;
  if (header.resultCode !== "00") {
    throw new IngestError("api", `API 오류: ${header.resultCode} ${header.resultMsg ?? ""}`.trim());
  }
  if (!body) {
    throw new IngestError("structure", "정상 코드(00)인데 body가 없음 - 0건이 아니라 응답 구조 이상으로 처리");
  }
  const totalCount = Number(body.totalCount ?? 0);
  if (!Number.isFinite(totalCount)) {
    throw new IngestError("structure", `totalCount가 숫자가 아님: ${String(body.totalCount)}`);
  }
  return { items: normalizeItems(body.items), totalCount };
}

async function fetchPage(
  apiKey: string,
  foodNameKr: string,
  pageNo: number,
  numOfRows: number,
  foodCat1Nm?: string
) {
  const params = new URLSearchParams({
    serviceKey: apiKey,
    type: "json",
    FOOD_NM_KR: foodNameKr,
    DB_CLASS_NM: "상용제품", // 레시피/조리식품 평균값(품목대표) 제외, 실제 판매 제품만
    pageNo: String(pageNo),
    numOfRows: String(numOfRows),
  });
  if (foodCat1Nm) params.set("FOOD_CAT1_NM", foodCat1Nm);
  const url = `${API_BASE}/getFoodNtrCpntDbInq02?${params.toString()}`;

  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (e) {
    // 에러 객체에 serviceKey가 들어간 URL이 섞여 나오지 않도록 메시지만 쓴다
    if ((e as Error).name === "TimeoutError") {
      throw new IngestError("timeout", `API 응답 시간 초과 (${REQUEST_TIMEOUT_MS / 1000}초)`);
    }
    throw new IngestError("network", `API 통신 실패: ${(e as Error).message}`);
  }
  if (!res.ok) {
    throw new IngestError("http", `API 호출 실패: HTTP ${res.status}`);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new IngestError("json", "API 응답이 JSON이 아님 (인증키/요청 오류 시 XML이 올 수 있음)");
  }
  return parseApiResponse(json);
}

export function toDraftSpec(row: FoodItem, category: string, today = new Date().toISOString().slice(0, 10)) {
  const values: Record<string, string> = {};
  for (const [code, label] of Object.entries(AMT_NUM_LABELS)) {
    const v = row[code];
    if (v && v.trim() !== "") values[label] = v;
  }

  return {
    id: `draft-${row.FOOD_CD}`,
    name: row.FOOD_NM_KR,
    brand: row.MAKER_NM?.trim() || "(제조사 미기재 - 확인 필요)",
    country: "KR" as const,
    category,
    origin: row.NATION_NM || undefined,
    nutrition: {
      basis: row.SERVING_SIZE ? `${row.SERVING_SIZE}당` : "제공량 미기재",
      values,
    },
    notes: [
      "식약처 식품영양성분DB(FoodNtrCpntDbInfo02) 자동 수집 - 인증/수상 등 차별점 정보는 없음, 별도로 채워야 함",
      row.IMP_YN ? `수입여부: ${row.IMP_YN}` : undefined,
      row.SUB_REF_NAME ? `원 출처 표기: ${row.SUB_REF_NAME}` : undefined,
    ].filter(Boolean),
    sources: [
      {
        title: `식약처 식품영양성분DB - ${row.FOOD_NM_KR} (FOOD_CD: ${row.FOOD_CD})`,
        url: "https://www.data.go.kr/data/15127578/openapi.do",
        checkedAt: today,
      },
    ],
    // 자동 수집일(UTC)만 기록한다. lastVerified(사람이 검증한 날짜)는 검수 후 직접 채울 것.
    collectedAt: today,
    needsVerification: true, // 사람이 브랜드/카테고리 매핑 확인 전까지는 항상 true
  };
}

async function exists(p: string) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const apiKey = process.env.FOODSAFETY_API_KEY;
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const [query, category, foodCat1Nm] = args.filter((a) => a !== "--force");

  if (!apiKey) {
    throw new IngestError("usage", "환경변수 FOODSAFETY_API_KEY가 필요함. https://www.data.go.kr/data/15127578/openapi.do 에서 활용신청 후 발급.");
  }
  if (!query || !category) {
    throw new IngestError(
      "usage",
      "사용법: npx tsx src/scripts/ingestFoodSafetyKorea.ts <검색어> <카테고리id> [식품대분류명] [--force]\n" +
        '예시:   npx tsx src/scripts/ingestFoodSafetyKorea.ts 두부 tofu "두부류 또는 묵류"'
    );
  }

  const outPath = path.join(STAGING_DIR, `${category}.draft.json`);
  if (!force && (await exists(outPath))) {
    throw new IngestError("usage", `${outPath} 가 이미 있음. 검수 중인 초안을 보호하려고 중단함. 덮어쓰려면 --force`);
  }

  console.log(`"${query}" 검색 중... (카테고리: ${category}${foodCat1Nm ? `, 대분류: ${foodCat1Nm}` : ""})`);

  const all: FoodItem[] = [];
  let totalCount = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await fetchPage(apiKey, query, page, PAGE_SIZE, foodCat1Nm);
    totalCount = r.totalCount;
    all.push(...r.items);
    console.log(`  페이지 ${page}: ${r.items.length}건 (누적 ${all.length}/${totalCount})`);
    if (r.items.length === 0 || all.length >= totalCount) break;
    if (page === MAX_PAGES) console.warn(`  ⚠️ 최대 ${MAX_PAGES}페이지에서 중단 - 일부만 수집됨`);
  }

  // 같은 FOOD_CD가 페이지 경계에서 중복될 수 있어 제거
  const unique = [...new Map(all.map((r) => [r.FOOD_CD, r])).values()];
  if (unique.length === 0) {
    // 정상 0건이어도 기존 파일을 비우지 않는다
    console.log("검색 결과 0건 - 파일을 쓰지 않음");
    return;
  }
  console.log(`전체 ${totalCount}건 중 ${unique.length}건 수신 (중복 제거 후)`);

  const drafts = unique.map((r) => toDraftSpec(r, category));
  try {
    await mkdir(STAGING_DIR, { recursive: true });
    await writeFile(outPath, JSON.stringify(drafts, null, 2), "utf-8");
  } catch (e) {
    throw new IngestError("save", `초안 저장 실패: ${(e as Error).message}`);
  }

  console.log(`초안 ${drafts.length}건 저장: ${outPath}`);
  console.log(`수집 조건: 검색어=${query}, 카테고리=${category}, 대분류=${foodCat1Nm ?? "(없음)"}, 수집일(UTC)=${drafts[0].collectedAt}`);
  console.log("→ 이 파일을 검토해서 쓸만한 항목만 src/data/products/ 로 옮길 것 (브랜드명 정리, 인증/특징 보강 필요).");
}

// 테스트에서 import 할 때는 main()을 실행하지 않는다
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    if (err instanceof IngestError) {
      console.error(`[${err.kind}] ${err.message}`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });
}
