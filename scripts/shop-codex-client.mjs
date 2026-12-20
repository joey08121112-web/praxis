// Drive the installed Codex app-server, using the actual downloaded installer, a temporary HOME and loopback only.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

export async function codexShop(t,origin) {
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
  const home = mkdtempSync(join(tmpdir(),'praxis-codex-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const env = { HOME:home, CODEX_HOME:home, TMPDIR:home, PATH:process.env.PATH, LANG:'en_US.UTF-8',
    PRAXIS_SHOP_NO_BROWSER:'1',OPENAI_BASE_URL:'http://127.0.0.1:1', NO_PROXY:'localhost,127.0.0.1' }
  const path = join(home,'praxis-shop.mjs')
  writeFileSync(path,await (await fetch(origin+'/praxis-shop.mjs',{redirect:'error'})).text(),{mode:0o600})
  writeFileSync(join(home,'config.toml'), 'cli_auth_credentials_store = "file"\nmcp_oauth_credentials_store = "file"\ncheck_for_update_on_startup = false\nweb_search = "disabled"\n[analytics]\nenabled = false\n',{mode:0o600})
  const cli = execFileSync('/usr/bin/which',['codex'],{encoding:'utf8'}).trim()
  const args = ['-p','(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:'+new URL(origin).port+'"))']
  const isolate = '/usr/bin/sandbox-exec'
  execFileSync(isolate,[...args,process.execPath,path,'install'],{env,cwd:home,stdio:'pipe',timeout:15000})
  const child = spawn(isolate,[...args,cli,'app-server','--stdio'],{env,cwd:home,stdio:['pipe','pipe','ignore'],timeout:130000})
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const done = once(child,'exit')
    child.stdin.end()
    child.kill()
    const timer = setTimeout(()=>child.kill('SIGKILL'),3000)
    await done.finally(()=>clearTimeout(timer))
  })
  const pending = new Map()
  let n = 0
  const send = message => child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n')
  createInterface({input:child.stdout}).on('line',line=>{
    const msg = JSON.parse(line)
    if (msg.method && msg.id != null) return send({id:msg.id,error:{code:-32601,message:'No other tools in this test'}})
    pending.get(msg.id)?.(msg)
  })
  const request = (method,params) => new Promise((resolve,reject)=>{
    const id = ++n
    const timer = setTimeout(()=>reject(Error('Codex timeout '+method)),50000)
    pending.set(id,msg=>{
      clearTimeout(timer)
      pending.delete(id)
      if (msg.error) reject(Error('Codex '+method+': '+msg.error.message.slice(0,180)))
      else resolve(msg.result)
    })
    send({id,method,params})
  })
  await request('initialize',{clientInfo:{name:'praxis_shop_tests',title:'Praxis',version:'1'},capabilities:{experimentalApi:true}})
  send({method:'initialized',params:{}})
  const {thread} = await request('thread/start',{cwd:home,ephemeral:true,approvalPolicy:'never',sandbox:'read-only'})
  return async (tool,data={})=>{
    const result = await request('mcpServer/tool/call',{threadId:thread.id,server:'praxis_shop',tool:'praxis_'+tool,arguments:data})
    assert(!result.isError,'Codex rejected '+tool+' '+result.content?.[0]?.text?.slice(0,100))
    return result.structuredContent ?? JSON.parse(result.content[0].text)
  }
}
