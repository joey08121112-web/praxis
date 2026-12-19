// 输入为 model_probe.py 输出的合成预测。缺失、非枚举或非法结构都计错。
// 只去除包住整个回答的一个 JSON 代码围栏，绝不执行模型生成的代码。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { deepStrictEqual as equal } from 'node:assert/strict'
import { fixture, modelCases } from './fixture.mjs'
import { guides } from './judgment.mjs'
import { execute, compile, propose, digest, checkRuns } from './lifecycle.mjs'

const old = compile(100), candidate = propose(old, fixture.train)
const actions = ['进入快速复核', '主管复核', '补齐凭证', '补问条件', '不适用']
const suites = { test: fixture.test, natural: modelCases.natural }
const inputsDigest = digest([fixture, modelCases])
const probe = createHash('sha256').update(readFileSync(new URL('model_probe.py', import.meta.url))).digest('hex')
function normalize(raw) {
  const out = { weights: raw.weights, probe: raw.probe, inputsDigest: raw.inputsDigest, artifacts: raw.artifacts }
  for (const [key, rows] of Object.entries(suites)) {
    const set = raw[key]
    const variants = ['empty', 'old', 'candidate', 'facts']
    checkRuns(rows.map(r => r.id), variants, 1, variants.flatMap(variant =>
      Object.keys(set[variant]).map(id => ({ id, variant, run: 1 }))))
    out[key] = rows.map(({ id }) => {
      const tags = ['empty', 'old', 'candidate'].map(k => actions.includes(set[k][id]) ? set[k][id] : '无效')
      let facts = null
      try {
        const text = set.facts[id]
        const obj = JSON.parse(text.match(/^```json\s+([\s\S]+)\s+```$/)?.[1] || text)
        execute(candidate, obj) // Zod 只允许三个已知字段及严格取值
        facts = obj
      } catch {} // 保留无效行，分母不变
      return { id, tags, facts }
    })
  }
  checkRuns(modelCases.author.map(r => r.id), ['author'], 1,
    Object.keys(raw.interview).map(id => ({ id, variant: 'author', run: 1 })))
  out.author = modelCases.author.map(r => {
    const text = raw.interview[r.id]
    return text === 'null' ? null : /^[1-9]\d{0,3}$/.test(text) ? Number(text) : '无效'
  })
  checkRuns(modelCases.routing.map(r => r.id), ['first', 'second'], 1, raw.routing.flatMap((record, i) =>
    Object.keys(record).map(id => ({ id, variant: ['first', 'second'][i], run: 1 }))))
  out.routing = raw.routing.map((record, i) => {
    const names = i === 0 ? ['returns', 'shipping'] : ['shipping', 'returns']
    return modelCases.routing.map(({ id }) => {
      const tag = record[id]
      return tag === 'N' ? 'none' : names[['A', 'B'].indexOf(tag)] || 'invalid'
    })
  })
  const arms = ['none', 'record', 'volunteer']
  checkRuns(modelCases.judgment.map(r => r.id), arms, 1, raw.judgment.flatMap((record, i) =>
    Object.keys(record).map(id => ({ id, variant: arms[i], run: 1 }))))
  out.guides = raw.guides
  out.judgment = raw.judgment.map(record => modelCases.judgment.map(({ id }) =>
    ['先访谈', '先做样品', '转负责人', '补问'].includes(record[id]) ? record[id] : '无效'))
  return out
}
const raw = process.argv.includes('--capture')
const four = process.argv.includes('--4b')
const observationFile = four ? 'observations-4b.json' : 'observations.json'
const results = raw ? normalize(JSON.parse(readFileSync(0, 'utf8')))
  : JSON.parse(readFileSync(new URL(observationFile, import.meta.url)))
equal(results.weights, four ? '2a73c6c248601ab904e035548abd8e6abb65ea27dcb5f342fb0a8910eb44173f'
  : '392e8d466d56100ada00eb82031fb854297fc9e389b7d303eba3af114e87bce2')
equal(results.probe, probe)
equal(results.inputsDigest, inputsDigest)
equal(results.artifacts, { old: old.artifact, candidate: candidate.artifact })
equal(results.guides, (await guides()).map(b => b.artifact))
if (raw) {
  const lines = Object.entries(results).map(([k, v]) => {
    const json = Array.isArray(v) && typeof v[0] === 'object'
      ? '[\n    ' + v.map(row => JSON.stringify(row)).join(',\n    ') + '\n  ]' : JSON.stringify(v)
    return '  ' + JSON.stringify(k) + ': ' + json
  })
  console.log('{\n' + lines.join(',\n') + '\n}')
}
else {
  console.log('离线复算', four ? 'Qwen3-4B-Instruct-2507-4bit' : 'Qwen3-0.6B-4bit')
  for (const [group, cases] of Object.entries(suites)) {
    const records = results[group]
    equal(records.map(x => x.id), cases.map(x => x.id))
    const rows = cases.map(({ id, expected, input }, i) => {
      const { tags, facts } = records[i]
      const action = facts ? execute(candidate, facts) : '无效'
      const prev = facts ? execute(old, facts) : '无效'
      const error = ['domain', 'gate', 'value'].filter(k => facts?.[k] !== input[k])
      return { id, 标准: expected, 无规则: tags[0], 旧文本: tags[1], 新文本: tags[2],
        提取后旧规则: prev, 提取后新规则: action, 字段错: error.join(',') }
    })
    const correct = key => rows.filter(row => row[key] === row.标准).length
    const cols = ['无规则', '旧文本', '新文本', '提取后旧规则', '提取后新规则']
    console.table(rows)
    console.log(group, cols.map(k => k + ' ' + correct(k) + '/' + cases.length).join('，'))
  }
  equal(results.author.length, modelCases.author.length)
  const failed = modelCases.author.filter((r, i) => r.expected !== results.author[i])
  console.log('访谈上限提取', results.author.length - failed.length, '/', results.author.length, '错误', failed.map(r => r.id))
  equal(results.routing.length, 2)
  const cases = modelCases.routing
  for (const [i, tags] of results.routing.entries()) {
    equal(tags.length, cases.length)
    const count = fn => cases.filter((c, j) => fn(c.expected, tags[j])).length
    console.log(i ? '退货排第二' : '退货排第一', {
      完全选对: count((gold, tag) => gold === tag), 总数: cases.length,
      正确触发: count((gold, tag) => gold === 'returns' && tag === 'returns'),
      误触发: count((gold, tag) => gold !== 'returns' && tag === 'returns'),
      漏触发: count((gold, tag) => gold === 'returns' && tag !== 'returns'),
      无效: count((_, tag) => tag === 'invalid')
    })
  }
  console.log('换序后结果改变', cases.filter((_, j) => results.routing[0][j] !== results.routing[1][j]).length)
  const items = modelCases.judgment
  equal(results.judgment.map(a => a.length), Array(3).fill(items.length))
  const [empty, a, b] = results.judgment
  const matched = (tags, index) => items.filter((r, i) => tags[i] === r.expected[index]).length
  console.log('作者 A、B 分别命中', { 无能力: [matched(empty, 0), matched(empty, 1)],
    对应能力: [matched(a, 0), matched(b, 1)], 互换能力: [matched(b, 0), matched(a, 1)], 各组题数: items.length })
  for (const different of [true, false]) {
    const idx = items.map((r, i) => i).filter(i => (items[i].expected[0] !== items[i].expected[1]) === different)
    const both = idx.filter(i => items[i].expected[0] === a[i] && items[i].expected[1] === b[i])
    console.log(different ? '应不同' : '应相同', '两方均命中', both.length, '/', idx.length)
  }
}
