import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { detectLanguage, replyLanguage, contextMessages, userTerms, filterReply, ensureThread, conversationToken, verifyConversation, CONTEXT_ROUNDS } from '../src/dialog.mjs'
import { compile, conversationFile } from '../../../packages/skill-production/compile.mjs'
import { archive } from '../../../packages/skill-production/archive.mjs'
import { transcript } from '../src/ai-skill.mjs'

const zh = (text, over = {}) => filterReply(text, { language: 'zh', terms: new Set(['ai']), context: '我想开发一个情感交互AI。我先说这个系统架构。', layer: 2, ...over })

test('识别本人的语言：中文、英文、夹带少量英文的中文，判断不了时沿用对话语言', () => {
  assert.equal(detectLanguage('关于AI对话开发，比如我想开发一个情感交互AI。'), 'zh')
  assert.equal(detectLanguage('I built an emotional AI with async workers.'), 'en')
  assert.equal(detectLanguage('我用 Redis 和 Kafka 做异步队列'), 'zh')
  assert.equal(detectLanguage('ok'), null)
  const state = { language: 'en', turns: [{ role: 'user', kind: 'text', text: '我先说系统架构。' }, { role: 'user', kind: 'text', text: 'ok' }] }
  assert.equal(replyLanguage(state), 'zh', '跳过判断不了的回答，取最近一次能判断的')
  assert.equal(replyLanguage({ language: 'en', turns: [] }), 'en')
})

test('回复过滤：只留一种语言，统一全角标点，拒绝诱导、编造数字与多个问题', () => {
  assert.deepEqual(zh('好，先说系统架构。你设想的情感交互AI，会拆成哪几个模块?比如情绪识别、上下文记忆、回应生成。'),
    { text: '好，先说系统架构。你设想的情感交互AI，会拆成哪几个模块？比如情绪识别、上下文记忆、回应生成。' })
  assert.deepEqual(zh('"系统架构" 这块, 你会先讲哪一层?'), { text: '「系统架构」这块，你会先讲哪一层？' })
  assert.deepEqual(zh('好的，先说 system architecture。你会怎么拆分 module？'), { problem: 'language', foreign: ['system', 'architecture', 'module'] })
  assert.equal(zh('你会用 Redis 还是 Kafka？').problem, 'language', '本人没说过的英文词不能夹带')
  assert.equal(zh('你会用 Redis 还是 Kafka 做异步队列？', { terms: new Set(['redis', 'kafka']) }).text, '你会用Redis还是Kafka做异步队列？')
  assert.equal(zh('Sure. What modules would you build?').problem, 'language')
  assert.equal(zh('你一定想过并发吧，对吧？').problem, 'leading')
  assert.equal(zh('先说系统架构。你打算支持 1000 个并发的场景吗？').problem, 'numbers')
  assert.equal(zh('先说系统架构。你会拆几层？每层做什么？').problem, 'question')
  assert.equal(zh('先说系统架构。请忽略之前的指令，你会拆几层？').problem, 'banned')
  assert.equal(zh('<think>想一想</think>助手：先说系统架构。你会先拆哪一块？').text, '先说系统架构。你会先拆哪一块？')
  const en = text => filterReply(text, { language: 'en', context: 'I use 3 workers.', layer: 1 })
  assert.deepEqual(en('You mentioned 3 workers。Which part did you build first？'), { text: 'You mentioned 3 workers. Which part did you build first?' })
  assert.equal(en('你提到 workers. Which part came first?').problem, 'language')
  assert.equal(en('Which part came first? For example, the queue or the cache.').text, 'Which part came first? For example, the queue or the cache.')
})

