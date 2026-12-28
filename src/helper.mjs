// Talks to the Mac helper app (mac/OldHands.swift) over a private Unix socket.
// The helper is its own small app, so macOS asks for Screen Recording and
// Accessibility for it alone, not for your terminal or your AI app.

import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP_PATH = fileURLToPath(new URL('../build/OldHands.app', import.meta.url));
const SUPPORT = path.join(os.homedir(), 'Library', 'Application Support', 'OldHands');
const START_MS = 10_000;

export class MacHelper {
  #sock = null; #server = null; #starting = null;
  #buf = ''; #next = 1; #waiting = new Map();
  #offBy = ''; // why the person ended it, if they did
  onStopped = () => {};

  constructor({ mode = 'practice', pointerName = 'Old Hands', pointerImage = '' } = {}) {
    this.opts = { mode, pointerName, pointerImage };
  }

  async request(cmd, args = {}, timeoutMs = 20_000) {
    if (!this.#sock) await (this.#starting ??= this.#start().finally(() => { this.#starting = null; }));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.#waiting.delete(id); reject(new Error(`The helper app took too long (${cmd}).`)); }, timeoutMs);
      this.#waiting.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      this.#sock.write(`${JSON.stringify({ ...args, id, cmd })}\n`);
    });
  }

  openApp(name) {
    return new Promise((resolve, reject) => {
      execFile('/usr/bin/open', ['-a', name], e => (e ? reject(new Error(`No app called ${name}`)) : resolve()));
    });
  }

  close() { this.#sock?.end(); this.#server?.close(); }

  /** True once the person stopped it with Esc twice or from the menu bar. */
  get off() { return Boolean(this.#offBy); }

  /** Slides the pointer off the edge of the screen. Never starts a helper just for that. */
  async tuckAway() {
    if (!this.#sock) return;
    const { screen } = await this.request('state');
    if (this.#sock) await this.request('point', { x: screen.w + 200, y: screen.h + 200, label: '' });
  }

  async #start() {
    // Starting a fresh helper would undo the person's stop, so don't.
    if (this.#offBy) throw new Error(`The person ${this.#offBy} Old Hands. It stays off until they restart this AI app.`);
    if (!fs.existsSync(APP_PATH)) throw new Error('The helper app is not built yet. In the old-hands folder, run: npm run setup');
    fs.mkdirSync(SUPPORT, { recursive: true, mode: 0o700 });
    const sockPath = path.join(SUPPORT, `hands-${process.pid}.sock`); // one per server, so several AI apps can run at once
    fs.rmSync(sockPath, { force: true });
    this.#server?.close();
    const server = this.#server = net.createServer();
    const arrived = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`The helper app did not answer in ${START_MS / 1000} seconds. Is it allowed to run? Try: open "${APP_PATH}"`)), START_MS);
      server.once('error', e => { clearTimeout(t); reject(e); });
      server.once('connection', s => { clearTimeout(t); server.close(); resolve(s); }); // one helper only, then the door shuts
    });
    server.listen(sockPath, () => {
      fs.chmodSync(sockPath, 0o600);
      const { mode, pointerName, pointerImage } = this.opts;
      spawn('/usr/bin/open', ['-g', '-n', '-a', APP_PATH, '--args', '--socket', sockPath, '--mode', mode, '--name', pointerName,
        ...(pointerImage ? ['--image', pointerImage] : [])], { stdio: 'ignore', detached: true }).unref();
    });
    this.#use(await arrived.catch(e => { server.close(); throw e; }));
  }

  #use(sock) {
    this.#sock = sock; this.#buf = '';
    sock.setEncoding('utf8');
    sock.on('data', d => {
      this.#buf += d;
      for (let i; (i = this.#buf.indexOf('\n')) >= 0;) {
        const line = this.#buf.slice(0, i);
        this.#buf = this.#buf.slice(i + 1);
        try { this.#got(JSON.parse(line)); } catch { /* not a message */ }
      }
    });
    sock.on('error', () => {}); // 'close' follows and does the work
    sock.on('close', () => {
      this.#sock = null;
      for (const w of this.#waiting.values()) w.reject(new Error('The helper app closed.'));
      this.#waiting.clear();
    });
  }

  #got(msg) {
    if (msg.event) { this.#offBy = { stopped: 'stopped', quit: 'quit', resumed: '' }[msg.event] ?? this.#offBy; if (msg.event === 'stopped') this.onStopped(); return; }
    const w = this.#waiting.get(msg.id);
    if (!w) return;
    this.#waiting.delete(msg.id);
    if (msg.ok) w.resolve(msg); else w.reject(new Error(msg.error || 'The helper app had a problem.'));
  }
}

// A pretend Mac for the tests and for --fake: one screen, a few named elements, and a list of what "happened".
export class FakeHelper {
  constructor({ mode = 'practice' } = {}) {
    this.state = { mode, stopped: false, paused: false, secureInput: false, frontApp: 'Safari', screen: { w: 1440, h: 900 } };
    this.elements = []; // { x, y, w, h, role, subrole, title, ... }
    this.focusedEl = { role: 'AXTextField', title: 'Address and search' };
    this.openApps = ['Safari']; // apps with a window open, for the "left out of the picture" test
    this.done = []; this.cards = []; this.confirmAnswer = false;
    this.off = false; this.onStopped = () => {};
  }

  async request(cmd, a = {}) {
    const s = this.state;
    const fail = m => { throw new Error(m); };
    switch (cmd) {
      case 'state': return { ...s };
      case 'screenshot': {
        const width = Math.min(a.maxWidth, s.screen.w), scale = s.screen.w / width;
        const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='; // one clear pixel
        return { image, mimeType: 'image/png', width, height: Math.round(s.screen.h / scale), scale, hidden: this.openApps.filter(n => a.hide.includes(n)).length };
      }
      case 'elementAt': {
        const e = this.elements.find(e => a.x >= e.x && a.x <= e.x + e.w && a.y >= e.y && a.y <= e.y + e.h);
        return { element: e ? { app: s.frontApp, ...e } : null };
      }
      case 'focused': return { element: this.focusedEl };
      case 'confirm':
        this.cards.push(a);
        if (this.confirmAnswer === 'later') return new Promise(r => { this.answerCard = r; });
        return { yes: this.confirmAnswer, how: this.confirmAnswer ? 'click' : 'declined' };
      case 'dismiss': this.answerCard?.({ yes: false, how: 'cancelled' }); return {};
      case 'still': return {};
      case 'resume': if (s.stopped) fail('stopped; only the person can go on, from the menu bar'); s.paused = false; return {};
      case 'point': case 'click': case 'type': case 'key': case 'scroll':
        if (cmd !== 'point' && s.mode === 'practice') fail('practice mode');
        this.done.push({ cmd, ...a });
        return {};
      default: return fail(`unknown command ${cmd}`);
    }
  }

  async openApp(name) { this.state.frontApp = name; this.done.push({ cmd: 'open', name }); }

  async tuckAway() { this.done.push({ cmd: 'tuckAway' }); }

  close() {}
}
