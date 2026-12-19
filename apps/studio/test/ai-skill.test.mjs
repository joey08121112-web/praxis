// 和 AI 对话生成技能：话题开始对话 → 回答 → 结束 → 整理成 SKILL.md（只含本人原话）→ 上架并记在对话上。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environment } from './exchange-fixture.mjs'

test('AI 对话整理成 SKILL.md 并上架，上架后对话记下技能编号；其他账号不能借用', async t => {
  const { seller: a, buyer: b } = await environment(t)
  const iv = await a('interviews', { type: 'topic', title: '怎么判断一个需求值不值得做' })
  assert.equal(iv.status, 'active')
  await a('interviews/' + iv.id + '/skill', undefined, 409)

  const story = '上个月运营提了批量导出报表的需求，我先问了三位真正用报表的同事，只有一人每周用，最后用共享表格解决。'
  let next = await a('interviews/' + iv.id + '/answer', { type: 'text', text: story, turnVersion: iv.turnVersion })
  next = await a('interviews/' + iv.id + '/answer', { type: 'text', text: '我先看有没有人重复用、每周用几次。', turnVersion: next.turnVersion })
  next = await a('interviews/' + iv.id + '/finish', {})
  assert.equal(next.status, 'review')

  const doc = await a('interviews/' + iv.id + '/skill')
  assert.ok(doc.title.length >= 2 && doc.title.length <= 60)
  assert.ok(doc.summary.length >= 4)
  assert.match(doc.markdown, /^---\nname: ".+"\ndescription: ".+"\n---\n/)
  assert.ok(doc.markdown.includes(story), '案例保留本人原话')
  assert.ok(doc.markdown.includes('我先看有没有人重复用'))
  assert.ok(Array.isArray(doc.missing))
  await b('interviews/' + iv.id + '/skill', undefined, 404)

  // 别人的对话或未整理好的对话不能挂到自己的技能上
  await b('skills', { title: doc.title, summary: doc.summary, price: 80, text: doc.markdown, interview: iv.id }, 400)
  const draft = await a('interviews', { type: 'topic', title: '还没聊完的经验' })
  await a('skills', { title: doc.title, summary: doc.summary, price: 80, text: doc.markdown, interview: draft.id }, 400)
  await a('skills', { title: doc.title, summary: doc.summary, price: 80, text: doc.markdown, interview: 'x' }, 400)

  const skill = await a('skills', { title: doc.title, summary: doc.summary, price: 80, category: '产品', text: doc.markdown, interview: iv.id })
  assert.equal(skill.file.name, doc.title + '.md')
  const listed = (await a('interviews')).find(i => i.id === iv.id)
  assert.equal(listed.listedSkill, skill.id)
  assert.equal((await a('interviews/' + iv.id)).listedSkill, skill.id)
  const { data } = await a('skills/' + skill.id + '/file')
  assert.equal(Buffer.from(data, 'base64').toString('utf8'), doc.markdown)
})
