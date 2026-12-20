import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, rmSync, writeFileSync, readdirSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('ME shop · stdio never opens seller links, other domains, altered request IDs or polling responses',t=>{
  const dir=mkdtempSync(join(tmpdir(),'praxis-bridge-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const origin='http://127.0.0.1:18760'
  const preload=join(dir,'fixture.mjs')
  // No network, browser or real credentials. Capture only the requested URL.
  writeFileSync(preload,`
    import child from 'node:child_process'
    import {syncBuiltinESMExports} from 'node:module'
    import assert from 'node:assert/strict'
    child.spawnSync=(_cmd,[target])=>process.stderr.write(target+'\\n')
    syncBuiltinESMExports()
    globalThis.fetch=async (url,opts)=>{
      assert.equal(url,'http://127.0.0.1:18760/mcp/shop')
      assert.equal(opts.redirect,'error')
      assert.equal(opts.headers.Origin,'http://127.0.0.1:18760')
      assert.match(opts.headers.Authorization,/^Bearer shop_[a-f0-9]{64}$/)
      const {id,reply}=JSON.parse(opts.body)
      return {ok:true,json:async()=>({jsonrpc:'2.0',id,result:{structuredContent:reply}})}
    }
  `)
  const requestId=randomUUID(),target=origin+'/#/agents/'+randomUUID()
  const normal={requestId,status:'approval_required',openApproval:true,approvalUrl:target}
  const messages=[
    {...normal,approvalUrl:'https://example.invalid/'+randomUUID()},
    {...normal,approvalUrl:target+'?merchant=bad'},
    {...normal,approvalUrl:origin+'/#/order/'+randomUUID()},
    {...normal,requestId:randomUUID()},
    {...normal,openApproval:false},
    {...normal,status:'ready'},
    normal,normal,normal
  ].map((reply,id)=>({id,method:'tools/call',params:{name:id===6?'praxis_get_purchase':'praxis_purchase_skill',arguments:{requestId}},reply}))
  const result=spawnSync(process.execPath,['--import',preload,fileURLToPath(new URL('../agent-client/shop.mjs',import.meta.url))],{
    input:messages.map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',timeout:8000,
    env:{HOME:dir,PATH:process.env.PATH,PRAXIS_SHOP_ORIGIN:origin}
  })
  assert.equal(result.status,0)
  assert.equal(result.stderr.trim(),target)
  assert.doesNotMatch(result.stdout,/shop_[a-f0-9]{64}/)
  const frames=result.stdout.trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(frames.length,messages.length)
  assert(frames.every(r=>r.result && !r.error))
  const privateDir=join(dir,'.praxis-shop')
  const files=readdirSync(privateDir)
  assert.equal(files.length,1)
  assert.equal(lstatSync(privateDir).mode&0o777,0o700)
  assert.equal(lstatSync(join(privateDir,files[0])).mode&0o777,0o600)
})

