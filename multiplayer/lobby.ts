import './style.css';
import { PISTES } from '../src/world/pistes';
import type { Connection } from './connection';
import { CAPACITY, CODE_LENGTH, type Frame, type Player, VILLAGE } from './protocol';

export const COLOURS = ['#ffc22e', '#57e1db', '#ff9db2', '#b5a4ff'];

const content = /* html */ `
  <header><h2 class="show" id="mp-title">Multiplayer</h2>
    <button id="mp-close" aria-label="Close multiplayer">×</button>
  </header>
  <form id="mp-enter">
    <label>Skier name
      <input id="mp-name" maxlength="16" autocomplete="nickname" placeholder="Choose a name" autofocus>
    </label>
    <button class="pill go" type="submit" id="mp-create">Create room</button>
    <div class="mp-join">
      <label>Room code
        <input id="mp-code" maxlength="${CODE_LENGTH}" autocomplete="off" autocapitalize="characters"
          spellcheck="false" placeholder="6 letters or digits">
      </label>
      <button class="pill" type="submit" id="mp-join">Join room</button>
    </div>
  </form>
  <div id="mp-room" hidden>
    <div class="mp-code">
      <div>Room code<strong class="show" id="mp-key"></strong></div>
      <button class="pill" id="mp-copy">Copy invite</button>
    </div>
    <input id="mp-link" aria-label="Invite link" readonly hidden>
    <ul id="mp-players"></ul>
    <label>Start at
      <select id="mp-place">
        ${PISTES.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}
        <option value="${VILLAGE}">The lodge</option>
      </select>
    </label>
    <p id="mp-instructions"></p>
    <div class="mp-actions">
      <button class="pill go" id="mp-start">Start together</button>
      <button class="pill" id="mp-free">Play freely</button>
      <button id="mp-leave">Leave room</button>
    </div>
  </div>
  <p role="status" id="mp-status"></p>`;

function activity(frame?: Frame | null) {
  if (!frame) {
    return 'Menu';
  }
  if (frame.paused) {
    return 'Paused';
  }
  if (frame.score !== null) {
    return `${frame.finished ? 'Finish · ' : ''}${frame.score.toLocaleString('en')} pts`;
  }
  return { walk: 'On foot', lift: 'On lift', ski: 'Skiing' }[frame.mode];
}

export class Lobby {
  private menu = document.createElement('button');
  private pause = document.createElement('button');
  private dialog = document.createElement('dialog');
  private hud = document.createElement('ul');
  private rows = new Map<number, HTMLElement[]>();
  private find = <T extends HTMLElement = HTMLElement>(id: string) =>
    this.dialog.querySelector<T>(`#mp-${id}`)!;
  private pending = false;

  constructor(
    private connection: Connection,
    private toast: (text: string) => void,
  ) {
    const { dialog, find, hud, menu, pause } = this;
    dialog.id = 'mp';
    dialog.setAttribute('aria-labelledby', 'mp-title');
    dialog.innerHTML = content;
    document.body.append(dialog);
    hud.id = 'mp-crew';
    document.querySelector('#hud')!.append(hud);
    for (const button of [menu, pause]) {
      button.className = 'pill mp-open';
      button.textContent = 'Multiplayer';
      button.onclick = () => this.open();
    }
    document.querySelector('#menu .top')!.prepend(menu);
    document.querySelector('#pause .row')!.append(pause);

    // Keep typing a name, space, Enter and Escape out of the game's shortcuts.
    dialog.onkeydown = (e) => e.stopPropagation();
    dialog.oncancel = (e) => {
      e.preventDefault();
      this.close();
    };
    find('close').onclick = find('free').onclick = () => this.close();
    find('leave').onclick = () => {
      this.connection.leave();
      dialog.close();
    };
    const code = find<HTMLInputElement>('code');
    const name = find<HTMLInputElement>('name');
    const create = find<HTMLButtonElement>('create');
    const join = find<HTMLButtonElement>('join');
    const choose = () => {
      join.classList.toggle('go', !!code.value);
      create.classList.toggle('go', !code.value);
      // Enter always takes the invited player to the room in the link.
      create.type = code.value ? 'button' : 'submit';
    };
    code.oninput = choose;
    create.onclick = (e) => {
      e.preventDefault();
      if (!this.pending) {
        connection.enter(name.value, '');
      }
    };
    find<HTMLFormElement>('enter').onsubmit = (e) => {
      e.preventDefault();
      const key = code.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(key)) {
        this.status('Enter the six characters from your invite.');
        code.focus();
      } else if (!this.pending) {
        connection.enter(name.value, key);
      }
    };
    find('copy').onclick = () => void this.invite();
    const place = find<HTMLSelectElement>('place');
    place.onchange = () => connection.send({ type: 'pick', place: Number(place.value) });
    find('start').onclick = () => connection.send({ type: 'start' });

