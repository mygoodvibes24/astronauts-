// Solo and hosted games run the simulation here; guests talk to the host through the relay server.
import { Sim } from './sim.js';

const clone = (m) => JSON.parse(JSON.stringify(m));

export class Session {
  constructor(onMessage, onClosed) {
    this.onMessage = onMessage;
    this.onClosed = onClosed;
    this.id = 1;
    this.code = null;
    this.sim = null;
    this.ws = null;
    this.paused = false; // only ever set in solo games
  }

  startSolo(name) { this.#startSim(name); }

  async create(name) {
    await this.#open({ k: 'create' });
    this.#startSim(name);
  }

  async join(code, name) { await this.#open({ k: 'join', code, name }); }

  #startSim(name) {
    this.sim = new Sim((to, m) => {
      if (this.ws && to !== 1) this.#raw({ k: 'm', to, d: m });
      if (!to || to === 1) this.onMessage(clone(m));
    });
    this.sim.join(1, name);
    let last = performance.now();
    this.ticker = setInterval(() => {
      const now = performance.now();
      if (!this.paused) this.sim.update((now - last) / 1000);
      last = now;
    }, 33);
  }

  #raw(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  #open(hello) {
    return new Promise((resolve, reject) => {
      const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${location.pathname.replace(/[^/]*$/, '')}`);
      let ready = false;
      ws.onopen = () => this.#raw(hello);
      ws.onerror = () => { if (!ready) reject(new Error('Cannot reach the game server')); };
      ws.onclose = () => { if (ready) this.#end('CONNECTION LOST'); else reject(new Error('Cannot reach the game server')); };
      ws.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.k === 'joined') { ready = true; this.id = m.id; this.code = m.code; resolve(); }
        else if (m.k === 'error') reject(new Error(m.m));
        else if (m.k === 'closed') this.#end('THE HOST LEFT');
        else if (m.k === 'peer') { if (this.sim.join(m.id, m.name)) this.sim.sendState(m.id); }
        else if (m.k === 'left') this.sim.leave(m.id);
        else if (m.k === 'm') { if (this.sim) this.sim.receive(m.from, m.d); else this.onMessage(m.d); }
      };
    });
  }

  send(m) { if (this.sim) this.sim.receive(1, m); else this.#raw({ k: 'm', d: m }); }

  #end(reason) { if (this.done) return; this.close(); this.onClosed(reason); }
  close() { this.done = true; clearInterval(this.ticker); this.ws?.close(); }
}
