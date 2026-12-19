// Render 只启动临时体验环境。忽略正式数据路径、种子数据和本机 AI 开关。
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { sandbox } from '../apps/studio/scripts/sandbox.mjs'

export function demoConfig(env) {
  const port = Number(env.PORT || 10000)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('无效的 PORT')
  if (env.RENDER !== 'true') return { port, host: '127.0.0.1', origin: 'http://127.0.0.1:' + port }
  const origin = env.RENDER_EXTERNAL_URL
  if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com$/.test(origin)) throw Error('缺少有效的 Render HTTPS 站点地址')
  return { port, host: '0.0.0.0', origin }
}

async function run() {
  const { port, host, origin } = demoConfig(process.env)
  const app = await sandbox({ demoOrigin: origin, quiet: true, seed: false, fixture: false, localInterview: false })
  try {
    app.demo.listen(port, host)
    await once(app.demo, 'listening')
    const health = await fetch('http://127.0.0.1:' + port + '/healthz', { signal: AbortSignal.timeout(5000) })
    if (!health.ok) throw Error('体验环境未就绪')
    console.log('Praxis 在线体验版已就绪', origin)
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close())
  } catch (err) {
    await app.close()
    throw err
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await run()
