# Graph Report - mart-compare-mcp  (2026-12-15)

## Corpus Check
- 19 files · ~39,153 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 4 file(s) not represented in the graph (top: (none) 3, .example 1)

## Summary
- 101 nodes · 135 edges · 8 communities
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 1 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `834df45a`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- package.json
- loadProducts.ts
- compilerOptions
- services
- schema.ts
- ingestFoodSafetyKorea.ts
- mart-compare-mcp
- scripts

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 12 edges
2. `services` - 8 edges
3. `mart-compare-mcp` - 8 edges
4. `registerTools()` - 6 edges
5. `scripts` - 5 edges
6. `@modelcontextprotocol/sdk` - 5 edges
7. `ProductSpec` - 5 edges
8. `dotenv` - 4 edges
9. `listCategories()` - 4 edges
10. `findProducts()` - 4 edges

## Surprising Connections (you probably didn't know these)
- `4. 카테고리/제품 추가하는 법` --references--> `ProductSpec`  [INFERRED]
  README.md → src/data/schema.ts
- `registerTools()` --calls--> `fetchLiveData()`  [EXTRACTED]
  src/tools/compareProducts.ts → src/lib/liveData.ts
- `registerTools()` --calls--> `listCategories()`  [EXTRACTED]
  src/tools/compareProducts.ts → src/lib/loadProducts.ts
- `registerTools()` --calls--> `findProducts()`  [EXTRACTED]
  src/tools/compareProducts.ts → src/lib/loadProducts.ts
- `createServer()` --calls--> `registerTools()`  [EXTRACTED]
  src/server.ts → src/tools/compareProducts.ts

## Import Cycles
- None detected.

## Communities (8 total, 0 thin omitted)

### Community 0 - "package.json"
Cohesion: 0.11
Nodes (24): dependencies, dotenv@^17.4.2, express@^4.22.2, @modelcontextprotocol/sdk@^1.30.0, zod@^3.24.1, description, devDependencies, shx@^0.4.0 (+16 more)

### Community 1 - "loadProducts.ts"
Cohesion: 0.19
Nodes (11): @modelcontextprotocol/sdk, app, PORT, fetchLiveData(), __dirname, findProducts(), listCategories(), loadAllProducts() (+3 more)

### Community 2 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, module, moduleResolution, outDir, resolveJsonModule (+5 more)

### Community 3 - "services"
Cohesion: 0.18
Nodes (10): key, sync, services, dockerfilePath, envVars, healthCheckPath, name, plan (+2 more)

### Community 4 - "schema.ts"
Cohesion: 0.27
Nodes (8): 4. 카테고리/제품 추가하는 법, Certification, ComparedProduct, Country, LiveData, NutritionFact, ProductSpec, Source

### Community 5 - "ingestFoodSafetyKorea.ts"
Cohesion: 0.27
Nodes (9): AMT_NUM_LABELS, ApiBody, asArray(), __dirname, fetchPage(), FoodItem, main(), STAGING_DIR (+1 more)

### Community 6 - "mart-compare-mcp"
Cohesion: 0.25
Nodes (7): 1. 로컬 실행, 2. 구조, 3. 지금 상태에서 "가짜"/"미완성"인 부분 (중요), 5. 배포 (Render) - 완료, 6. PlayMCP 등록 절차 (2026-08 기준 확인한 내용), 7. 다음 단계 제안, mart-compare-mcp

### Community 7 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, ingest, start

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ProductSpec` connect `schema.ts` to `loadProducts.ts`?**
  _High betweenness centrality (0.122) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.10666666666666667 - nodes in this community are weakly interconnected._
- **Why does `4. 카테고리/제품 추가하는 법` connect `schema.ts` to `mart-compare-mcp`?**
  _High betweenness centrality (0.108) - this node is a cross-community bridge._
- **Should `compilerOptions` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._
- **Why does `dotenv` connect `package.json` to `loadProducts.ts`, `ingestFoodSafetyKorea.ts`?**
  _High betweenness centrality (0.106) - this node is a cross-community bridge._