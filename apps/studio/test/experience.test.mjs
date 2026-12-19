import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { encryptExperience, decryptExperience } from '../web/experience.js'
import { privateVersion, termsDigest } from '../../../packages/exchange/commitments.mjs'
import { environment, publishExample, rules, grant } from './exchange-fixture.mjs'

test('单项加密经验包只给本人确认的当前版本。错误口令或篡改文件不能打开',async t => {
  const { seller, buyer, origin } = await environment(t)
  const item = await publishExample(seller,rules)
  const cap = await seller(item.path)
  const path = item.path + '/archive'
  const data = {confirmed:true,revision:cap.versions.at(-1).v,passport:item.passport}
  await buyer(path,data,404)
  await seller(path,{...data,confirmed:false},400)
  await seller(path,{...data,revision:1},409)
  await seller(path,{...data,passport:null},409)
  await seller(path,{...data,secret:randomUUID()},400)
  const g = await seller('trade/grants',grant('测试'))
  const forbidden = await fetch(origin+'/api/'+path,{ method:'POST',body:JSON.stringify(data),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+g.token} })
  assert.equal(forbidden.status,401)
  const original = await seller(path,data)
  const { snapshot, salt, version, id, terms } = original.release
  assert.equal(termsDigest(terms),item.passport)
  assert.equal(privateVersion(id,version,snapshot,salt),terms.commitment)
  assert.deepEqual(snapshot.execution,rules)
  const pass = randomUUID()
  const encrypted = await encryptExperience(original,pass)
  assert(!JSON.stringify(encrypted).includes(pass))
  assert.doesNotMatch(JSON.stringify(encrypted),/鹭鸶|报表|合同|privateVersion|secret/)
  assert.deepEqual(await decryptExperience(encrypted,pass),original)
  assert.notEqual((await encryptExperience(original,pass)).data,encrypted.data)
  await assert.rejects(decryptExperience(encrypted,randomUUID()))
  await assert.rejects(decryptExperience({...encrypted,iterations:1000},pass))
  const prefix = encrypted.data.startsWith('A')?'B':'A'
  await assert.rejects(decryptExperience({...encrypted,data:prefix+encrypted.data.slice(1)},pass))
  await seller(item.path+'/price',{price:50})
  await seller(path,data,409)
})
