import { createHash, randomUUID } from 'node:crypto'
import { DAY, TOPICS } from './patterns.mjs'
import { readPatterns } from './persome.mjs'

const slot = topic => createHash('sha256').update('praxis:reminder:' + topic).digest('hex')
const interval = settings => settings.interview?.frequency === 'daily' ? DAY : 7 * DAY
const record = 'agent-reminder'

export function authorized(settings, trigger) {
  return settings?.memory?.persome === true &&
    ['daily', 'review', 'moments'].includes(trigger) && settings.interview?.[trigger] === true
}

// A shared, short-lived reminder lock. No source text, memory identifiers,
// interview answers, or drafts go in the reminder table.
export function invitations({ store, settings, source = readPatterns, time = Date.now }) {
  const policy = () => settings()?.memory?.persome === true
  const blocked = (topic, now) => (store.get(record, slot(topic))?.until ?? 0) > now
  let reading, last, generation = 0
  function invalidate() {
    generation++
    reading?.controller.abort()
    last = reading = undefined
  }
  function cached(now) {
    if (last && now - last.at < 5 * 60_000) return last.value
    if (reading) return reading.promise
    const controller = new AbortController()
    const job = { controller }
    reading = job
    job.promise = Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      return source({ signal: controller.signal, now })
    }).then(value => {
      if (!controller.signal.aborted && policy()) last = { at: time(), value }
      return value
    }).finally(() => { if (reading === job) reading = undefined })
    return job.promise
  }

  function gate(trigger, now, manual) {
    const prefs = settings()
    if (!prefs?.memory?.persome) return 'disabled'
    if (!manual && !authorized(prefs, trigger)) return 'quiet'
    const lastPrompt = store.get(record, 'last')
    if (!lastPrompt || (lastPrompt.nextAt ?? lastPrompt.at + interval(prefs)) <= now) return null
    if (manual) return lastPrompt.preview && lastPrompt.activeUntil > now ? 'reviewing' : null
    if (trigger === 'daily' && lastPrompt.trigger === 'daily' && lastPrompt.activeUntil > now) return null
    return 'quiet'
  }
  async function propose({ trigger = 'daily', topic, manual = false, scope } = {}) {
    if (!['daily', 'review', 'moments'].includes(trigger) || (topic && !TOPICS.includes(topic))) return { status: 'invalid' }
    const version = generation
    const early = gate(trigger, time(), manual)
    if (early) return { status: early }
    let cards
    try { cards = await cached(time()) }
    catch { return { status: version === generation && policy() ? 'offline' : 'disabled' } }
    if (version !== generation) return { status: 'disabled' }
    return store.transaction(() => {
      const now = time(), state = gate(trigger, now, manual)
      if (state) return { status: state }
      const previous = store.get(record, 'last')
      const reusable = previous?.trigger === 'daily' && trigger === 'daily' && previous.activeUntil > now
      const pool = cards.filter(c => (!topic || c.id === topic) && !blocked(c.id, now))
      const same = reusable && pool.find(c => slot(c.id) === previous.key)
      if (same) return { status: 'invite', card: same }
      if (reusable && !manual) return { status: 'quiet' }
      const chosen = pool.find(c => slot(c.id) !== previous?.key) || pool[0]
      if (!chosen) return { status: cards.length && !topic ? 'quiet' : 'insufficient' }
      const invite = scope && trigger !== 'daily' ? { reference: randomUUID(), scope } : {}
      store.put(record, 'last', { key: slot(chosen.id), at: now, activeUntil: now + DAY, trigger, ...invite })
      return { status: 'invite', card: chosen, ...(invite.reference ? { reference: invite.reference } : {}) }
    })
  }
  function dismiss(topic, action) {
    if (!TOPICS.includes(topic) || !['later', 'dismiss', 'done'].includes(action)) return false
    return store.transaction(() => {
      if (!policy()) return false
      const now = time(), previous = store.get(record, 'last')
      const until = now + (action === 'later' ? DAY : 30 * DAY)
      const key = slot(topic)
      store.put(record, key, { until: Math.max(until, store.get(record, key)?.until || 0) })
      if (previous?.key === key) {
        const { preview, reference, scope, ...closed } = previous
        store.put(record, 'last', { ...closed, activeUntil: 0, ...(action === 'later' ? { nextAt: until } : {}) })
      }
      return true
    })
  }
  function current(topic, reference, scope) {
    const prev = store.get(record, 'last')
    return !!reference && !!scope && prev?.reference === reference && prev.scope === scope &&
      prev.key === slot(topic) && prev.activeUntil > time() && !blocked(topic, time()) && authorized(settings(), prev.trigger)
  }
  // Rotate a random generation number per preview, never a digest of private
  // answers. A newer review must invalidate the previous approval prompt.
  function previewVersion(topic, reference, scope, rotate = false) {
    if (!rotate) return current(topic, reference, scope) && store.get(record, 'last')?.preview
    return store.transaction(() => {
      if (!current(topic, reference, scope)) return null
      return store.put(record, 'last', { ...store.get(record, 'last'), preview: randomUUID() }).preview
    })
  }
  return { propose, dismiss, current, previewVersion, invalidate, allowed: topic => policy() && !blocked(topic, time()) }
}
