#!/usr/bin/env bun
/**
 * Airtable 베이스 만들기 — 표·칸·링크까지 한 번에
 *
 * Usage:
 *   bun run scripts/create-base.ts --name "내 행사" --tables '<json>' [--workspace wspXXX] [--save] [--dry-run]
 *   --tables 대신 --tables @tables.json 처럼 파일도 됨 (윈도우 PowerShell 따옴표 문제 피하기)
 *
 * --workspace 없으면 .env 의 AIRTABLE_WORKSPACE_ID 를 쓴다 (에어테이블 워크스페이스 주소의 wsp… 부분)
 * --save 면 만든 베이스 ID를 스킬 폴더 .env 의 AIRTABLE_BASE_ID 로 저장한다 (있으면 바꿈)
 *
 * tables 모양 — 첫 칸이 대표 칸(primary). 다른 표를 잇는 칸은 options.linkedTable 에 "표 이름"을 쓴다:
 *   [
 *     {"name":"이벤트","fields":[{"name":"제목","type":"singleLineText"},
 *       {"name":"시작일시","type":"dateTime","options":{"timeZone":"Asia/Seoul","dateFormat":{"name":"iso"},"timeFormat":{"name":"24hour"}}},
 *       {"name":"참여금액","type":"currency","options":{"precision":0,"symbol":"₩"}}]},
 *     {"name":"이벤트신청","fields":[{"name":"전화번호","type":"phoneNumber"},{"name":"이메일","type":"email"},
 *       {"name":"신청프로그램","type":"multipleRecordLinks","options":{"linkedTable":"이벤트"}}]}
 *   ]
 *
 * 링크 칸은 베이스를 만들 때 같이 못 넣는다(상대 표 ID가 아직 없음) → 베이스를 먼저 만들고 표 ID를 받아 createField 로 붙인다.
 * 필요한 토큰 권한: schema.bases:write (토큰 Access 에 그 워크스페이스가 들어 있어야 함)
 */
import './lib/load-env'
import { SKILL_ENV_PATH } from './lib/load-env'
import { createField } from './lib/airtable'
import { readFileSync, writeFileSync, existsSync } from 'fs'

const args = process.argv.slice(2)
const getArg = (n: string) => { const i = args.indexOf(`--${n}`); return i !== -1 ? args[i + 1] : undefined }
const has = (n: string) => args.includes(`--${n}`)

const name = getArg('name')
const tablesArg = getArg('tables')
const workspaceId = getArg('workspace') || process.env.AIRTABLE_WORKSPACE_ID
const apiKey = process.env.AIRTABLE_API_KEY

if (!name || !tablesArg) {
  console.error('Usage: bun run scripts/create-base.ts --name "<베이스 이름>" --tables \'<json>\' [--workspace wspXXX] [--save] [--dry-run]')
  process.exit(1)
}
if (!workspaceId || !workspaceId.startsWith('wsp')) {
  console.error('Error: 워크스페이스 ID가 필요해 — --workspace wspXXX 또는 .env 에 AIRTABLE_WORKSPACE_ID=wspXXX')
  process.exit(1)
}
if (!apiKey && !has('dry-run')) {
  console.error('Error: AIRTABLE_API_KEY 가 없어 — 스킬 폴더 .env 에 넣어줘')
  process.exit(1)
}

type Field = { name: string; type: string; options?: Record<string, unknown>; description?: string }
type Table = { name: string; description?: string; fields: Field[] }
const raw = tablesArg.startsWith('@') ? readFileSync(tablesArg.slice(1), 'utf8') : tablesArg
const tables: Table[] = JSON.parse(raw)
if (!Array.isArray(tables) || !tables.length) { console.error('Error: tables 는 표 1개 이상인 배열'); process.exit(1) }

