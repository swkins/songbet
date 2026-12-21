// 엣지 함수 묶기: node supabase/functions/soccer-lead-mock/build.mjs → index.ts (src/lib/flowSignal.ts를 같이 묶음 — 추천 계산을 고치면 다시 묶어 배포)
import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.dirname(fileURLToPath(import.meta.url))
await build({
  entryPoints: [path.join(dir, 'src/main.ts')], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022',
  outfile: path.join(dir, 'index.ts'), external: ['npm:*'], banner: { js: '// @ts-nocheck\n// 자동 생성 (build.mjs) — 직접 고치지 말고 src/main.ts·src/lib/flowSignal.ts를 고친 뒤 다시 묶는다' },
  logLevel: 'warning', charset: 'utf8',
})
