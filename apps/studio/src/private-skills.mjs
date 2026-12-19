// 每个登录实例独享预览。数据库只持有当前私有包和最少的授权记录，试用输入和输出均不落库。
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { checkCapability } from '../../../packages/interview/schema.mjs'
import { compile, digest, loadBuild, selection } from '../../../packages/skill-production/compile.mjs'
import { inputFor, trial } from '../../../packages/skill-production/adapters.mjs'
import { archive } from '../../../packages/skill-production/archive.mjs'
import { must, parse } from './errors.mjs'

const options = z.strictObject({ includeSteps: z.boolean(), includeBasis: z.boolean() })
const previewInput = z.strictObject({ contentRevision: z.int().positive(), grantEpoch: z.int().nonnegative(), serial: z.int().nonnegative(), options })
const approval = z.strictObject({ reviewId: z.uuid(), confirmed: z.literal(true) })
const version = z.strictObject({ versionId: z.uuid(), confirmed: z.literal(true) })
const request = z.strictObject({ versionId: z.uuid(), input: z.record(z.string(), z.unknown()) })
const stale = '内容、授权或 Skill 版本已变化，请刷新后重新核对'
const nowId = row => row?.grant?.versionId ?? null

export function privateSkills({ store, scope, rawCapability, clock, enabled }) {
  const reviews = new Map()
  const rowFor = id => store.get('skill', id)
  function get(id) {
    must(enabled, '个人 Skill 入口已关闭', 404)
    const cap = rawCapability(id)
    must(cap && cap.agentId === scope.user().agent.id, '能力不存在', 404)
    return cap
  }

  function source(cap, opts) {
    const user = scope.user()
    const { criteria, origins, issues } = selection(cap, opts)
    const check = checkCapability(cap)
    if (cap.scope !== 'private' || cap.listing) issues.unshift({ message: '请先在能力详情中将授权设为「仅自己使用」' })
    if (!['confirmed', 'calibrating', 'verified'].includes(cap.status)) issues.unshift({ message: '请先在能力页确认 AI 的理解' })
    if (check.open) issues.unshift({ message: '请先处理校准中的分歧' })
    if (!check.canConfirm) issues.unshift({ message: check.reasons[0] })
    const interview = cap.sources?.find(s => s.type === 'interview')
    if (!interview || interview.ref !== cap.interviewId || !store.has('interview', cap.interviewId)) {
      issues.push({ message: '采访来源已不可用' })
    }
    // 仅核对来源是否仍获准。不加载对话、记忆正文或草稿箱内容。
    if (Object.values(origins).includes('source')) {
      for (const s of cap.sources) {
        if (s.type === 'memory' && !store.has('memory', s.ref)) issues.push({ message: '来源记忆已删除，请用自己的话重新填写引用的内容' })
        if (s.type === 'agent-draft' && !user.agent.enabled) issues.push({ message: 'Agent 草稿授权已关闭，请先检查来源' })
        if (s.type === 'material' && !store.get('settings', 'me')?.memory.files) issues.push({ message: '资料导入已关闭，请先检查来源' })
      }
    }
    if (issues.length) return { issues }
    const build = compile(criteria)
    const binding = digest(JSON.stringify([user.id, user.agent.id, cap.id, cap.interviewId, cap.contentRevision,
      cap.grantEpoch, cap.sources.map(s => [s.type, s.ref]), opts, origins, build.digest]))
    return { issues, criteria, origins, build, binding }
  }

  // 调用方已在账号事务内。只保留停用事件，立即删除过期包，其他会话也无法再使用。
  function invalidate(id, state = 'stale') {
    reviews.delete(id)
    const row = rowFor(id)
    if (!row?.grant) return
    store.remove('skill-build', row.grant.versionId)
    row.events.push({ state, at: clock(), serial: row.serial, revision: row.grant.revision })
    store.put('skill', id, { ...row, grant: null, state, updatedAt: clock() })
  }
  function remove(id) {
    invalidate(id)
    store.remove('skill', id)
  }
  function load(cap, row) {
    const grant = row?.grant
    if (!grant || grant.revision !== cap.contentRevision || grant.epoch !== cap.grantEpoch ||
        grant.owner !== scope.user().id || grant.agent !== scope.user().agent.id || grant.capability !== cap.id ||
        grant.purpose !== 'private-trial' || !options.safeParse(grant.options).success) return null
    const current = source(cap, grant.options)
    if (current.issues.length || current.binding !== grant.binding) return null
    const build = store.get('skill-build', grant.versionId)
    const parsed = loadBuild(build, current.criteria)
    return parsed ? { ...parsed, build, grant } : null
  }
  function summary(cap, row, current) {
    if (!enabled) return null
    if (row === undefined) row = rowFor(cap.id)
    if (current === undefined && row?.grant) current = load(cap, row)
    const state = row?.grant && !current ? 'stale' : row?.state ?? 'empty'
    return { state, serial: row?.serial ?? 0, revision: row?.grant?.revision ?? null }
  }
  function detail(id) {
    const cap = get(id), row = rowFor(id)
    const current = load(cap, row)
    const opts = current?.grant.options ?? { includeSteps: !!cap.steps?.length, includeBasis: false }
    const info = { id, title: cap.name, contentRevision: cap.contentRevision, grantEpoch: cap.grantEpoch, options: opts,
      hasSteps: !!cap.steps?.length, hasBasis: !!cap.basis, ...summary(cap, row, current), history: row?.events ?? [] }
    if (!current) return row?.grant ? { ...info, revocableVersionId: nowId(row) } : info
    return { ...info, versionId: current.grant.versionId, generatedAt: current.grant.at,
      criteria: current.criteria, policy: current.policy, files: current.build.files, name: current.build.name }
  }

  function preview(id, body) {
    const cap = get(id), row = rowFor(id)
    const data = parse(previewInput, body)
    must(cap.contentRevision === data.contentRevision && cap.grantEpoch === data.grantEpoch && (row?.serial ?? 0) === data.serial, stale)
    reviews.delete(id)
    const { issues, criteria, origins, build, binding } = source(cap, data.options)
    if (issues.length) return { issues }
    const review = { id: randomUUID(), options: data.options, binding, previous: nowId(row),
      expires: Date.parse(clock()) + 10 * 60_000 }
    if (reviews.size >= 64) reviews.delete(reviews.keys().next().value)
    reviews.set(id, review)
    const { policy } = loadBuild(build, criteria)
    return { issues, criteria, origins, policy, reviewId: review.id, expires: review.expires,
      replacing: !!row?.grant, unchanged: row?.grant?.binding === binding && !!load(cap, row) }
  }
  function generate(id, body) {
    const { reviewId } = parse(approval, body, '请先核对内容并明确确认生成')
    const review = reviews.get(id)
    const result = store.transaction(() => {
      const cap = get(id), row = rowFor(id)
      must(review?.id === reviewId && review.expires > Date.parse(clock()), '预览已失效，请重新核对后生成')
      if (review.completed) {
        must(nowId(row) === review.completed && load(cap, row), stale)
        return detail(id)
      }
      const { issues, build, binding, origins } = source(cap, review.options)
      must(!issues.length && binding === review.binding && review.previous === nowId(row), stale)
      if (row?.grant?.binding === binding && load(cap, row)) return detail(id)
      const at = clock(), serial = (row?.serial ?? 0) + 1, versionId = randomUUID()
      const grant = { versionId, at, owner: scope.user().id, agent: cap.agentId, capability: id, binding,
        revision: cap.contentRevision, epoch: cap.grantEpoch, options: review.options, origins, purpose: 'private-trial' }
      const events = row?.events ?? []
      if (row?.grant) {
        store.remove('skill-build', row.grant.versionId)
        events.push({ state: 'replaced', at, serial: row.serial, revision: row.grant.revision })
      }
      events.push({ state: 'active', at, serial, revision: cap.contentRevision, fields: Object.keys(origins) })
      store.put('skill-build', versionId, build)
      store.put('skill', id, { state: 'active', serial, grant, events, updatedAt: at })
      const next = detail(id)
      must(next.versionId === versionId, '生成结果校验失败')
      return next
    })
    review.completed = result.versionId // 提交成功后才核销，网络重试不新增版本。
    return result
  }

  function withCurrent(id, versionId, fn) {
    return store.transaction(() => {
      const cap = get(id), row = rowFor(id)
      must(nowId(row) === versionId, stale)
      const loaded = load(cap, row)
      must(loaded, stale)
      return fn(loaded)
    })
  }
  function run(id, body) {
    const { versionId, input } = parse(request, body)
    return withCurrent(id, versionId, ({ criteria, policy }) => {
      const facts = parse(inputFor(criteria, policy), input, '请核对适用范围、例外和试用条件')
      return { versionId, ...trial(criteria, policy, facts) }
    })
  }
  function download(id, body) {
    const { versionId } = parse(version, body, '请确认将私有内容保存到本机')
    return withCurrent(id, versionId, ({ build }) => ({
      filename: build.name + '.zip', data: archive(build).toString('base64')
    }))
  }
  function revoke(id, body) {
    const { versionId } = parse(version, body, '请确认撤回个人 Skill')
    return store.transaction(() => {
      const cap = get(id)
      must(nowId(rowFor(id)) === versionId, stale)
      cap.grantEpoch++
      invalidate(id, 'revoked')
      store.put('capability', id, cap)
      return { revoked: true }
    })
  }
  // 仅供本人发起的按次授权流程复核。不能由 HTTP 客户端提供包或声明校准结果。
  function forSale(id, versionId) {
    const cap = get(id), row = rowFor(id)
    must(row?.state === 'active' && nowId(row) === versionId, stale)
    const current = load(cap, row), check = checkCapability(cap)
    must(current, stale)
    must(cap.status === 'verified' && check.canSell, check.reasons.join('；') || '请完成当前版本的校准')
    return { cap, check, serial: row.serial, ...current }
  }
  return { summary, detail, preview, generate, run, download, revoke, forSale, invalidate, remove, clear: () => reviews.clear() }
}
