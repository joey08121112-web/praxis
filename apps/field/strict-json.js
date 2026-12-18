'use strict'
// Validate lexical constraints before object construction can discard duplicate keys.
module.exports=function strict(raw){
 const fail=()=>{throw new SyntaxError('invalid JSON')}
 const stack=[]
 for(let i=0;i<raw.length;i++){
  const c=raw[i]
  if(c==='{'||c==='['){if(stack.length>=64)fail();stack.push(c==='{'?new Set():null)}
  else if(c==='}'||c===']')stack.pop()
  else if(c==='"'){
   const start=i
   while(++i<raw.length&&raw[i]!=='"'){if(raw[i]==='\\')i++}
   const value=JSON.parse(raw.slice(start,i+1))
   if(!value.isWellFormed())fail()
   let j=i+1
   while(j<raw.length&&/\s/.test(raw[j]))j++
   if(raw[j]===':'){
    const keys=stack.at(-1)
    if(!keys||keys.has(value))fail()
    keys.add(value)
   }
  }
 }
 return JSON.parse(raw,(k,v,ctx)=>{
  if(typeof v==='number'&&(!Number.isSafeInteger(v)||String(v)!==ctx.source))fail()
  return v
 })
}
