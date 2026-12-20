// 一次登录独享邀请、预览确认和读取缓存。同一账号的多个登录只共享该账号的持久化数据。
import { accountDatabase } from '../../inbox/src/accounts.mjs'
import { readPatterns } from '../../../packages/personal-agent/persome.mjs'
import { codexDevice } from '../../../packages/personal-agent/device.mjs'
import { openStore } from './store.mjs'
import { createService, Refused } from './service.mjs'
import { connect } from './links.mjs'
import { personalAgent } from './personal.mjs'

export function workspaces(cfg, accounts, { clock, patternSource, model, skillModel, meNetwork, meCalls }) {
  const contexts = new Map()
  // 注入源只用于有独立临时库的合成测试，正式启动只接受已绑定的本机来源。
  const binding = id => accounts.binding(id) ?? (patternSource ? { id: 'test-' + id } : null)
  function create(actor, source) {
    const { id, agent, memorySpaceId } = actor.user
    const store = openStore(accountDatabase(cfg.data, id, 'studio.sqlite'), cfg.data)
    const links = connect(cfg, accounts, actor)
    const scope = {
      privateSkills: cfg.privateSkills,
      fileSales: cfg.fileSales === true,
      onlineDemo: !!(cfg.demoOrigin || cfg.siteOrigin),
      meNetwork, meCalls, data: cfg.data,
      model, skillModel,
      user: () => actor.user,
      validate: () => accounts.withStudio(actor, () => true),
      validGrant: grant => accounts.market.buyerValid(id, grant),
      setEnabled: enabled => accounts.setEnabled(actor, enabled),
      bindingId: () => source && binding(id)?.id === source.id ? source.id : null
    }
    const svc = createService(store, links, clock, scope)
    const personal = personalAgent({
      store, settings: svc.settings, links, time: clock && (() => Date.parse(clock())),
      source: async options => {
        if (!svc.settings().memory.persome) throw new Refused('记忆读取未授权', 403)
        const cards = await (patternSource
          ? patternSource({ ...options, userId: id, agentId: agent.id, memorySpaceId })
          : readPatterns({ ...options, binding: source }))
        if (!scope.bindingId() || options.signal.aborted) throw new Refused('记忆授权已变更', 403)
        return cards
      }
    })
    const device = codexDevice({ accounts, actor, dir: cfg.inboxData, settings: svc.settings })
    return { actor, store, links, svc, personal, device, bindingId: source?.id, refs: 0, closed: false, cancellation: new AbortController() }
  }
  function release(ctx) {
    if (ctx.closed && ctx.refs === 0) ctx.store.close()
  }
  function discard(ctx) {
    contexts.delete(ctx.actor.hash)
    ctx.closed = true
    ctx.cancellation.abort()
    ctx.svc.skills.clear()
    ctx.svc.calls?.clear()
    ctx.personal.reset()
    release(ctx)
  }
  function invalidate(userId, { hash, drop = false } = {}) {
    for (const ctx of contexts.values()) {
      if (ctx.actor.user.id !== userId || (hash && ctx.actor.hash !== hash)) continue
      if (drop) discard(ctx)
      else ctx.personal.reset()
    }
  }
  async function use(actor, fn) {
    const source = binding(actor.user.id)
    let ctx = contexts.get(actor.hash)
    if (ctx && ctx.bindingId !== source?.id) { discard(ctx); ctx = null }
    if (!ctx) {
      ctx = create(actor, source)
      contexts.set(actor.hash, ctx)
    }
    ctx.actor.user = actor.user
    ctx.last = Date.now()
    ctx.refs++
    try { return await fn(ctx) }
    finally { ctx.refs--; release(ctx) }
  }
  const sweep = setInterval(() => {
    const now = Date.now()
    for (const ctx of contexts.values()) {
      if (ctx.actor.expires <= now || (!ctx.refs && ctx.last + 35 * 60_000 < now)) discard(ctx)
    }
  }, 60_000).unref()
  return { use, invalidate, close() {
    clearInterval(sweep)
    for (const ctx of contexts.values()) discard(ctx)
  } }
}
