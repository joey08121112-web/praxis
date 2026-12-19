#!/usr/bin/env node
// 可选 macOS 验收。仅临时 HOME 和回环网络。Codex 直接走 app-server 协议，Claude Code 使用本地合成模型响应。
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { environment, publishExample, grant, rules, buyPath, purchase } from '../apps/studio/test/exchange-fixture.mjs'
import { verifyLocalReceipt } from '../packages/exchange/messages.mjs'
import { example, release, facts, problem } from '../apps/studio/test/skill-sale-fixture.mjs'

const skill = process.argv.includes('--skill')
const query = skill ? '退货复核分流' : '报表'
const confirmed = q => purchase(q, { shareWithAgent: true, ...(skill ? { facts, problem } : {}) })
function checkReport(result, item) {
  assert.equal(result.integrityChecked, true)
  if (!skill) return assert.equal(result.report, rules.rules[1].answer)
  assert.equal(result.terms.skill.build, item.proof.build)
  assert.equal(result.passport, item.passport)
  const v = result.skillVerification
  assert.ok(v.publication && v.execution && v.passportPinned && v.inputPinned && v.receipt)
  assert.match(result.report, /主管复核/)
}

assert.equal(process.platform,'darwin','此可选客户端验收需要 macOS sandbox-exec')
const afters = []
const fixture = { after: fn => afters.unshift(fn) }
const script = fileURLToPath(new URL('../apps/studio/scripts/buyer-mcp.mjs', import.meta.url))
function launch(name, args, cwd, ports, env) {
  const cli = execFileSync('/usr/bin/which',[name], {encoding:'utf8'}).trim()
  const policy = '(version 1)(allow default)(deny network-outbound)' +
    ports.map(p => '(allow network-outbound (remote ip "localhost:' + Number(p) + '"))').join('')
  const child = spawn('/usr/bin/sandbox-exec', ['-p',policy,cli,...args], {
    cwd, stdio:['pipe','pipe','pipe'], timeout:40_000,
    env:{ PATH:process.env.PATH, HOME:cwd, TMPDIR:cwd, LANG:'en_US.UTF-8', NO_PROXY:'127.0.0.1,localhost', ...env }
  })
  child.stderr.resume()
  fixture.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const done = once(child,'exit')
    child.stdin.end()
    child.kill('SIGTERM')
    const watchdog = setTimeout(() => child.kill('SIGKILL'),1500)
    await done.finally(() => clearTimeout(watchdog))
  })
  return child
}

async function fresh(name, buyer, origin) {
  const dir = mkdtempSync(join(tmpdir(),'praxis-cli-'))
  fixture.after(() => rmSync(dir, { recursive:true, force:true }))
  const { token } = await buyer('trade/grants',grant(name))
  const file = join(dir,'test-grant')
  writeFileSync(file,token,{mode:0o600})
  const env = { PRAXIS_ORIGIN:origin, PRAXIS_TRADE_TOKEN_FILE:file }
  return { dir, env, port:new URL(origin).port }
}