const isLink = (f: Field) => f.type === 'multipleRecordLinks'
for (const t of tables) {
  if (!t.fields?.length) { console.error(`Error: 「${t.name}」 표에 칸이 없어`); process.exit(1) }
  if (isLink(t.fields[0])) { console.error(`Error: 「${t.name}」 첫 칸(대표 칸)은 링크 칸이 될 수 없어`); process.exit(1) }
  for (const f of t.fields.filter(isLink)) {
    const target = (f.options as { linkedTable?: string } | undefined)?.linkedTable
    if (!target || !tables.some((x) => x.name === target)) { console.error(`Error: 「${t.name}.${f.name}」 linkedTable 「${target}」 표가 tables 안에 없어`); process.exit(1) }
  }
}

// 1단계: 링크 칸 뺀 표들로 베이스 만들기
const body = { name, workspaceId, tables: tables.map((t) => ({ name: t.name, ...(t.description ? { description: t.description } : {}), fields: t.fields.filter((f) => !isLink(f)) })) }
const links = tables.flatMap((t) => t.fields.filter(isLink).map((f) => ({ table: t.name, field: f })))

if (has('dry-run')) {
  console.log('[dry-run] 1) 베이스 만들기 요청 몸통')
  console.log(JSON.stringify(body, null, 2))
  for (const l of links) console.log(`[dry-run] 2) 「${l.table}」에 링크 칸 「${l.field.name}」 → 「${(l.field.options as { linkedTable: string }).linkedTable}」`)
  process.exit(0)
}

const r = await fetch('https://api.airtable.com/v0/meta/bases', {
  method: 'POST',
  headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const base = await r.json().catch(() => ({})) as { id: string; tables: Array<{ id: string; name: string }> }
if (!r.ok) {
  console.error(`Error ${r.status}:`, JSON.stringify(base, null, 2))
  if (r.status === 401 || r.status === 403 || r.status === 404 || r.status === 422) console.error('→ 토큰 권한에 schema.bases:write 가 있는지, 토큰 Access 에 이 워크스페이스(또는 모든 워크스페이스)가 들어 있는지, 워크스페이스 ID가 맞는지 봐줘')
  process.exit(1)
}
const idOf = Object.fromEntries(base.tables.map((t) => [t.name, t.id]))
console.log(`✓ 베이스 「${name}」 ${base.id}`)
for (const t of base.tables) console.log(`  ✓ 표 「${t.name}」 ${t.id}`)

// 2단계: 링크 칸
for (const l of links) {
  const { linkedTable, ...rest } = l.field.options as Record<string, unknown> & { linkedTable: string }
  try {
    await createField(idOf[l.table], { name: l.field.name, type: 'multipleRecordLinks', ...(l.field.description ? { description: l.field.description } : {}), options: { ...rest, linkedTableId: idOf[linkedTable] } }, base.id)
  } catch (e) {
    console.error(`Error: 링크 칸 「${l.table}.${l.field.name}」 실패 — 베이스는 만들어졌으니 create-field.ts 로 다시 붙여줘\n`, (e as Error).message)
    process.exit(1)
  }
  console.log(`  ✓ 링크 칸 「${l.table}.${l.field.name}」 → 「${linkedTable}」 (반대편 「${linkedTable}」에도 칸이 저절로 생겨요)`)
}

if (has('save')) {
  const line = `AIRTABLE_BASE_ID=${base.id}`
  let env = existsSync(SKILL_ENV_PATH) ? readFileSync(SKILL_ENV_PATH, 'utf8') : ''
  env = /^AIRTABLE_BASE_ID=.*$/m.test(env) ? env.replace(/^AIRTABLE_BASE_ID=.*$/m, line) : env.replace(/\n?$/, '\n') + line + '\n'
  writeFileSync(SKILL_ENV_PATH, env)
  console.log('✓ .env 에 AIRTABLE_BASE_ID 저장 — 다음은 sync-schema.ts 로 표 구조 동기화')
}
console.log(`주소: https://airtable.com/${base.id}`)
