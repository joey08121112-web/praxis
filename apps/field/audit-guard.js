'use strict'
const {verify}=require('./insights')
function intact(s){
 const trail=s.trail||[]
 return verify(trail)&&(!s.auditHead?trail.length===0:s.auditHead.count===trail.length&&s.auditHead.hash===trail.at(-1)?.hash)
}
function guard(s){
 if(!intact(s))throw Object.assign(Error('AUDIT_MISMATCH'),{status:409})
}
function checkpoint(s){
 const last=s.trail.at(-1)
 s.auditHead={count:s.trail.length,hash:last.hash}
}
module.exports={guard,checkpoint,intact}