async function codex({ origin,buyer,seller }, item) {
  const { dir,env,port } = await fresh('Codex',buyer,origin)
  const config = [
    'cli_auth_credentials_store = "file"', 'mcp_oauth_credentials_store = "file"',
    'check_for_update_on_startup = false', 'web_search = "disabled"',
    '[analytics]', 'enabled = false', '[mcp_servers.praxis]', 'command = '+JSON.stringify(process.execPath),
    'args = '+JSON.stringify([script]), 'startup_timeout_sec = 15', '[mcp_servers.praxis.env]',
    ...Object.entries(env).map(([k,v]) => k + ' = ' + JSON.stringify(v))
  ]
  writeFileSync(join(dir,'config.toml'), config.join('\n'), {mode:0o600})
  const child = launch('codex',['app-server','--stdio'],dir,[port],{CODEX_HOME:dir,OPENAI_BASE_URL:'http://127.0.0.1:1'})
  let counter = 0
  const requests = new Map()
  const send = data => child.stdin.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
  createInterface({ input:child.stdout }).on('line',line => {
    const msg = JSON.parse(line)
    if (msg.method && msg.id != null) {
      send({id:msg.id,error:{code:-32601,message:'unsupported in offline test'}})
      return
    }
    requests.get(msg.id)?.(msg)
  })
  function request(method,params) {
    return new Promise((resolve,reject) => {
      const id = ++counter
      const timer = setTimeout(() => reject(Error('Codex protocol timeout ' + method)),18_000)
      requests.set(id, msg => {
        clearTimeout(timer)
        requests.delete(id)
        if (msg.error) reject(Error('Codex protocol failure ' + method + ' ' + msg.error.code))
        else resolve(msg.result)
      })
      send({id,method,params})
    })
  }
  await request('initialize',{ clientInfo:{ name:'praxis-test',title:'Praxis',version:'1.0.0' },capabilities:{ experimentalApi:true } })
  send({method:'initialized',params:{}})
  const started = await request('thread/start',{cwd:dir,ephemeral:true,approvalPolicy:'never',sandbox:'read-only',model:'gpt-5.4'})
  async function tool(name,args) {
    const r = await request('mcpServer/tool/call',{threadId:started.thread.id, server:'praxis', tool:'praxis_'+name, arguments:args})
    if (r.isError) throw Error('Codex MCP tool rejected '+name)
    return r.structuredContent ?? JSON.parse(r.content[0].text)
  }
  const [hit] = (await tool('search_market',{query})).items
  assert.equal(hit.id,item.itemId)
  const q = await tool('request_quote',{itemId:hit.id,passport:hit.passport.hash,maxPrice:hit.price,requestId:randomUUID()})
  const o = await buyer(buyPath(item),confirmed(q.quote))
  const ref = {taskId:q.taskId}
  if (skill) {
    ref.passport = q.passport
    const pending = await tool('get_task',ref)
    assert.equal(pending.orderId, o.id)
    ref.inputHash = pending.inputHash
  }
  await tool('dispatch_task',{ ...ref,contextId:q.contextId,orderId:o.id,requestId:randomUUID() })
  const result = await tool('get_task',ref)
  checkReport(result, item)
  await buyer('orders/'+o.id+'/accept',{confirmed:true,reportHash:result.reportHash,receipt:result.skillVerification?.receipt})
  assert(verifyLocalReceipt(await seller('orders/'+o.id+'/receipt'), item.proof?.verifier))
  console.log('Codex app-server 实测通过。搜索、询价、交接、收取报告，合成用户签收后双方可核验。')
}

function respond(res, request, turn, block) {
  const message = { id:'msg_mock_'+turn, type:'message', role:'assistant', model:request.model,
    content:[], stop_reason:null, stop_sequence:null, usage:{input_tokens:100,output_tokens:1} }
  const stop_reason = block.type === 'text' ? 'end_turn' : 'tool_use'
  if (!request.stream) {
    res.writeHead(200,{'Content-Type':'application/json'})
    return res.end(JSON.stringify({ ...message, content:[block], stop_reason }))
  }
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
  const event = (type, body) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({type,...body}) + '\n\n')
  event('message_start',{message})
  event('content_block_start',{index:0,content_block:block.type === 'text' ? {type:'text',text:''} : { ...block,input:{} }})
  event('content_block_delta',{index:0,delta:block.type === 'text' ? {type:'text_delta',text:block.text} :
    {type:'input_json_delta',partial_json:JSON.stringify(block.input)}})
  event('content_block_stop',{index:0})
  event('message_delta',{delta:{stop_reason,stop_sequence:null},usage:{output_tokens:20}})
  event('message_stop',{})
  res.end()
}

