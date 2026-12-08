// 단위 검수용 — src/lib의 TypeScript 모듈을 그 자리에서 옮겨(transpile) 불러온다. 상대 경로·"@/lib/…" 가져오기를 따라가며 함께 옮긴다.
//   const { computeProductMetrics } = await loadLib("analytics.ts");
// 순수 계산 모듈 전용 (React·브라우저 API를 쓰는 모듈은 대상이 아님). 브라우저·빌드 불필요.
import { createRequire } from "module";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, relative, resolve } from "path";

const ROOT = process.cwd();
const LIB = join(ROOT, "src/lib");
const ts = createRequire(join(ROOT, "package.json"))("typescript");
const OUT = mkdtempSync(join(tmpdir(), "miryeo-lib-"));
const done = new Map(); // 원본 절대 경로 → 옮긴 파일 경로

function resolveSource(fromFile, spec) {
  const base = spec.startsWith("@/lib/") ? join(LIB, spec.slice(6)) : spec.startsWith(".") ? resolve(dirname(fromFile), spec) : null;
  if (!base) return null; // 패키지 가져오기는 그대로 둔다
  for (const cand of [`${base}.ts`, join(base, "index.ts"), base]) if (existsSync(cand) && cand.endsWith(".ts")) return cand;
  return null;
}

function emit(file) {
  if (done.has(file)) return done.get(file);
  const target = join(OUT, relative(LIB, file)).replace(/\.ts$/, ".mjs");
  done.set(file, target);
  let code = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false } }).outputText;
  code = code.replace(/(from\s+|import\s*\(\s*)"([^"]+)"/g, (all, head, spec) => {
    const src = resolveSource(file, spec);
    if (!src) return all;
    let rel = relative(dirname(target), emit(src));
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return `${head}"${rel}"`;
  });
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, code);
  return target;
}

/** src/lib 기준 경로 (예: "analytics.ts", "data/select-all.ts") */
export async function loadLib(name) {
  return import(emit(join(LIB, name)));
}
