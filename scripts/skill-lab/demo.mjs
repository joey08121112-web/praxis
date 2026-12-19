// 合成用户的确认只在内存模拟。无真实账号、外部工具、上架或自动安装。
import { fixture, interview, modelCases, nextRound } from './fixture.mjs'
import { localTrial, compare, compile, execute, digest } from './lifecycle.mjs'
import { guides } from './judgment.mjs'

const { store, id, agent } = await interview()
try {
  const trial = localTrial(store, agent, id)
  const { review } = trial.preview(fixture)
  const old = trial.begin(fixture, { confirmed: true, review })
  const wrong = compile(200)
  const negative = compare(old, wrong, fixture.val)
  const r = trial.evaluate()
  const pinned = trial.current().artifact
  const order = { domain: 'returns', gate: true, value: 110 }
  const candidate = trial.adopt({ confirmed: true, review: r.review })
  const oldResult = execute(trial.pinned(pinned), order)
  const newResult = execute(trial.current(), order)
  trial.begin(nextRound, { confirmed: true, review: trial.preview(nextRound).review })
  const { review: _localOnly, ...second } = trial.evaluate()
  const reverted = trial.rollback(candidate.artifact)
  trial.revoke()
  const predictions = Object.fromEntries([old, candidate, wrong].map(b => [b.rule.limit,
    Object.fromEntries([...fixture.train, ...fixture.val].map(r => [r.id, execute(b, r.input)]))]))
  const summary = { predictions, inputsDigest: digest([fixture, modelCases]), guides: await guides(),
    synthetic: true, old, candidate, wrong, suite: { ...fixture, ...modelCases }, validation: r.val, test: r.test,
    negative, second, pinned: oldResult, newResult, reverted: reverted.artifact === old.artifact
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(summary))
  else {
    console.log('合成采访 → 私有试跑（明确确认由演练模拟） → 仅用训练反馈提议变化')
    console.table([r.val, negative, r.test].map((s, i) => ({
      环节: ['选版 100 → 120', '反例 100 → 200', '留出 100 → 120'][i],
      旧版: s.old + '/' + s.total, 候选: s.correct + '/' + s.total,
      修正: s.fixed.length, 退步: s.regressed.join(', ') || '无'
    })))
    console.log('110 元且凭证齐全，旧快照给出「%s」，采纳后给出「%s」。', oldResult, newResult)
    console.log('第二轮 120 → 130，旧案例退步', second.regressions, '· 是否打开本轮留出题', !!second.test)
    console.log('回退到旧版', summary.reverted, '· 已撤销试跑。仅验证规则，未安装 Skill 或发布。')
    console.log('\n本次候选文件（SKILL.md）\n\n' + candidate.markdown)
  }
} finally { store.close() }
