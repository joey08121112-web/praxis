$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {throw 'Install Rust with cargo and wasm32-unknown-unknown target first.'}
if (-not (Test-Path Cargo.lock)) {
 cargo generate-lockfile
 if ($LASTEXITCODE) {throw 'Lockfile failed'}
}
cargo test --locked
if ($LASTEXITCODE) { throw 'Rust test failure' }
cargo build --release --locked --target wasm32-unknown-unknown
if ($LASTEXITCODE) { throw 'Wasm compilation failed' }
$artifact='target/wasm32-unknown-unknown/release/praxis_escrow.wasm'
node ../validate-wasm.js $artifact
if ($LASTEXITCODE) { throw 'Wasm ABI validation failed' }
Get-FileHash -LiteralPath $artifact -Algorithm SHA256
if(Get-Command cosmwasm-check -ErrorAction SilentlyContinue){
 cosmwasm-check $artifact
 if ($LASTEXITCODE) {throw 'VM compatibility check failed'}
} else { throw 'cosmwasm-check missing. VM compatibility not established.' }
