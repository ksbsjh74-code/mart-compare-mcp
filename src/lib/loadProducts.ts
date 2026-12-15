import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { productFileSchema, type ProductSpec } from "../data/schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRODUCTS_DIR = path.join(__dirname, "..", "data", "products");

// 진행 중인 로딩 Promise를 공유한다 (동시 최초 호출 시 중복 로딩 방지). 실패하면 비워서 다음 호출에서 재시도.
let loading: Promise<ProductSpec[]> | null = null;

async function readAllProducts(): Promise<ProductSpec[]> {
  const files = (await readdir(PRODUCTS_DIR)).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    throw new Error(`제품 데이터 파일이 없음: ${PRODUCTS_DIR}`);
  }

  const all: ProductSpec[] = [];
  const seen = new Map<string, string>(); // id -> 파일명
  for (const file of files) {
    const raw = await readFile(path.join(PRODUCTS_DIR, file), "utf-8");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (e) {
      throw new Error(`${file}: JSON 파싱 실패 - ${(e as Error).message}`);
    }
    const parsed = productFileSchema.safeParse(json);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new Error(`${file}: 스키마 검증 실패 - ${first.path.join(".")}: ${first.message}`);
    }
    for (const p of parsed.data) {
      const dup = seen.get(p.id);
      if (dup) throw new Error(`${file}: 제품 id 중복 '${p.id}' (이미 ${dup}에 있음)`);
      seen.set(p.id, file);
      all.push(p);
    }
  }
  return all;
}

/** data/products/*.json 을 전부 읽고 zod로 검증해서 메모리에 캐싱. 서버 시작 시 한 번 호출해 두면 잘못된 데이터는 기동 단계에서 걸러진다. */
export function loadAllProducts(): Promise<ProductSpec[]> {
  if (!loading) {
    loading = readAllProducts().catch((err) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

export async function listCategories(): Promise<string[]> {
  const products = await loadAllProducts();
  return [...new Set(products.map((p) => p.category))];
}

export async function findProducts(opts: {
  category?: string;
  country?: string;
  ids?: string[];
  query?: string;
}): Promise<ProductSpec[]> {
  const products = await loadAllProducts();
  const idSet = opts.ids ? new Set(opts.ids) : null;
  const q = opts.query?.toLowerCase();
  return products.filter((p) => {
    if (opts.category && p.category !== opts.category) return false;
    if (opts.country && p.country !== opts.country) return false;
    if (idSet && !idSet.has(p.id)) return false;
    if (q && !`${p.name} ${p.brand}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