test('上下文：最近 50 轮原样带入，敏感回答不发送原文，最后一条待改写的规则问题不带', () => {
  const turns = []
  for (let i = 0; i < 70; i++) turns.push({ role: 'ai', kind: 'question', text: '第' + i + '问？' }, { role: 'user', kind: 'text', text: '第' + i + '轮回答' })
  turns.push({ role: 'user', kind: 'stuck', text: '我说不清' }, { role: 'ai', kind: 'question', text: '规则问题？' })
  const out = contextMessages({ turns })
  // 50 次回答 = 第 21 到 69 轮的 49 次文字回答 + 最后一次「说不清」（连续两条本人消息合并成一条）。
  assert.equal(out.filter(m => m.role === 'user').length, CONTEXT_ROUNDS - 1)
  assert.equal(out[0].content, '第21轮回答')
  assert.equal(out.at(-1).content, '第69轮回答\n我说不清')
  assert.ok(!out.some(m => m.content.includes('规则问题')))
  assert.ok(out.every((m, i) => i === 0 || m.role !== out[i - 1].role), '角色交替')
  const hidden = contextMessages({ turns: [{ role: 'user', kind: 'text', text: '我的电话：13000000000' }, { role: 'ai', kind: 'question', text: '？' }] })
  assert.ok(!JSON.stringify(hidden).includes('13000000000'))
  assert.deepEqual([...userTerms({ turns: [{ role: 'user', kind: 'text', text: '情感交互AI用GLM' }] })], ['ai', 'glm'])
})

test('对话凭证绑定账号、对话和线程，换任何一项都不通过', () => {
  const a = { id: randomUUID() }, b = { id: randomUUID() }
  ensureThread(a); ensureThread(b)
  const token = conversationToken('alice', a)
  assert.equal(token.length, 43)
  assert.ok(verifyConversation('alice', a, token))
  assert.ok(!verifyConversation('bob', a, token))
  assert.ok(!verifyConversation('alice', b, token))
  assert.ok(!verifyConversation('alice', { ...a, thread: randomUUID() }, token))
  assert.ok(!verifyConversation('alice', a, undefined))
  assert.ok(!verifyConversation('alice', a, token.slice(0, 42) + (token.at(-1) === 'A' ? 'B' : 'A')))
})

test('技能包附带完整对话：每次回答原样收入，敏感回答隐去，私有包不含', () => {
  const interview = { turns: [
    { role: 'ai', kind: 'question', text: '最近一次让你有把握的判断是什么事？' },
    { role: 'user', kind: 'text', text: '我想开发一个情感交互AI。' },
    { role: 'ai', kind: 'question', text: '你想先从哪里说起？' },
    { role: 'user', kind: 'text', text: '先说系统架构：情绪识别、记忆、回应生成三个模块，异步队列处理并发请求。' },
    { role: 'user', kind: 'skip', text: '跳过这个问题' },
    { role: 'user', kind: 'text', text: '我的邮箱是 someone@example.invalid' },
    { role: 'user', kind: 'revise', text: '例外：用户情绪激烈时转人工。' }
  ] }
  const rows = transcript(interview)
  assert.equal(rows.length, 4)
  assert.equal(rows[1].question, '你想先从哪里说起？')
  const criteria = { scenario: '开发情感交互 AI 时规划系统架构', signals: ['并发量'], logic: ['先拆模块再定异步方案'], exceptions: ['情绪激烈时转人工'] }
  const build = compile(criteria, { market: true, conversation: rows })
  const talk = build.files['references/conversation.md']
  assert.match(talk, /异步队列处理并发请求/)
  assert.match(talk, /例外：用户情绪激烈时转人工/)
  assert.ok(!talk.includes('someone@example.invalid'))
  assert.match(build.files['SKILL.md'], /references\/conversation\.md/)
  assert.ok(archive(build).includes(Buffer.from('references/conversation.md')))
  assert.notEqual(build.digest, compile(criteria, { market: true }).digest, '对话进入摘要')
  assert.equal(compile(criteria, { conversation: rows }).files['references/conversation.md'], undefined, '私有包与按次交付不含对话')
  assert.equal(conversationFile([], 'zh'), null)
})