async function claude({ origin,buyer,seller }, item) {
  const { dir,env,port } = await fresh('Claude Code',buyer,origin)
  const config = join(dir,'mcp.json')
  writeFileSync(config,JSON.stringify({mcpServers:{praxis:{command:process.execPath,args:[script],env}}}),{mode:0o600})
  const name = key => 'mcp__praxis__praxis_'+key
  const tools = ['search_market','request_quote','dispatch_task','get_task'].map(name)
  let turn = 0, quote, order, failed, ref
  const sequence = skill ? [0,1,3,2,3] : [0,1,2,3]
  async function next(request) {
    const command = input => ({type:'tool_use',id:'toolu_'+turn,name:tools[sequence[turn]],input})
    if (turn === 0) {
      if (!tools.every(t => request.tools?.some(x => x.name === t))) throw Error('Claude 未发现完整工具集')
      return command({query,maxPrice:item.price})
    }
    const content = request.messages.at(-1).content
    const last = content.find(x => x.type === 'tool_result')
    if (!last || last.is_error) throw Error('Claude 工具调用失败')
    const data = JSON.parse(typeof last.content === 'string' ? last.content : last.content[0].text)
    if (turn === 1) {
      const [hit] = data.items
      assert.equal(hit.id,item.itemId)
      return command({itemId:hit.id,passport:hit.passport.hash,maxPrice:hit.price,requestId:randomUUID()})
    }
    if (turn === 2) {
      quote = data
      order = await buyer(buyPath(item),confirmed(data.quote))
      ref = { taskId: quote.taskId }
      if (skill) return command({ ...ref, passport: quote.passport })
    }
    if (sequence[turn] === 2) {
      if (skill) {
        assert.equal(data.orderId, order.id)
        ref = { ...ref, passport: quote.passport, inputHash: data.inputHash }
      }
      return command({ ...ref,contextId:quote.contextId,orderId:order.id,requestId:randomUUID() })
    }
    if (turn === sequence.length - 1) return command(ref)
    if (turn === sequence.length) {
      checkReport(data, item)
      return {type:'text',text:'Local task validated.'}
    }
    throw Error('Claude 结果不一致')
  }
  const mock = createServer(async (req,res) => {
    if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) {
      res.writeHead(404); res.end(); return
    }
    if (req.url.includes('count_tokens')) {
      res.writeHead(200,{'Content-Type':'application/json'}); res.end('{"input_tokens":128}'); return
    }
    try {
      const body = []
      for await (const bytes of req) body.push(bytes)
      const request = JSON.parse(Buffer.concat(body).toString())
      const block = await next(request)
      respond(res,request,turn++,block)
    } catch (e) {
      failed = e
      res.writeHead(400,{'Content-Type':'application/json'})
      res.end(JSON.stringify({type:'error',error:{type:'invalid_request_error',message:'Offline test failure'}}))
    }
  })
  mock.listen(0,'127.0.0.1')
  await once(mock,'listening')
  fixture.after(() => {mock.close();mock.closeAllConnections()})
  const local = mock.address().port
  const args = ['--bare','--strict-mcp-config','--mcp-config',config,'--no-session-persistence',
    '--system-prompt','Local synthetic MCP interoperability test.', '--tools','', '--allowedTools',tools.join(','),
    '--model','claude-sonnet-4-6','--max-turns','6','--output-format','json','--print','Test Praxis with synthetic inputs.']
  const client = launch('claude',args,dir,[port,local],{
    CLAUDE_CONFIG_DIR:dir, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1', DISABLE_AUTOUPDATER:'1',
    ANTHROPIC_API_KEY:'offline-mock', ANTHROPIC_BASE_URL:'http://127.0.0.1:'+local,
    ENABLE_TOOL_SEARCH:'false', DISABLE_TELEMETRY:'1', CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING:'1'
  })
  client.stdout.resume()
  const [code,signal] = await once(client,'exit')
  if (failed || turn !== sequence.length + 1 || code !== 0) throw Error('Claude 离线客户端未完成，回合 '+turn+'，退出 '+(code ?? signal)+'，'+(failed?.message?.slice(0,40) ?? ''))
  const path = 'orders/' + order.id
  await buyer(path+'/refund',{reason:'演习原路退款'})
  assert(verifyLocalReceipt(await seller(path+'/receipt'), item.proof?.verifier))
  console.log('Claude Code 实测通过。本机合成模型消息依次调用四项 MCP 工具，合成买家退款后双方可核验。')
}

try {
  const env = await environment(fixture)
  const item = skill ? await release(env.seller, await example(env.seller)) : await publishExample(env.seller,rules)
  await codex(env,item)
  await claude(env,item)
} finally {
  for (const fn of afters) await fn()
}
