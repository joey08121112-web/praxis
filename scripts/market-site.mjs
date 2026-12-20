// Long-lived, isolated ME testnet marketplace. A TLS reverse proxy exposes only the front listener.
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { privateDir } from '../apps/inbox/src/accounts.mjs'
import { start } from '../apps/studio/src/server.mjs'
import { probeSkillModel } from '../apps/studio/local-ai/model.mjs'

const repo = fileURLToPath(new URL('..',import.meta.url))
export function siteConfig(env) {
  const siteOrigin = env.PRAXIS_SITE_ORIGIN
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(siteOrigin) || new URL(siteOrigin).origin !== siteOrigin) {
    throw Error('请设置 PRAXIS_SITE_ORIGIN 为网站的 HTTPS 来源，不带路径')
  }
  const port = Number(env.PRAXIS_SITE_PORT ?? 18770)
  if (!Number.isInteger(port) || port < 1024 || port > 65533 || (port <= 18762 && port + 2 >= 18760)) {
    throw Error('请为独立站点选择三个连续空闲端口，避开桌面应用')
  }
  return { siteOrigin, port, meCallContract:env.PRAXIS_ME_SKILL_CONTRACT, meCallVerifier:env.PRAXIS_ME_SKILL_VERIFIER,
    fileSales:env.PRAXIS_FILE_SALES === '1' }
}

export async function marketSite(env, run = join(repo,'.run'), options = {}) {
  process.umask(0o077)
  const {port,...cfg} = siteConfig(env)
  const skillModel = options.skillModel === undefined ? await probeSkillModel() : options.skillModel
  const dir = privateDir(join(privateDir(resolve(run)),'market-site'))
  const data = privateDir(join(dir,'studio')), inboxData = privateDir(join(dir,'inbox'))
  const inboxUrl = 'http://127.0.0.1:'+(port+2)
  const child = spawn(process.execPath,[join(repo,'apps/inbox/src/server.mjs'),'--local'],{
    env:{ PRAXIS_DATA:inboxData,PRAXIS_PORT:String(port+2),PATH:process.env.PATH,HOME:process.env.HOME },
    stdio:['ignore','ignore','pipe']
  })
  let app, closing
  const closed = once(child,'exit')
  function close() {
    if (!closing) closing=(async()=>{
      for (const server of [app?.demo,app?.server]) {
        if (server?.listening) await new Promise(done=>server.close(done))
      }
      if (child.exitCode===null && !child.signalCode) child.kill()
      await closed
    })()
    return closing
  }
  try {
    await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('独立草稿服务无法启动，请检查目录和端口'))
      const timer=setTimeout(fail,15000)
      let output=''
      child.once('error',fail)
      child.once('exit',()=>{ clearTimeout(timer); fail() })
      child.stderr.setEncoding('utf8').on('data',chunk=>{
        output=(output+chunk).slice(-512)
        if (output.includes('Praxis 私有草稿箱已启动 '+inboxUrl)) { clearTimeout(timer); resolve() }
      })
    })
    app=start({...cfg,data,inboxData,inboxUrl,port:port+1,localInterview:false,privateSkills:true}, { ...options,skillModel,quiet:true })
    await once(app.server,'listening')
    app.demo.listen(port,'127.0.0.1')
    await once(app.demo,'listening')
    if (child.exitCode!==null || child.signalCode) throw Error('独立草稿服务已退出')
    child.once('exit',()=>{ if (!closing) { process.exitCode=1; void close() } })
    return { port,origin:cfg.siteOrigin,close }
  } catch (e) { await close(); throw e }
}

if (import.meta.main) {
  const site=await marketSite(process.env)
  console.log('Praxis · '+site.origin+' · TLS proxy → http://127.0.0.1:'+site.port)
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>void site.close())
}
