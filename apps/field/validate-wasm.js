'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const data=fs.readFileSync(process.argv[2])
const moduleInfo=new WebAssembly.Module(data)
const exportsList=WebAssembly.Module.exports(moduleInfo)
for(const name of ['instantiate','execute','query','allocate','deallocate'])assert(exportsList.some(e=>e.name===name&&e.kind==='function'),'missing ABI '+name)
assert(exportsList.some(e=>e.kind==='memory'&&e.name==='memory'))
assert(WebAssembly.Module.imports(moduleInfo).every(i=>i.module==='env'))
console.log('PASS Wasm structure and exports. VM validation required separately.')

