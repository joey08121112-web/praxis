@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
title Praxis - Qwen
set "NODE_OPTIONS="
set "NODE_PATH="
set "DASHSCOPE_API_KEY="
cd /d "%~dp0" || exit /b 1
if not exist ".\server.js" (
 echo 请把启动器放在 PraxisRC6Q1 文件夹中。
 pause
 exit /b 1
)
if not exist "%ProgramFiles%\nodejs\node.exe" (
 echo 请先安装 Node.js 24。
 pause
 exit /b 1
)
"%ProgramFiles%\nodejs\node.exe" -e "const fs=require('node:fs'),p=require('node:path'),cp=require('node:child_process'),hash=x=>require('node:crypto').createHash('sha256').update(x).digest('hex'); const stop=m=>{console.log(m);process.exit(1)};try{const root=p.resolve('.'),files=fs.readdirSync(root).filter(n=>/\.(js|html|css)$/.test(n)).sort();const build=hash(files.map(n=>n+':'+hash(fs.readFileSync(p.join(root,n)))).join('\n'));if(build!=='33ef1696708652f314328ad506b58fbc0c39bf9cb00ede7ca5713899dffafc8a')stop('工作台文件有变化，已停止，未读取密钥。');const dir=p.join(process.env.LOCALAPPDATA,'Praxis'),file=p.join(dir,'qwen-key.txt');fs.mkdirSync(dir,{recursive:true});if(!fs.existsSync(file))fs.writeFileSync(file,'',{flag:'wx'});const read=()=>{if(fs.lstatSync(file).isSymbolicLink()||fs.statSync(file).size>1024)stop('请检查密钥文件。');return fs.readFileSync(file,'utf8').trim()};let key=read();const valid=()=>/^sk-(?=.{16,}$)[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(key);if(!valid()){console.log('请在记事本粘贴完整的 sk- 密钥，按 Ctrl+S 保存，再关闭记事本。');console.log(file);cp.spawnSync(p.join(process.env.SystemRoot,'System32','notepad.exe'),[file],{stdio:'ignore'});key=read();if(!valid())stop('尚未读到有效格式的密钥，请保存文件后再次双击启动器。')}console.log('已读取本机密钥，尚未验证 API。请在浏览器打开 http://127.0.0.1:18756 ，用 author 配对。');const result=cp.spawnSync(process.execPath,['server.js'],{cwd:root,stdio:'inherit',env:{...process.env,DASHSCOPE_API_KEY:key}});process.exit(result.status===0?0:1)}catch{stop('启动失败，请检查项目目录和用户目录的访问权限。')}"
if errorlevel 1 pause
endlocal

