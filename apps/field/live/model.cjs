'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const cases=require('../ops/qwen.cjs').cases
async function candidate(n,send){
 assert(n===1||n===2)
 const [lookup,retry,cap]=cases[n-1]
 const text=lookup+'。'+retry
 const result=await require('../draft')({excerpt:text,consent:true,provider:'dashscope'},send)
 assert.deepEqual(result.quotes,[lookup,retry])
 assert.equal(result.cap,cap)
 return {text,cap:result.cap,source:'dashscope/qwen-plus'}
}
async function live(n){
 const file=path.join(process.env.LOCALAPPDATA,'Praxis','qwen-key.txt')
 const st=fs.lstatSync(file)
 assert(st.isFile()&&st.size<1024)
 const k=fs.readFileSync(file,'utf8').trim()
 assert(/^sk-(?=.{16,}$)[\w-]+(?:\.[\w-]+)*$/.test(k))
 const old=process.env.DASHSCOPE_API_KEY
 try{
  process.env.DASHSCOPE_API_KEY=k
  return await candidate(n,async(url,opts)=>{
   assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
   return fetch(url,opts)
  })
 }finally{if(old===undefined)delete process.env.DASHSCOPE_API_KEY;else process.env.DASHSCOPE_API_KEY=old}
}
module.exports={live,candidate,cases}
