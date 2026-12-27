// Practice-mode check against the real helper. Clicks nothing.
// Run: node checks/practice-check.mjs
import { spawn } from 'node:child_process';
const p = spawn(process.execPath, [new URL('../src/server.mjs', import.meta.url).pathname], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = new Map();
let buf = '', next = 1;
p.stdout.on('data', d => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    waiting.get(m.id)?.(m); waiting.delete(m.id);
  }
});
const ask = (method, params = {}) => new Promise(r => { const id = next++; waiting.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args = {}) => {
  const r = await ask('tools/call', { name, arguments: args });
  const parts = (r.result?.content || []).map(c => c.type === 'image' ? `[picture ${c.data.length} chars]` : c.text);
  console.log(`\n== ${name} ${JSON.stringify(args)}\n${r.error ? 'ERROR ' + JSON.stringify(r.error) : parts.join('\n')}`);
  return r;
};
await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'practice-check', version: '1' } });
await tool('status');
await tool('look');
await tool('point', { x: 200, y: 120, what: 'test point' });
await tool('click', { x: 200, y: 120, what: 'test click (practice: must not click)' });
await tool('status');
p.kill();
process.exit(0);
