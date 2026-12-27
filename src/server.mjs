#!/usr/bin/env node
// Old Hands: an MCP server that gives an AI eyes and hands on an older Mac.
// No network code. It talks only to the AI app that started it (over stdin/stdout)
// and to its own helper app (over a private socket).

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { Hands } from './hands.mjs';
import { MacHelper, FakeHelper } from './helper.mjs';
import { instructions, toolList } from './tools.mjs';

export const { version: VERSION } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// MCP versions this server speaks, newest first.
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/** MCP over stdio: one JSON-RPC message per line. */
export function serve({ hands, input = process.stdin, output = process.stdout, onEnd = () => {} }) {
  const running = new Map(); // request id -> AbortController
  let queue = Promise.resolve(); // tool calls run one at a time: there is only one mouse
  const send = m => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);

  async function callTool(id, params) {
    const stop = new AbortController();
    running.set(id, stop);
    const turn = queue.then(async () => {
      if (stop.signal.aborted) return null;
      try { return await hands.call(params?.name, params?.arguments, { signal: stop.signal }); }
      catch (e) { return { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true }; }
    });
    queue = turn;
    const result = await turn;
    running.delete(id);
    if (!stop.signal.aborted) send({ id, result }); // a cancelled call gets no answer
  }

  function handle({ id, method, params }) {
    if (method === 'notifications/cancelled') return running.get(params?.requestId)?.abort();
    if (id === undefined || !method) return; // other notifications need no answer
    switch (method) {
      case 'initialize': return send({ id, result: {
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} }, serverInfo: { name: 'old-hands', version: VERSION }, instructions: instructions(hands.cfg),
      } });
      case 'ping': return send({ id, result: {} });
      case 'tools/list': return send({ id, result: { tools: toolList(hands.cfg) } });
      case 'tools/call': return callTool(id, params);
      default: return send({ id, error: { code: -32601, message: `Unknown method ${method}` } });
    }
  }

  let buf = '';
  input.setEncoding('utf8');
  input.on('data', d => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      if (msg && typeof msg === 'object') handle(msg);
    }
  });
  input.on('end', () => { for (const c of running.values()) c.abort(); onEnd(); });
}

// Run directly (also through a link, as npm makes), not when a test imports it.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fake = process.argv.includes('--fake');
  if (!fake && process.platform !== 'darwin') { console.error('Old Hands runs on a Mac. Use --fake to try the tools elsewhere.'); process.exit(1); }
  const config = loadConfig();
  if (config.problem) console.error(config.problem);
  const helper = fake ? new FakeHelper(config) : new MacHelper(config);
  serve({ hands: new Hands({ helper, config, log: !fake }), onEnd: () => { helper.close(); process.exit(0); } });
}
