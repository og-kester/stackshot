'use strict';
/* Palette renderer — dumb view over deck state pushed from main.
 *
 * Nothing here hardcodes product tunables: hover/expand is decided by the main
 * process (portable cursor polling) and the numbers come from constants.js via
 * window.stackshot.getConfig(). */

const CFG = window.stackshot.getConfig();

const stage = document.getElementById('stage');
const pill = document.getElementById('pill');
const pillCount = document.getElementById('pillCount');
const counterEl = document.getElementById('counter');
const cardsEl = document.getElementById('cards');
const emptyHint = document.getElementById('emptyHint');
const bundleBtn = document.getElementById('bundleBtn');
const flushBtn = document.getElementById('flushBtn');
const toastEl = document.getElementById('toast');

let items = []; // [{id,url,width,height,createdAt,ttlMs}]
let cardEls = new Map(); // id -> element
let expanded = false;
let toastTimer = null;
// While a native OS drag is in flight the source element must stay in the DOM
// and enabled. Removing or disabling it mid-gesture cancels the drag on some
// platforms, which looks exactly like "the app can't drag".
let dragInFlight = false;
let dragEndTimer = null;

function beginDrag(ids, mode) {
  dragInFlight = true;
  clearTimeout(dragEndTimer);
  dragEndTimer = setTimeout(() => {
    dragInFlight = false;
    render();
  }, 1500);
  window.stackshot.startDrag(ids, mode);
}

// --- hover / click-through state machine ------------------------------------

function setExpanded(v) {
  if (expanded === v) return;
  expanded = v;
  stage.classList.toggle('expanded', v);
  stage.classList.toggle('collapsed', !v);
}

// Main process owns hit-testing and pushes the expand state down.
window.stackshot.onExpanded((v) => setExpanded(v));

// The palette window is never click-through, so these are real pointer events.
// Listen on DOCUMENT, not window: in Electron a `mouseleave` bound to `window`
// never fires, which left the deck open forever once expanded. `mouseleave` on
// document is the event that actually fires when the pointer exits the window.
document.addEventListener('mouseover', () => window.stackshot.pointer('enter'));
document.addEventListener('mouseleave', () => window.stackshot.pointer('leave'));

// Right-click anywhere in the palette: context menu (flush / capture / quit).
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  window.stackshot.showMenu();
});

// --- deck state rendering ---------------------------------------------------

function fmtAge(createdAt, now) {
  const s = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s ago`;
}

function renderCard(item) {
  const card = document.createElement('div');
  card.className = 'card';
  card.dataset.id = item.id;

  const img = document.createElement('img');
  img.src = item.url;
  img.draggable = false;
  img.alt = '';
  card.appendChild(img);

  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.dataset.created = String(item.createdAt);
  meta.dataset.dims = `${item.width}×${item.height}`;
  card.appendChild(meta);

  // Per-card actions: copy to clipboard, remove from the deck.
  const actions = document.createElement('div');
  actions.className = 'card-actions';

  const copyBtn = document.createElement('button');
  copyBtn.className = 'card-btn';
  copyBtn.title = 'Copy image to clipboard';
  copyBtn.textContent = '⧉';
  copyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.stackshot.copyItem(item.id);
  });

  const removeBtn = document.createElement('button');
  removeBtn.className = 'card-btn';
  removeBtn.title = 'Remove from deck (file stays in temp until quit)';
  removeBtn.textContent = '✕';
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.stackshot.removeItem(item.id);
  });

  actions.appendChild(copyBtn);
  actions.appendChild(removeBtn);
  card.appendChild(actions);

  // TTL drain bar — the shelf life is the product, so it gets a visual.
  const ttl = document.createElement('div');
  ttl.className = 'ttl';
  ttl.innerHTML = '<span></span>';
  card.appendChild(ttl);

  // Drag a single card out.
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.card-btn')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    let armed = false;

    const move = (ev) => {
      if (!armed && (Math.abs(ev.clientX - startX) > CFG.dragThresholdPx ||
                     Math.abs(ev.clientY - startY) > CFG.dragThresholdPx)) {
        armed = true;
        card.classList.add('dragging');
        beginDrag([item.id], 'single');
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      }
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });

  return card;
}

function updateMeta() {
  const now = Date.now();
  cardEls.forEach((el, id) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    const meta = el.querySelector('.meta');
    const ttlLeft = item.createdAt + item.ttlMs - now;
    const expire = ttlLeft > 0 ? ` · ${Math.ceil(ttlLeft / 1000)}s` : ' · expiring';
    meta.textContent = `${meta.dataset.dims} • ${fmtAge(item.createdAt, now)}${expire}`;
    const bar = el.querySelector('.ttl > span');
    if (bar) {
      const pct = Math.max(0, Math.min(1, ttlLeft / item.ttlMs));
      bar.style.transform = `scaleX(${pct})`;
      bar.classList.toggle('low', pct < 0.25);
    }
  });
}

function render() {
  // Remove cards that are gone (evicted / dragged out / flushed / expired).
  if (!dragInFlight) {
    for (const [id, el] of cardEls) {
      if (!items.find((i) => i.id === id)) {
        el.classList.add('leaving');
        setTimeout(() => el.remove(), 200);
        cardEls.delete(id);
      }
    }
  }

  // Add / reorder new cards (state is newest-first from main).
  items.forEach((item, idx) => {
    let el = cardEls.get(item.id);
    if (!el) {
      el = renderCard(item);
      cardEls.set(item.id, el);
    }
    const target = cardsEl.children[idx];
    if (target !== el) cardsEl.insertBefore(el, target);
  });

  const n = items.length;
  pillCount.textContent = `${n}/${CFG.maxSlots}`;
  counterEl.textContent = `${n}/${CFG.maxSlots}`;
  emptyHint.style.display = n === 0 ? 'block' : 'none';
  if (!dragInFlight) {
    bundleBtn.disabled = n === 0;
  }
  bundleBtn.textContent = n > 0 ? `⤓ DRAG ALL STACK · ${n}` : '⤓ DRAG ALL STACK';
}

// --- wiring -----------------------------------------------------------------

window.stackshot.onDeckState((snap) => {
  items = snap;
  render();
});

window.stackshot.onFlash(() => {
  stage.classList.remove('flash');
  void stage.offsetWidth; // restart animation
  stage.classList.add('flash');
  setTimeout(() => stage.classList.remove('flash'), 700);
});

window.stackshot.onToast((msg) => {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 4000);
});

flushBtn.addEventListener('click', () => window.stackshot.flush());

const collapseBtn = document.getElementById('collapseBtn');
if (collapseBtn) {
  collapseBtn.addEventListener('click', () => window.stackshot.collapse());
}

bundleBtn.addEventListener('pointerdown', (e) => {
  if (items.length === 0) return;
  e.preventDefault();
  const startX = e.clientX;
  const startY = e.clientY;
  let armed = false;

  const move = (ev) => {
    if (!armed && (Math.abs(ev.clientX - startX) > CFG.dragThresholdPx ||
                   Math.abs(ev.clientY - startY) > CFG.dragThresholdPx)) {
      armed = true;
      bundleBtn.classList.add('dragging');
      beginDrag(items.map((i) => i.id), 'bundle');
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    }
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
});

setInterval(updateMeta, 1000);

// Ask main for the current deck on load.
window.stackshot.requestState();
