import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../server.js";
import { loadAllProducts } from "../lib/loadProducts.js";
import { productFileSchema } from "../data/schema.js";

const valid = {
  id: "t-1",
  name: "테스트",
  brand: "브랜드",
  country: "KR",
  category: "test",
  sources: [{ title: "t", url: "https://example.com", checkedAt: "2026-01-01" }],
  lastVerified: "2026-01-01",
  needsVerification: false,
};

test("운영 제품 데이터는 스키마를 통과하고 id가 유일하다", async () => {
  const products = await loadAllProducts();
  assert.ok(products.length > 0);
  assert.equal(new Set(products.map((p) => p.id)).size, products.length);
});

test("스키마: 정상 레코드 통과, 잘못된 레코드 거부", () => {
  assert.ok(productFileSchema.safeParse([valid]).success);
  assert.ok(!productFileSchema.safeParse([{ ...valid, country: "US" }]).success, "잘못된 국가");
  assert.ok(!productFileSchema.safeParse([{ ...valid, name: undefined }]).success, "필수 필드 누락");
  assert.ok(!productFileSchema.safeParse([{ ...valid, extra: 1 }]).success, "알 수 없는 필드");
  assert.ok(!productFileSchema.safeParse([{ ...valid, sources: [] }]).success, "검증 완료인데 출처 없음");
  assert.ok(productFileSchema.safeParse([{ ...valid, sources: [], needsVerification: true }]).success);
});

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  await server.connect(a);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(b);
  return client;
}
const text = (r: any) => r.content[0].text as string;

test("compare_products: 중복 id만 주면 오류", async () => {
  const c = await connect();
  const r: any = await c.callTool({ name: "compare_products", arguments: { product_ids: ["kr-water-samdasoo", "kr-water-samdasoo"] } });
  assert.equal(r.isError, true);
});

test("compare_products: 없는 id만 주면 오류", async () => {
  const c = await connect();
  const r: any = await c.callTool({ name: "compare_products", arguments: { product_ids: ["nope-1", "nope-2"] } });
  assert.equal(r.isError, true);
  assert.match(text(r), /nope-1/);
});

test("compare_products: 요청한 순서대로 반환하고 dataStatus를 붙인다", async () => {
  const c = await connect();
  const r: any = await c.callTool({ name: "compare_products", arguments: { product_ids: ["kr-water-icis", "kr-water-samdasoo"] } });
  assert.ok(!r.isError);
  const out = JSON.parse(text(r));
  assert.deepEqual(out.compared.map((p: any) => p.id), ["kr-water-icis", "kr-water-samdasoo"]);
  assert.deepEqual(out.compared.map((p: any) => p.dataStatus), ["unverified_no_sources", "verified"]);
});

test("compare_products: 일부만 없으면 비교는 하고 missingIds를 알린다", async () => {
  const c = await connect();
  const r: any = await c.callTool({ name: "compare_products", arguments: { product_ids: ["kr-water-icis", "kr-water-samdasoo", "nope"] } });
  assert.ok(!r.isError);
  assert.deepEqual(JSON.parse(text(r)).missingIds, ["nope"]);
});

test("search_products: 빈 category는 거부", async () => {
  const c = await connect();
  const r: any = await c.callTool({ name: "search_products", arguments: { category: "  " } });
  assert.equal(r.isError, true);
});
