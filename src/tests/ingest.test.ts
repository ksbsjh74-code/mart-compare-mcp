import { test } from "node:test";
import assert from "node:assert/strict";
import { parseApiResponse, toDraftSpec, IngestError } from "../scripts/ingestFoodSafetyKorea.js";

const item = { FOOD_CD: "P1", FOOD_NM_KR: "두부", AMT_NUM4: "2.6", AMT_NUM23: "9", AMT_NUM24: "9" };
const ok = (items: unknown, totalCount = 1) => ({ header: { resultCode: "00" }, body: { items, totalCount } });

test("items가 배열 / 단일 객체 / {item} 어느 형태여도 배열로 편다", () => {
  assert.equal(parseApiResponse(ok([item])).items.length, 1);
  assert.equal(parseApiResponse(ok(item)).items.length, 1);
  assert.equal(parseApiResponse(ok({ item: [item, item] }, 2)).items.length, 2);
  assert.equal(parseApiResponse(ok({ item })).items.length, 1);
});

test("정상 0건은 빈 배열, body 없음/필수 필드 없음/에러 코드는 오류", () => {
  assert.deepEqual(parseApiResponse(ok(undefined, 0)), { items: [], totalCount: 0 });
  assert.throws(() => parseApiResponse({ header: { resultCode: "00" } }), (e: any) => e instanceof IngestError && e.kind === "structure");
  assert.throws(() => parseApiResponse(ok({ foo: 1 })), (e: any) => e.kind === "structure");
  assert.throws(() => parseApiResponse({ header: { resultCode: "30", resultMsg: "SERVICE KEY" } }), (e: any) => e.kind === "api");
  assert.throws(() => parseApiResponse("<xml/>"), (e: any) => e.kind === "structure");
});

test("초안: 포화/트랜스지방산은 변환하지 않고, lastVerified 없이 collectedAt만 기록", () => {
  const d = toDraftSpec(item, "tofu", "2026-12-16");
  assert.deepEqual(Object.keys(d.nutrition.values), ["지방(g)"]);
  assert.equal(d.collectedAt, "2026-12-16");
  assert.ok(!("lastVerified" in d));
  assert.equal(d.needsVerification, true);
});
