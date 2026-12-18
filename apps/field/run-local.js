'use strict'
const {spawnSync}=require('node:child_process')
for(const file of ['test','check','client-test','sweep-test','expert-test','domain-test','interview-test','rc-test','ui-test','team-check','team-browser-test','rc3-test','rc4-test','rc5-test','rc6-test']){
 const r=spawnSync(process.execPath,[file+'.js'],{cwd:__dirname,stdio:'inherit',windowsHide:true})
 if(r.status!==0){console.error('FAILED',file);process.exit(1)}
}
console.log('LOCAL ONLY: 15 suites complete. Testnet and external expert acceptance pending.')