    const invited = new URL(location.href).searchParams.get('room');
    if (invited) {
      code.value = invited.slice(0, CODE_LENGTH);
      choose();
      this.open();
    }
  }

  get waiting() {
    return this.dialog.open;
  }

  private open() {
    this.dialog.showModal();
    if (this.connection.connected) {
      this.connection.send({ type: 'wait', waiting: true });
    }
  }

  close(starting = false) {
    if (!starting) {
      if (this.connection.connected) {
        this.connection.send({ type: 'wait', waiting: false });
      } else if (this.pending) {
        this.connection.leave();
      }
    }
    this.dialog.close();
  }

  status(text: string, pending = false) {
    const { find, connection } = this;
    this.pending = pending;
    find<HTMLButtonElement>('join').disabled = find<HTMLButtonElement>('create').disabled = this.pending;
    find('status').textContent = text;
    if (text && !this.waiting) {
      this.toast(text);
    }
    const inRoom = !!connection.code;
    find('enter').hidden = inRoom;
    find('room').hidden = !inRoom;
    find('key').textContent = connection.code;
    if (this.waiting && !this.dialog.contains(document.activeElement)) {
      find(inRoom ? 'copy' : 'name').focus();
    }
    if (!inRoom) {
      find('link').hidden = true;
      find('copy').textContent = 'Copy invite';
    }
  }

  private async invite() {
    const link = new URL(location.pathname, location.origin);
    link.searchParams.set('room', this.connection.code);
    const input = this.find<HTMLInputElement>('link');
    input.value = link.href;
    try {
      await navigator.clipboard.writeText(link.href);
      this.find('copy').textContent = 'Copied!';
    } catch {
      // Local network HTTP often has no clipboard API.
      input.hidden = false;
      input.select();
    }
  }

  room(players: Player[], place: number) {
    const {
      connection: { id, code },
      find,
      hud,
    } = this;
    const group = players.filter((p) => p.waiting);
    const host = group[0];
    const choosing = host?.id === id;
    for (const button of [this.menu, this.pause]) {
      button.textContent = code ? `Room ${code} · ${players.length}/${CAPACITY}` : 'Multiplayer';
    }
    const select = find<HTMLSelectElement>('place');
    select.value = String(place);
    select.disabled = !choosing;
    find('start').hidden = !choosing;
    find('start').textContent = group.length > 1 ? 'Start together' : 'Start now';
    find('instructions').textContent = choosing
      ? group.length > 1
        ? 'Start everyone waiting here. Players already exploring keep going.'
        : 'Share your code with friends or start now. They can join you later.'
      : host
        ? `${host.name} will start everyone waiting here.`
        : 'Waiting for a connection…';
    const list = find('players');
    list.replaceChildren();
    hud.replaceChildren();
    this.rows.clear();
    for (const player of players) {
      const { name, waiting } = player;
      const rows: HTMLElement[] = [];
      for (const parent of player.id === id ? [list] : [list, hud]) {
        const row = document.createElement('li');
        row.style.setProperty('--player', COLOURS[player.id]);
        const label = document.createElement('b');
        label.textContent = player.id === id ? `${name} (you)` : name;
        const detail = document.createElement('span');
        detail.textContent = player === host ? 'Choosing' : waiting ? 'Ready' : 'Menu';
        if (!waiting) {
          rows.push(detail);
        }
        row.append(label, detail);
        parent.append(row);
      }
      this.rows.set(player.id, rows);
    }
  }

  update(id: number, frame: Frame | null) {
    const rows = this.rows.get(id);
    if (rows?.length) {
      const text = activity(frame);
      for (const row of rows) {
        if (row.textContent !== text) {
          row.textContent = text;
        }
      }
    }
  }
}
