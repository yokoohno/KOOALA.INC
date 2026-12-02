/* ui.js — HUD, roster, panel karyawan (Chat / Task / Hasil), group chat @mention, pengaturan API, toast, banner */
(function () {
  'use strict';
  const KO = (window.KO = window.KO || {});
  const U = (KO.ui = {});
  const $ = (s, r) => (r || document).querySelector(s);

  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (let i = 2; i < arguments.length; i++) {
      const kids = [].concat(arguments[i]);
      kids.forEach((c) => { if (c == null || c === false) return; el.append(c.nodeType ? c : document.createTextNode(String(c))); });
    }
    return el;
  }

  /* ====== state UI ====== */
  const ui = { type: null, id: null, tab: 'chat', kind: 'all', showAll: false, expanded: {}, confirmDel: null, prefill: null };
  const unread = { mili: 0, lennon: 0, ringo: 0, paul: 0, george: 0, bhola: 0, adit: 0, yokoono: 0, group: 0 };
  const faceCache = {};
  let refs = {};

  function face(id) {
    if (faceCache[id]) return faceCache[id];
    try { faceCache[id] = KO.scene.faceDataURL(id, 'smile'); } catch (e) { faceCache[id] = ''; }
    return faceCache[id];
  }
  function avatar(emp, size) {
    const s = size || 36;
    const img = face(emp.id);
    if (img) return h('img', { class: 'avatar', src: img, width: s, height: s, alt: emp.name, style: 'width:' + s + 'px;height:' + s + 'px;background:' + emp.color });
    return h('span', { class: 'avatar', style: 'width:' + s + 'px;height:' + s + 'px;background:' + emp.color, text: emp.name[0] });
  }
  function timeAgo(t) {
    const d = new Date(t); return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  function isSide() { return window.innerWidth >= 900 && window.innerWidth > window.innerHeight; }

  function statusOf(id) {
    if (KO.run.working[id]) return { key: 'busy', text: 'Sedang Mengerjakan…' };
    if (KO.isReplying(id)) return { key: 'reply', text: 'Mengetik balasan…' };
    if (KO.mode !== 'closed' && KO.scene && KO.scene.isMeeting && KO.scene.isMeeting(id)) return { key: 'meeting', text: 'Meeting' };
    if (KO.mode === 'break') return { key: 'break', text: 'Istirahat' };
    if (KO.mode === 'closed') return { key: 'closed', text: 'Pulang' };
    return { key: 'work', text: 'Bekerja' };
  }

  /* ====== toast ====== */
  let toastTimer = null;
  U.toast = function (text) {
    const t = $('#toast'); t.textContent = text; t.hidden = false; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => (t.hidden = true), 250); }, 3800);
  };

  /* ====== HUD: jam + roster ====== */
  U.renderClock = function (min, status, simMode) {
    $('#clockTime').textContent = KO.clock.timeString(min);
    $('#clockStatus').textContent = status.label + (simMode !== 'auto' ? ' · simulasi' : '');
    $('#clockDot').className = 'dot d-' + status.mode;
  };

  /* bar atas: hanya "View" (reset kamera & tutup panel), plus tombol Grup dan API di baris jam */
  U.renderRoster = function () {
    const box = $('#roster'); box.replaceChildren();
    box.append(h('button', { class: 'chip emp all' + (ui.type ? '' : ' on'), onclick: () => U.closePanel() },
      h('span', { class: 'all-ico', text: '🏢' }), h('span', { class: 'chip-name', text: 'View' })));
    const gb = $('#groupBadge'); gb.hidden = !unread.group; gb.textContent = unread.group;
  };

  /* ketuk area kosong di adegan 3D: label & panel karyawan tertutup */
  U.onEmptyTap = function () {
    if (ui.type === 'emp') U.closePanel();
    else { try { KO.scene.deselect(); } catch (e) { /* noop */ } }
  };

  /* ====== panel ====== */
  function shiftScene(open) {
    try { if (!open) KO.scene.setPanelShift(0, 0); else if (isSide()) KO.scene.setPanelShift(0.13, 0); else KO.scene.setPanelShift(0, 0.17); } catch (e) { /* scene belum siap */ }
  }
  U.closePanel = function () {
    ui.type = null; ui.id = null; $('#panel').classList.remove('open'); $('#panel').setAttribute('aria-hidden', 'true');
    shiftScene(false); try { KO.scene.overview(); } catch (e) { /* noop */ }
    U.renderRoster();
  };
  U.openEmp = function (id, tab, pre) {
    ui.type = 'emp'; ui.id = id; ui.tab = tab || ui.tab || 'chat'; if (ui.tab === 'group') ui.tab = 'chat';
    ui.prefill = pre || null; unread[id] = 0;
    try { KO.scene.focus(id); } catch (e) { /* noop */ }
    buildPanel(); shiftScene(true); U.renderRoster();
  };
  U.openGroup = function () {
    ui.type = 'group'; ui.id = 'group'; ui.tab = 'chat'; unread.group = 0; ui.prefill = null;
    try { KO.scene.overview(); } catch (e) { /* noop */ }
    buildPanel(); shiftScene(true); U.renderRoster();
  };

  function buildPanel() {
    const p = $('#panel'); p.replaceChildren(); p.classList.add('open'); p.setAttribute('aria-hidden', 'false');
    const group = ui.type === 'group';
    const emp = group ? null : KO.byId(ui.id);
    if (ui.tab === 'threads' && !(emp && emp.id === 'yokoono')) ui.tab = 'chat';          // tab Threads hanya milik YokoOno
    if ((ui.tab === 'task' || ui.tab === 'works') && emp && emp.id === 'yokoono') ui.tab = 'chat';   // YokoOno tidak punya tab Task/Hasil
    const head = h('div', { class: 'p-head', style: '--c:' + (emp ? emp.color : '#bfe3ff') },
      group ? h('div', { class: 'avatars' }, KO.TEAM.map((e) => avatar(e, 30))) : avatar(emp, 48),
      h('div', { class: 'p-title' },
        h('b', { text: group ? 'Group Chat Tim' : emp.name }),
        h('small', { id: 'pStatus', text: group ? 'Tag temanmu dengan @nama atau @all' : emp.role })),
      group || ui.tab === 'chat' ? h('button', { class: 'x kebab', 'aria-label': 'Menu chat', 'aria-haspopup': 'true', onclick: (ev) => { ev.stopPropagation(); const mn = $('#pMenu'); if (mn) mn.hidden = !mn.hidden; }, text: '⋯' }) : null,
      h('button', { class: 'x', 'aria-label': 'Tutup', onclick: U.closePanel, text: '✕' }));
    const tabs = h('div', { class: 'p-tabs', hidden: group });
    (emp && emp.id === 'yokoono' ? [['chat', '💬 Chat'], ['threads', '📣 Threads']] : [['chat', '💬 Chat'], ['task', '📝 Task'], ['works', '📂 Hasil']]).forEach(([k, label]) => {
      tabs.append(h('button', { class: 'tab' + (ui.tab === k ? ' on' : ''), 'data-tab': k, onclick: () => { ui.tab = k; ui.prefill = null; buildPanel(); } }, label));
    });
    const body = h('div', { class: 'p-body' });
    const foot = h('div', { class: 'p-foot' });
    p.append(head, tabs, body, foot);
    if (group || ui.tab === 'chat') p.append(chatMenu(group ? 'group' : ui.id, group ? 'tim' : emp.name));
    p.onclick = (ev) => { const mn = $('#pMenu'); if (mn && !mn.hidden && !ev.target.closest('.p-menu')) mn.hidden = true; };
    refs = { head, tabs, body, foot, group, emp };
    buildFoot(); renderBody(true);
    updatePanelStatus();
  }

  /* ---- menu ⋯ : Bersihkan Layar (memori tetap) & Reset Memori (topik baru). Konfirmasi dua ketukan di tempat, tanpa confirm() ---- */
  function chatMenu(ch, who) {
    const mn = h('div', { class: 'p-menu', id: 'pMenu', hidden: true, role: 'menu' });
    const item = (icon, title, sub, armedText, run) => {
      const t = h('b', { text: icon + ' ' + title }), b = h('small', { text: sub });
      const btn = h('button', { class: 'p-mi', type: 'button', role: 'menuitem' }, t, b); let timer = 0;
      const disarm = () => { clearTimeout(timer); timer = 0; btn.classList.remove('armed'); t.textContent = icon + ' ' + title; b.textContent = sub; };
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (!timer) { btn.classList.add('armed'); t.textContent = '⚠ Yakin? Ketuk lagi'; b.textContent = armedText; timer = setTimeout(disarm, 5000); return; }
        disarm(); mn.hidden = true; run();
      });
      return btn;
    };
    mn.append(
      item('🧹', 'Bersihkan Layar', 'Hapus tampilan saja — memori obrolan tetap, ' + who + ' masih nyambung topiknya', 'Layar dikosongkan. Memori tetap tersimpan.', () => { KO.store.clearScreen(ch); U.toast('Layar dibersihkan — memori tetap ✔'); }),
      item('🔄', 'Reset Memori (Topik Baru)', 'Kosongkan layar DAN lupakan percakapan sebelumnya', 'Layar + memori dikosongkan. Tidak bisa dibatalkan.', () => { KO.store.resetMemory(ch); U.toast('Memori direset — topik baru ✔'); }));
    return mn;
  }

  function updatePanelStatus() {
    const el = $('#pStatus'); if (!el || refs.group) return;
    const st = statusOf(ui.id); el.textContent = refs.emp.role + ' · ' + st.text;
  }

  /* ---- footer (composer) ---- */
  function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; }

  function buildFoot() {
    const f = refs.foot; f.replaceChildren(); f.hidden = ui.tab === 'threads';
    if (refs.group || ui.tab === 'chat') {
      const ch = refs.group ? 'group' : ui.id;
      const ta = h('textarea', { rows: '1', placeholder: refs.group ? 'Pesan… tag @nama atau @all' : 'Pesan untuk ' + refs.emp.name + '…', enterkeyhint: 'send', 'aria-label': 'Pesan' });
      const send = h('button', { class: 'send', 'aria-label': 'Kirim', text: '➤' });
      const doSend = () => {
        const v = ta.value.trim(); if (!v) return; ta.value = ''; autoGrow(ta); sugg.hidden = true;
        if (refs.group) KO.actions.sendGroup(v); else KO.actions.sendPrivate(ui.id, v);
      };
      send.addEventListener('click', doSend);
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); doSend(); } });
      const sugg = h('div', { class: 'sugg', hidden: true });
      if (refs.group) {
        const quick = h('div', { class: 'quick' }, KO.TEAM.concat([{ id: 'all', name: 'all', color: '#dfe4f5' }]).map((e) =>
          h('button', { class: 'qtag', style: '--c:' + e.color, onclick: () => insertTag(ta, e.id, sugg) , text: '@' + e.id })));
        f.append(quick);
        ta.addEventListener('input', () => { autoGrow(ta); updateSuggest(ta, sugg); });
        ta.addEventListener('click', () => updateSuggest(ta, sugg));
      } else ta.addEventListener('input', () => autoGrow(ta));
      f.append(sugg, h('div', { class: 'composer' }, ta, send));
      return;
    }
    if (ui.tab === 'task') {
      const emp = refs.emp;
      const ta = h('textarea', { rows: '3', placeholder: 'Tulis task untuk ' + emp.name + ' (' + emp.role + ')…', 'aria-label': 'Task' });
      const kindSel = h('select', { 'aria-label': 'Jenis hasil' }, emp.kinds.map((k) => h('option', { value: k, text: KO.KINDS[k].icon + ' ' + KO.KINDS[k].label })));
      kindSel.hidden = emp.kinds.length < 2;
      const attSel = h('select', { 'aria-label': 'Lampiran' }, h('option', { value: '', text: '📎 Tanpa lampiran' }),
        KO.store.state.works.slice(0, 25).map((w) => h('option', { value: w.id, text: '📎 ' + (KO.byId(w.emp) || {}).name + ': ' + w.title.slice(0, 40) })));
      if (ui.prefill) { ta.value = ui.prefill.text || ''; if (ui.prefill.attachId) attSel.value = ui.prefill.attachId; if (ui.prefill.kind && emp.kinds.includes(ui.prefill.kind)) kindSel.value = ui.prefill.kind; }
      const go = h('button', { class: 'primary', text: 'Beri Task' });
      go.addEventListener('click', () => {
        const v = ta.value.trim(); if (!v) { U.toast('Tulis dulu task-nya.'); return; }
        KO.actions.addTask(emp.id, { text: v, kind: kindSel.value || emp.kinds[0], attachId: attSel.value });
        ta.value = ''; ui.prefill = null; U.toast(emp.name + ' menerima task. Lihat statusnya di atas.');
      });
      f.append(ta, h('div', { class: 'row' }, kindSel, attSel), go);
      return;
    }
    // tab hasil: pintasan
    f.append(h('button', { class: 'primary ghost', onclick: () => { ui.tab = 'task'; buildPanel(); }, text: '📝 Beri Task ke ' + refs.emp.name }));
  }

  function insertTag(ta, id, sugg) {
    const pos = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    const before = ta.value.slice(0, pos), after = ta.value.slice(pos);
    const m = before.match(/@(\w*)$/);
    const start = m ? pos - m[0].length : pos;
    const needsSpace = start > 0 && !/\s$/.test(ta.value.slice(0, start));
    const ins = (needsSpace ? ' ' : '') + '@' + id + ' ';
    ta.value = ta.value.slice(0, start) + ins + after;
    const np = start + ins.length; ta.focus(); try { ta.setSelectionRange(np, np); } catch (e) { /* noop */ }
    sugg.hidden = true; autoGrow(ta);
  }
  function updateSuggest(ta, sugg) {
    const pos = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    const m = ta.value.slice(0, pos).match(/@(\w*)$/);
    if (!m) { sugg.hidden = true; return; }
    const q = m[1].toLowerCase();
    const opts = KO.TEAM.map((e) => ({ id: e.id, label: e.name + ' · ' + e.short, color: e.color })).concat([{ id: 'all', label: 'Semua tim', color: '#dfe4f5' }])
      .filter((o) => o.id.startsWith(q));
    if (!opts.length) { sugg.hidden = true; return; }
    sugg.replaceChildren(...opts.map((o) => h('button', { class: 'sg', style: '--c:' + o.color, onmousedown: (e) => e.preventDefault(), onclick: () => insertTag(ta, o.id, sugg) }, h('b', { text: '@' + o.id }), h('small', { text: o.label }))));
    sugg.hidden = false;
  }

  /* ---- body ---- */
  function renderBody(scrollEnd) {
    if (!ui.type) return;
    const b = refs.body; if (!b) return;
    const keepScroll = b.scrollTop, wasEnd = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
    b.replaceChildren();
    if (refs.group || ui.tab === 'chat') renderChat(b, refs.group ? 'group' : ui.id);
    else if (ui.tab === 'task') renderTasks(b);
    else if (ui.tab === 'threads') renderThreads(b);
    else renderWorks(b);
    if (refs.group || ui.tab === 'chat') { if (scrollEnd || wasEnd) b.scrollTop = b.scrollHeight; else b.scrollTop = keepScroll; }
    else b.scrollTop = scrollEnd ? 0 : keepScroll;
    refs.tabs.querySelectorAll('.tab').forEach((t) => {
      if (t.dataset.tab === 'task') { const n = KO.store.state.tasks.filter((x) => x.emp === ui.id && (x.status === 'working' || x.status === 'queued')).length; t.textContent = '📝 Task' + (n ? ' (' + n + ')' : ''); }
    });
  }

  /* teks balasan: tautan/sumber (URL, "(https://…)", blok "Sumber …:") → miring, kecil, abu-abu, bisa diketuk */
  function srcText(text) {
    text = String(text == null ? '' : text);
    const cut = text.search(/\n[ \t#*_]*Sumber\b[^\n]*(?::|\n)/i);
    const main = cut > 0 ? text.slice(0, cut) : text, tail = cut > 0 ? text.slice(cut) : '';
    const short = (u) => { try { const x = new URL(u); const p = (x.pathname + x.search).replace(/\/$/, ''); return x.hostname.replace(/^www\./, '') + (p.length > 1 ? (p.length > 26 ? p.slice(0, 24) + '…' : p) : ''); } catch (e) { return u; } };
    const a = (url, label) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: label || short(url) });
    const MD = /(\(?[ \t]*\[[^\]\n]+\]\([ \t]*https?:\/\/[^\s)]+[ \t]*\)[ \t]*\)?)/g;      // ([teks](url)) atau [teks](url) → tautan rapi
    const URLRE = /(\(?[ \t]*https?:\/\/[^\s)<>]+[ \t]*\)?)/g;
    const link = (str) => str.split(MD).flatMap((seg, i) => {
      if (i % 2 === 1) { const m = /\[([^\]\n]+)\]\(\s*(https?:\/\/[^\s)]+)\s*\)/.exec(seg); return [h('em', { class: 'src' }, a(m[2].replace(/[.,;]+$/, ''), m[1]))]; }
      return seg.split(URLRE).map((p, j) => {
        if (j % 2 === 0) return p;
        const m = /(https?:\/\/[^\s)<>]+)/.exec(p), url = m[1].replace(/[.,;]+$/, '');
        return h('em', { class: 'src' }, a(url));
      });
    });
    const out = link(main);
    if (tail) out.push(h('span', { class: 'src-block' }, ...link(tail)));
    return out;
  }

  function withMentions(text) {
    const parts = String(text).split(/(@(?:mili|lennon|ringo|paul|george|bhola|adit|yokoono|all)\b)/gi);
    return parts.map((p) => (/^@(mili|lennon|ringo|paul|george|bhola|adit|yokoono|all)$/i.test(p) ? h('span', { class: 'mention', text: p }) : p));
  }

  function renderChat(b, ch) {
    const list = KO.store.visible(ch);
    if (!list.length) {
      const last = KO.store.meta(ch).last, who = ch === 'group' ? 'Tim' : (KO.byId(ch) || { name: 'Agen' }).name;
      b.append(h('div', { class: 'empty-chat' }, h('div', { class: 'ec-ico', text: last === 'memory' ? '✨' : last === 'screen' ? '🧹' : '💬' }),
        h('b', { text: last === 'memory' ? 'Topik baru dimulai' : last === 'screen' ? 'Layar bersih' : 'Belum ada pesan' }),
        h('small', { text: last === 'memory' ? 'Memori direset — ' + who + ' mulai dari awal.' : last === 'screen' ? 'Memori obrolan masih tersimpan, ' + who + ' tetap nyambung dengan topik tadi.' : 'Tulis pesan di bawah untuk mulai ngobrol.' })));
    }
    list.forEach((m) => {
      if (m.from === 'boss') b.append(h('div', { class: 'msg boss' }, h('div', { class: 'bub' }, withMentions(m.text))));
      else if (m.from === 'sys') b.append(h('div', { class: 'msg sys' }, h('div', { class: 'bub' }, m.text)));
      else {
        const e = KO.byId(m.from); if (!e) return;
        const col = h('div', { class: 'col' }, h('small', { class: 'who' }, e.name, m.simulated ? h('em', { text: ' · simulasi' }) : null), h('div', { class: 'bub' }, ...srcText(m.text)));
        if (m.action) {                                   // konfirmasi aksi nyata → tombol buka Task
          col.append(h('div', { class: 'acts qa' }, h('button', { class: 'mini', onclick: () => U.openEmp(m.action.emp, 'task'), text: '📝 Buka di Task ' + (KO.byId(m.action.emp) || {}).name })));
        } else if (String(m.text).length >= 60 && m.from !== 'sys') {     // jawaban panjang → aksi cepat
          const nx = { mili: 'lennon', lennon: 'ringo', ringo: 'paul', paul: 'george', bhola: 'ringo', adit: null, yokoono: null }[m.from];
          const run = (to, handoff) => {
            const res = KO.actions.sendMessageToTask(ch, m.id, to, handoff);
            if (res.ok) U.toast((handoff ? 'Terkirim ke Task ' : 'Masuk ke Task ') + res.target.name + ' ✔ — ' + res.title); else U.toast('⚠ ' + res.error);
          };
          col.append(h('div', { class: 'acts qa' },
            h('button', { class: 'mini', onclick: () => run(m.from, false), text: '📝 Masukin Task' }),
            nx ? h('button', { class: 'mini', onclick: () => run(nx, true), text: '→ Kirim ke ' + KO.byId(nx).name }) : null));
        }
        b.append(h('div', { class: 'msg emp', style: '--c:' + e.color }, avatar(e, 30), col));
      }
    });
    Object.keys(KO.run.typing).filter((k) => k.startsWith(ch + '|')).forEach((k) => {
      const e = KO.byId(k.split('|')[1]);
      b.append(h('div', { class: 'msg emp typing', style: '--c:' + e.color }, avatar(e, 30), h('div', { class: 'col' }, h('small', { class: 'who', text: e.name + ' sedang mengetik…' }), h('div', { class: 'bub dots' }, h('i'), h('i'), h('i')))));
    });
  }

  /* ====== 📣 Threads (YokoOno): Preview & Edit Draft → Approve & Publish. Status disimpan di ui.threads agar tidak hilang saat panel digambar ulang. ====== */
  const TH_MAX = 500;
  function renderThreads(b) {
    const emp = refs.emp, st = ui.threads = ui.threads || { stage: 'idle', draft: '', resumeUrl: '', topic: '', state: 'idle', msg: '' };
    const busy = st.stage === 'loading' || st.stage === 'publishing', hasDraft = st.stage === 'draft' || st.stage === 'publishing';
    const status = h('div', { class: 'yk-status ' + st.state, role: 'status', 'aria-live': 'polite', text: st.msg });
    const show = (state, msg) => { st.state = state; st.msg = msg; status.className = 'yk-status ' + state; status.textContent = msg; };

    /* --- panel Preview & Edit Draft (menggantikan kartu biodata) --- */
    const prev = h('div', { class: 'yk-preview' + (hasDraft ? ' has' : '') }, h('div', { class: 'yk-ph' }, h('b', { text: '📝 Preview Draft Threads' }), h('small', { text: hasDraft ? 'Boleh diedit sebelum diposting' : '' })));
    let ta = null, count = null, check = null, approve = null;
    const refresh = () => {
      if (!ta) return;
      const v = ta.value, n = v.length, ok = /asuransi/i.test(v);
      count.textContent = n + ' / ' + TH_MAX + ' karakter'; count.classList.toggle('over', n > TH_MAX);
      check.className = 'yk-check ' + (ok ? 'ok' : 'bad'); check.textContent = ok ? '✓ Kata “asuransi” sudah ada' : '✗ Belum ada kata “asuransi”';
      if (approve && st.stage === 'draft') approve.disabled = !v.trim() || n > TH_MAX;
    };
    if (!hasDraft) {
      prev.append(h('p', { class: 'yk-empty', text: st.stage === 'loading' ? '⏳ n8n sedang meracik naskah…' : 'Belum ada draft. Masukkan topik (opsional) lalu klik Generate Draft untuk melihat naskah sebelum diposting.' }));
    } else {
      ta = h('textarea', { class: 'yk-draft', rows: '8', 'aria-label': 'Naskah Threads (bisa diedit)', spellcheck: 'true' }); ta.value = st.draft; ta.disabled = st.stage === 'publishing';
      ta.oninput = () => { st.draft = ta.value; refresh(); };
      count = h('span', { class: 'yk-count' }); check = h('span', { class: 'yk-check' });
      prev.append(ta, h('div', { class: 'yk-meta' }, count, check));
    }
    b.append(prev);

    /* --- topik + tombol --- */
    const topic = h('textarea', { rows: '2', maxlength: '300', placeholder: 'Topik postingan (opsional). Kosong = topik otomatis dari n8n.', 'aria-label': 'Topik postingan Threads' });
    topic.value = st.topic || ''; topic.oninput = () => { st.topic = topic.value; }; topic.disabled = busy;
    b.append(h('label', { class: 'f' }, h('span', { text: 'Topik postingan (opsional)' }), topic));

    const generate = async (again) => {
      if (busy) return;
      st.stage = 'loading'; show('loading', again ? 'Meminta draft baru ke n8n…' : 'Mengirim topik ke n8n, menunggu naskah…'); buildKeep();
      try {
        const r = await KO.ai.yokoonoPreview(topic.value.trim());
        st.draft = r.draft; st.resumeUrl = r.resumeUrl; st.stage = 'draft'; show('ok', '✅ Draft diterima. Periksa dan edit bila perlu, lalu Approve & Publish.');
      } catch (e) { st.stage = st.draft ? 'draft' : 'idle'; show('bad', '⚠ ' + KO.ai.humanize(e)); }
      buildKeep();
    };
    const buildKeep = () => { if (ui.tab === 'threads' && refs.body === b) renderBody(false); };

    const acts = h('div', { class: 'yk-actions' });
    if (!hasDraft) {
      const gen = h('button', { class: 'primary', type: 'button', text: busy ? '⏳ Meracik draft…' : '✨ Generate Draft Threads' }); gen.disabled = busy; gen.onclick = () => generate(false);
      acts.append(gen);
    } else {
      const regen = h('button', { class: 'primary ghost', type: 'button', text: '🔄 Regenerate' }); regen.disabled = busy; regen.onclick = () => generate(true);
      approve = h('button', { class: 'primary', type: 'button', text: st.stage === 'publishing' ? '⏳ Memposting…' : '✅ Approve & Publish ke Threads' });
      let armed = 0;
      approve.onclick = async () => {
        if (st.stage !== 'draft') return;
        if (!armed) {                                          // dua ketukan: memposting ke akun Threads publik
          approve.classList.add('armed'); approve.textContent = '⚠ Yakin posting? Ketuk lagi';
          armed = setTimeout(() => { armed = 0; approve.classList.remove('armed'); approve.textContent = '✅ Approve & Publish ke Threads'; }, 5000);
          show('idle', 'Ketuk sekali lagi dalam 5 detik untuk benar-benar memposting naskah ini.'); return;
        }
        clearTimeout(armed); armed = 0;
        const text = ta.value.trim(); st.stage = 'publishing'; show('loading', 'Mengirim naskah final ke n8n untuk diposting…'); buildKeep();
        try {
          const r = await KO.ai.yokoonoPublish(text, topic.value.trim(), st.resumeUrl);
          KO.store.addMsg('yokoono', 'sys', '📣 Naskah disetujui dan dikirim ke n8n untuk diposting ke Threads (' + text.length + ' karakter).');
          U.toast('✅ Berhasil: ' + r.message);
          ui.threads = { stage: 'idle', draft: '', resumeUrl: '', topic: '', state: 'ok', msg: '✅ ' + r.message + ' Draft direset, siap membuat yang baru.' };    // reset setelah sukses
        } catch (e) { st.stage = 'draft'; show('bad', '⚠ Gagal memposting: ' + KO.ai.humanize(e) + ' Naskahmu tetap tersimpan di kotak, bisa dicoba lagi.'); }
        buildKeep();
      };
      acts.append(regen, approve);
    }
    b.append(acts, status, h('p', { class: 'hint', text: hasDraft ? 'Yang diposting adalah isi kotak di atas (termasuk hasil editmu). Posting hanya terjadi setelah dua ketukan Approve.' : 'Tahap 1: n8n membuat naskah (belum diposting). Tahap 2: kamu cek/edit, lalu Approve & Publish.' }));
    refresh();
  }

  const STATUS_LABEL = { queued: 'Antre', working: 'Mengerjakan…', done: 'Selesai', failed: 'Gagal' };
  function renderTasks(b) {
    const tasks = KO.store.state.tasks.filter((t) => t.emp === ui.id);
    if (!tasks.length) { b.append(h('div', { class: 'empty' }, h('div', { class: 'big', text: '📝' }), 'Belum ada task untuk ' + refs.emp.name + '.', h('br'), 'Tulis di bawah — hasilnya masuk ke tab Hasil.')); return; }
    /* bar bersih-bersih: dua ketukan (konfirmasi di halaman, tanpa confirm()) */
    const mk = (label, pred, armLabel) => {
      const n = tasks.filter((t) => t.status !== 'working' && pred(t)).length;
      if (!n) return null;
      let timer = 0;
      const btn = h('button', { class: 'mini', type: 'button', text: label + ' (' + n + ')' });
      btn.onclick = () => {
        if (!timer) { btn.classList.add('armed'); btn.textContent = '⚠ Yakin hapus ' + n + '? Ketuk lagi'; timer = setTimeout(() => { timer = 0; btn.classList.remove('armed'); btn.textContent = label + ' (' + n + ')'; }, 5000); return; }
        clearTimeout(timer); const emp = ui.id;
        const k = KO.store.removeTasks((t) => t.emp === emp && pred(t)); U.toast('🗑 ' + k + ' task dihapus' + (armLabel || '') + '.');
      };
      return btn;
    };
    const bar = [mk('🧹 Hapus selesai', (t) => t.status === 'done'), mk('🧹 Hapus gagal', (t) => t.status === 'failed'), mk('🗑 Hapus semua', () => true, ' (yang sedang dikerjakan tetap jalan)')].filter(Boolean);
    if (bar.length) b.append(h('div', { class: 'acts task-bar' }, ...bar));
    tasks.forEach((t) => {
      const card = h('div', { class: 'task ' + t.status },
        h('div', { class: 'task-top' }, h('span', { class: 'pill-s ' + t.status, text: (t.status === 'working' ? '⚙ ' : '') + STATUS_LABEL[t.status] }),
          h('small', { text: KO.KINDS[t.kind].icon + ' ' + KO.KINDS[t.kind].label + ' · ' + timeAgo(t.t) })),
        t.handoff && t.from ? h('div', { class: 'task-from', text: '↪ Handoff dari ' + ((KO.byId(t.from) || {}).name || t.from) + (t.title ? ' · ' + t.title : '') }) : (t.via === 'chat' && t.title ? h('div', { class: 'task-from', text: '💬 Dari chat · ' + t.title }) : null),
        h('div', { class: 'task-text', text: t.via === 'chat' && t.text.length > 320 ? t.text.slice(0, 320) + '…' : t.text }));
      if (t.status === 'failed') card.append(h('div', { class: 'err', text: '⚠ ' + (t.error || 'Gagal.') }), h('button', { class: 'mini', onclick: () => KO.actions.retryTask(t.id), text: '↻ Coba lagi' }));
      if (t.status === 'done') {
        if (t.error) card.append(h('div', { class: 'err', text: '⚠ API gagal, ditampilkan simulasi: ' + t.error }));
        card.append(h('button', { class: 'mini', onclick: () => { ui.tab = 'works'; ui.kind = t.kind; ui.expanded[t.workId] = true; buildPanel(); }, text: '📂 Buka hasil' }));
      }
      if (t.status !== 'working') {                                    // hapus satu task (dua ketukan)
        let tm = 0; const del = h('button', { class: 'mini', type: 'button', text: '🗑 Hapus' });
        del.onclick = () => {
          if (!tm) { del.textContent = '⚠ Yakin? Ketuk lagi'; tm = setTimeout(() => { tm = 0; del.textContent = '🗑 Hapus'; }, 4000); return; }
          clearTimeout(tm); KO.store.removeTasks((x) => x.id === t.id); U.toast('🗑 Task dihapus.');
        };
        card.append(del);
      }
      b.append(card);
    });
  }

  const NEXT = { mili: 'lennon', lennon: 'ringo', ringo: 'paul', paul: 'george', george: null };
  const NEXT_TEXT = {
    lennon: 'Kerjakan arahan Owner di lampiran: cari tren hari ini/minggu ini yang relevan lalu susun 3 angle + split brief video & komik.',
    ringo: 'Ambil angle terbaik dari lampiran lalu tulis naskah lengkap: hook utama, isi per panel (komik 5 panel), draft caption (5 hashtag), dan 2 pilihan CTA halus.',
    paul: 'Ubah naskah di lampiran menjadi paket produksi siap eksekusi (komik 4–5 panel dengan mili, atau video bila dipilih).',
    george: 'Audit hasil di lampiran dengan 5 kriteria QC dan checklist yang tersedia, lalu tulis versi final yang siap dipakai.',
    bhola: 'Siapkan data dasar & simulasi hitungan yang rapi dari lampiran (asumsi jelas, tanpa angka karangan).',
    adit: 'Susun jadwal follow-up/reminder dan draf pesan reminder hangat dari lampiran (draf saja, belum dikirim).',
    yokoono: 'Susun draf postingan Threads dari lampiran (hook, isi singkat, 3-5 hashtag). Draf saja.'
  };

  function renderWorks(b) {
    /* kategori per agen: hanya jenis hasil milik agen ini (Adit → Client, Paul → Comic & Video, dst). Mode "Semua tim" → hanya jenis yang ada hasilnya. */
    const mine = KO.store.state.works.filter((w) => ui.showAll || w.emp === ui.id);
    const kinds = ui.showAll ? Object.keys(KO.KINDS).filter((k) => mine.some((w) => w.kind === k)) : (refs.emp.kinds || []).filter((k) => KO.KINDS[k]);
    if (ui.kind !== 'all' && kinds.indexOf(ui.kind) < 0) ui.kind = 'all';
    const works = mine.filter((w) => ui.kind === 'all' || w.kind === ui.kind);
    const countOf = (k) => mine.filter((w) => k === 'all' || w.kind === k).length;
    const chips = h('div', { class: 'chips' });
    [['all', 'Semua']].concat(kinds.length > 1 || ui.showAll ? kinds.map((k) => [k, KO.KINDS[k].icon + ' ' + KO.KINDS[k].label]) : []).forEach(([k, label]) => {
      chips.append(h('button', { class: 'kchip' + (ui.kind === k ? ' on' : ''), onclick: () => { ui.kind = k; renderBody(); }, text: label + ' ' + countOf(k) }));
    });
    chips.append(h('button', { class: 'kchip toggle' + (ui.showAll ? ' on' : ''), onclick: () => { ui.showAll = !ui.showAll; renderBody(); }, text: ui.showAll ? '👥 Semua tim' : '👤 ' + refs.emp.name }));
    b.append(chips);
    if (!works.length) { b.append(h('div', { class: 'empty' }, h('div', { class: 'big', text: '📂' }), 'Belum ada hasil di kategori ini.', h('br'), 'Beri task, hasilnya muncul di sini.')); return; }
    works.forEach((w) => b.append(workCard(w)));
  }

  function panelGallery(w) {
    return h('div', { class: 'panels' }, w.images.map((m, idx) => {
      const btnRe = h('button', { class: 'mini', type: 'button', text: '↻ Ulang' });
      btnRe.addEventListener('click', async (ev) => {
        ev.stopPropagation(); btnRe.disabled = true; btnRe.textContent = '⏳ Membuat…';
        const r = await KO.actions.regeneratePanel(w.id, idx);
        if (!r.ok) { U.toast('⚠ ' + r.error); btnRe.disabled = false; btnRe.textContent = '↻ Ulang'; }
      });
      const body = m.url
        ? h('img', { src: m.url, alt: 'Panel ' + m.panel, loading: 'lazy' })
        : h('div', { class: 'panel-err', text: '⚠ ' + (m.error || 'Gambar belum tersedia.') });
      const acts = h('div', { class: 'acts' });
      if (m.url) {
        const ext = (/^data:image\/(\w+)/.exec(m.url) || [])[1] || 'png';
        acts.append(h('a', { class: 'mini', href: m.url, download: 'kooala-komik-panel-' + m.panel + '.' + ext, text: '⬇ Download' }));
      }
      acts.append(btnRe);
      return h('div', { class: 'panel-card' }, h('small', { text: 'Panel ' + m.panel }), body, acts);
    }));
  }

  /* video Paul: satu kartu per shot, tombol "Buat video" (Veo 8 dtk, berbayar, wajib konfirmasi). */
  function videoGallery(w) {
    const shots = KO.ai.splitShots(w.body), saved = {}; (w.videos || []).forEach((v) => { saved[v.shot] = v; });
    const blobs = () => (KO.run.vblobs = KO.run.vblobs || {});
    return h('div', { class: 'vids' }, h('small', { class: 'vids-note', text: '🎬 Klip 8 dtk per shot · vertikal 9:16 · berbayar (Veo)' }), shots.map((sh) => {
      const v = saved[sh.shot], wrap = h('div', { class: 'vid-card' }), acts = h('div', { class: 'acts' });
      wrap.append(h('small', { text: sh.whole ? 'Seluruh brief' : 'Shot ' + sh.shot }));
      const showVideo = (blob) => {
        wrap.querySelectorAll('.vid-slot').forEach((n) => n.remove());
        const slot = h('div', { class: 'vid-slot' }, h('video', { src: blob, controls: true, playsinline: true, preload: 'metadata' }));
        wrap.insertBefore(slot, acts);
        acts.querySelectorAll('.dl').forEach((n) => n.remove());
        acts.prepend(h('a', { class: 'mini dl', href: blob, download: 'kooala-video-shot-' + sh.shot + '.mp4', text: '⬇ Download' }));
      };
      const note = (t, bad) => { wrap.querySelectorAll('.vid-msg').forEach((n) => n.remove()); if (t) wrap.insertBefore(h('div', { class: bad ? 'panel-err vid-msg' : 'vid-msg', text: t }), acts); };
      const btn = h('button', { class: 'mini', type: 'button', text: v && v.uri ? '↻ Buat ulang' : '🎬 Buat video' });
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (!btn._armed) { btn._armed = true; btn.textContent = '⚠ Berbayar (Veo) — tap lagi untuk lanjut'; note('Klip 8 detik memakai API BERBAYAR ke akun Google AI Anda (butuh billing aktif; tarif: ai.google.dev/pricing). Proses ±1–6 menit, biarkan aplikasi terbuka. Tap tombol sekali lagi untuk melanjutkan.'); setTimeout(() => { if (btn._armed && !btn.disabled) { btn._armed = false; btn.textContent = v && v.uri ? '↻ Buat ulang' : '🎬 Buat video'; note(''); } }, 8000); return; }
        btn._armed = false;
        btn.disabled = true; btn.textContent = '⏳ Membuat…'; note('');
        const r = await KO.actions.makeVideo(w.id, sh.shot, sh.text, (n) => { btn.textContent = '⏳ Menunggu ' + (n * 10) + ' dtk'; });
        if (!r.ok) { U.toast('⚠ ' + r.error); }
        // makeVideo mengubah work → daftar dirender ulang oleh bus 'works'
      });
      if (v && v.uri) {
        if (blobs()[v.uri]) showVideo(blobs()[v.uri]);
        else {
          const load = h('button', { class: 'mini', type: 'button', text: '▶ Muat video' });
          load.addEventListener('click', async (ev) => {
            ev.stopPropagation(); load.disabled = true; load.textContent = '⏳ Mengunduh…';
            const r = await KO.actions.loadVideo(v.uri);
            if (r.ok) { showVideo(r.blob); load.remove(); } else { note(r.error, true); load.disabled = false; load.textContent = '▶ Muat video'; }
          });
          acts.append(load);
        }
      } else if (v && v.error) note(v.error, true);
      acts.append(btn);
      wrap.append(acts);
      return wrap;
    }));
  }

  function workCard(w) {
    const e = KO.byId(w.emp), k = KO.KINDS[w.kind] || { icon: '📄', label: w.kind };
    const open = !!ui.expanded[w.id];
    const swatches = (w.kind === 'comic' || w.kind === 'video') ? (w.body.match(/#[0-9a-fA-F]{6}\b/g) || []).slice(0, 8) : [];
    const card = h('div', { class: 'work' + (open ? ' open' : ''), style: '--c:' + (e ? e.color : '#ddd') },
      h('div', { class: 'work-top', onclick: () => { ui.expanded[w.id] = !ui.expanded[w.id]; renderBody(); } },
        h('span', { class: 'kind', text: k.icon + ' ' + k.label }),
        w.seed ? h('span', { class: 'tagx seed', text: 'Contoh awal' }) : null,
        w.simulated ? h('span', { class: 'tagx sim', text: 'Simulasi' }) : null,
        w.status ? h('span', { class: 'tagx qc ' + (w.status === 'PERLU PERBAIKAN' ? 'bad' : 'ok'), text: w.status }) : null),
      h('div', { class: 'work-title', onclick: () => { ui.expanded[w.id] = !ui.expanded[w.id]; renderBody(); }, text: w.title }),
      h('small', { class: 'work-meta', text: (e ? e.name : '') + ' · ' + timeAgo(w.t) }),
      swatches.length ? h('div', { class: 'sw' }, swatches.map((c) => h('i', { style: 'background:' + c, title: c }))) : null,
      (w.images && w.images.length) ? panelGallery(w) : null,
      (w.emp === 'paul' && w.kind === 'video' && !w.simulated && !w.seed) ? videoGallery(w) : null,
      h('pre', { class: 'work-body' }, ...srcText(w.body)));
    const acts = h('div', { class: 'acts' },
      h('button', { class: 'mini', onclick: () => { ui.expanded[w.id] = !ui.expanded[w.id]; renderBody(); }, text: open ? '▲ Tutup' : '▼ Buka' }),
      h('button', { class: 'mini', onclick: () => copyText(w.title + '\n\n' + w.body), text: '⧉ Salin' }));
    const nx = NEXT[w.emp];
    if (nx) {
      acts.append(h('button', { class: 'mini', onclick: () => {
        const res = KO.actions.handoffWork(w, nx);
        if (res.ok) { U.toast('Terkirim ke Task ' + KO.byId(nx).name + ' ✔ — ' + w.title); U.openEmp(nx, 'task'); } else U.toast('⚠ ' + res.error);
      }, text: '→ Kirim ke ' + KO.byId(nx).name }));
      acts.append(h('button', { class: 'mini', onclick: () => U.openEmp(nx, 'task', { text: NEXT_TEXT[nx], attachId: w.id, kind: nx === 'paul' ? 'comic' : undefined }), text: '✎ Edit dulu' }));
    }
    acts.append(h('button', { class: 'mini danger', onclick: () => {
      if (ui.confirmDel === w.id) { ui.confirmDel = null; KO.store.removeWork(w.id); } else { ui.confirmDel = w.id; renderBody(); setTimeout(() => { if (ui.confirmDel === w.id) { ui.confirmDel = null; renderBody(); } }, 3000); }
    }, text: ui.confirmDel === w.id ? 'Yakin hapus?' : '🗑' }));
    card.append(acts);
    return card;
  }

  function copyText(text) {
    const fallback = () => {
      try { const ta = h('textarea', { style: 'position:fixed;opacity:0;top:0' }); ta.value = text; document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
    };
    const done = (ok) => U.toast(ok ? 'Tersalin ✔' : 'Gagal menyalin — tekan lama teks untuk menyalin manual.');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(fallback()));
    else done(fallback());
  }

  /* ====== pengaturan API ====== */
  U.openSettings = function () {
    const root = $('#modalRoot'); root.replaceChildren();
    const s = KO.store.settings;
    const sel = h('select', { id: 'setProv' }, KO.PRESETS.filter((p) => p.id !== 'builtin' || KO.ai.builtinAvailable()).map((p) => h('option', { value: p.id, text: p.label })));
    sel.value = KO.PRESETS.some((p) => p.id === s.provider) ? s.provider : 'simulation';
    const url = h('input', { type: 'url', id: 'setUrl', placeholder: 'https://…/v1/chat/completions', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const model = h('input', { type: 'text', id: 'setModel', placeholder: 'nama model', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const key = h('input', { type: 'password', id: 'setKey', placeholder: 'API key', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const eye = h('button', { class: 'mini', type: 'button', text: '👁', 'aria-label': 'Tampilkan/sembunyikan key', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; } });
    const paid = h('input', { type: 'checkbox', id: 'setPaid' }); paid.checked = !!s.allowPaid;
    const fb = h('input', { type: 'checkbox', id: 'setFb' }); fb.checked = s.simFallback !== false;
    const status = h('div', { class: 'set-status', id: 'setStatus' });
    // --- n8n AI Agent khusus Lennon ---
    const n8nOn = h('input', { type: 'checkbox', id: 'setN8nOn' }); n8nOn.checked = s.n8nLennon !== false;
    const n8nUrl = h('input', { type: 'url', id: 'setN8nUrl', placeholder: 'https://…n8n.cloud/agent-webhook/…/responses', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); n8nUrl.value = s.n8nUrl || KO.N8N.url;
    const n8nKey = h('input', { type: 'password', id: 'setN8nKey', placeholder: 'Token Bearer (opsional)', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); n8nKey.value = s.n8nKey || '';
    const n8nStatus = h('div', { class: 'set-status', id: 'setN8nStatus' });
    const bOn = h('input', { type: 'checkbox', id: 'setN8nBholaOn' }); bOn.checked = s.n8nBholaOn !== false;
    const bUrl = h('input', { type: 'url', id: 'setN8nBholaUrl', placeholder: 'https://…n8n.cloud/webhook/…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); bUrl.value = s.n8nBholaUrl || '';
    const bKey = h('input', { type: 'password', id: 'setN8nBholaKey', placeholder: 'Token Bearer (opsional)', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); bKey.value = s.n8nBholaKey || '';
    const bStatus = h('div', { class: 'set-status', id: 'setN8nBholaStatus' });
    const pxUrl = h('input', { type: 'url', id: 'setPxUrl', placeholder: 'https://kooala-office.NAMA.workers.dev', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); pxUrl.value = s.proxyUrl || KO.PROXY_URL || '';
    const taskModel = h('input', { type: 'text', id: 'setTaskModel', placeholder: 'gemini-2.5-flash', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); taskModel.value = s.taskModel || '';
    const searchModel = h('input', { type: 'text', id: 'setSearchModel', placeholder: 'gemini-2.5-flash', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }); searchModel.value = s.searchModel || '';
    const dgOut = h('div', { class: 'dg-out' }), dgBtn = h('button', { class: 'primary ghost', type: 'button', text: '🩺 Diagnosa Gemini' });
    dgBtn.addEventListener('click', async () => {
      dgBtn.disabled = true; dgBtn.textContent = '🩺 Menguji… (±10 dtk)'; dgOut.replaceChildren(h('p', { class: 'hint', text: 'Memakai ±3 permintaan kecil (maks 8 token) ke Google lewat Worker.' }));
      const r = await KO.ai.diagnose(); dgBtn.disabled = false; dgBtn.textContent = '🩺 Diagnosa Gemini';
      if (!r.ok) { dgOut.replaceChildren(h('p', { class: 'dg-bad', text: '✖ ' + r.message })); return; }
      const L = KO.ai.diagLabel, rows = [];
      if (r.listing && r.listing.ok) {
        r.listing.present.forEach((m) => rows.push(h('div', { class: 'dg-row ' + (m.available ? 'ok' : 'bad') }, h('b', { text: (m.available ? '✔ ' : '✖ ') + m.model }), h('small', { text: m.available ? 'Ada di daftar model key ini' : 'TIDAK ada di daftar model key ini — ganti nama model' }))));
        if (r.listing.similar && r.listing.similar.length) rows.push(h('p', { class: 'hint', text: 'Model Flash yang tersedia untuk key ini: ' + r.listing.similar.join(', ') }));
      } else if (r.listing) rows.push(h('p', { class: 'dg-bad', text: 'Daftar model gagal' + (r.listing.diag ? ': ' + (L[r.listing.diag.kind] || ['', r.listing.diag.kind])[1] : '') }));
      r.tests.forEach((t) => {
        const d = t.diag, lab = d ? (L[d.kind] || ['⚠️', d.kind]) : null;
        rows.push(h('div', { class: 'dg-row ' + (t.ok ? 'ok' : 'bad') }, h('b', { text: (t.ok ? '✔ ' : '✖ ') + t.model + (t.googleSearch ? ' + Google Search' : '') }),
          h('small', { text: t.ok ? 'Berhasil (HTTP 200)' : lab[0] + ' ' + lab[1] + ' — ' + (d.advice || '') + (d.quotaId ? ' [' + d.quotaId + ']' : '') })));
      });
      rows.push(h('p', { class: 'hint', text: 'Dipakai sekarang → Chat: ' + r.cfg.chat + ' · Task: ' + r.cfg.task + ' · Pencarian web: ' + r.cfg.search + '. Kuota dihitung per PROJECT Google (bukan per key); kuota harian reset tengah malam waktu Pasifik (±14:00 WIB).' }));
      dgOut.replaceChildren(...rows);
    });
    const pxBox = h('div', { class: 'n8n-box' }, h('b', { text: '☁ Cloudflare Worker (Gemini aman)' }),
      h('label', { class: 'f' }, h('span', { text: 'URL Worker' }), pxUrl),
      h('label', { class: 'f' }, h('span', { text: 'Model Task / konten panjang (opsional; kosong = bawaan gemini-2.5-flash)' }), taskModel),
      h('label', { class: 'f' }, h('span', { text: 'Model Pencarian Web / Google Search (kosong = gemini-2.5-flash; Gemini 3.x butuh billing untuk grounding)' }), searchModel),
      h('div', { class: 'row wrap' }, h('button', { class: 'primary ghost', type: 'button', text: '🔑 Atur PIN', onclick: () => U.openPin() }), dgBtn), dgOut,
      h('p', { class: 'hint', text: 'API key Gemini tersimpan sebagai secret di Worker — tidak ada di browser. Chat memakai model hemat (flash-lite), Task memakai model Task.' }));
    const fillFromPreset = (keep) => {
      const p = KO.PRESETS.find((x) => x.id === sel.value);
      const api = p.type === 'anthropic' || p.type === 'openai' || p.type === 'gemini';
      if (!keep) { url.value = p.url || ''; model.value = p.model || ''; }
      pxBox.style.display = p.proxy ? '' : 'none';
      url.disabled = key.disabled = !api || !!p.proxy; model.disabled = !api;
      url.closest('label').style.display = key.closest('label').style.display = p.proxy ? 'none' : '';
      paidRow.style.display = api ? '' : 'none';
      refBox.style.display = p.type === 'gemini' ? '' : 'none';
    };
    // --- foto referensi karakter Mili (dikompres max 512px, JPEG) ---
    let refData = s.miliRefImg || null;
    const refPrev = h('img', { class: 'ref-prev', alt: 'Referensi Mili', style: 'display:' + (refData ? 'block' : 'none') }); if (refData) refPrev.src = refData;
    const refFile = h('input', { type: 'file', accept: 'image/*' });
    const refClear = h('button', { class: 'mini', type: 'button', text: 'Hapus foto', onclick: () => { refData = null; refPrev.style.display = 'none'; refFile.value = ''; } });
    refFile.addEventListener('change', () => {
      const f = refFile.files && refFile.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onerror = () => { status.className = 'set-status bad'; status.textContent = '⚠ Gagal membaca file gambar.'; };
      rd.onload = () => {
        const im = new Image();
        im.onerror = () => { status.className = 'set-status bad'; status.textContent = '⚠ File bukan gambar yang valid.'; };
        im.onload = () => {
          const sc = Math.min(1, 512 / im.width), cv = document.createElement('canvas');
          cv.width = Math.round(im.width * sc); cv.height = Math.round(im.height * sc);
          const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
          refData = cv.toDataURL('image/jpeg', 0.85); refPrev.src = refData; refPrev.style.display = 'block';
          status.className = 'set-status ok'; status.textContent = 'Foto referensi siap (' + cv.width + '×' + cv.height + '). Tekan Simpan.';
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
    const refBox = h('div', { class: 'ref-box' }, h('b', { text: '🖼 Foto Referensi Karakter Mili' }), refFile, refPrev, refClear,
      h('p', { class: 'hint', text: 'Dikirim ke Gemini saat Paul membuat gambar panel komik agar wajah, kacamata cat-eye, dan rambut Mili konsisten. Dikompres otomatis ke lebar maks 512px dan disimpan lokal.' }));
    const paidRow = h('label', { class: 'check warn' }, paid, h('span', { text: 'Saya mengizinkan panggilan API berbayar. Aturan CLAUDE.md: jangan pakai kredit berbayar tanpa izin — tanpa centang ini panggilan API tidak akan dijalankan.' }));
    url.value = s.url || (KO.PRESETS.find((x) => x.id === sel.value) || {}).url || ''; model.value = s.model || (KO.PRESETS.find((x) => x.id === sel.value) || {}).model || ''; key.value = s.key || '';
    sel.addEventListener('change', () => fillFromPreset(false));
    const collect = () => ({ provider: sel.value, url: url.value.trim(), model: model.value.trim(), key: key.value.trim(), allowPaid: paid.checked, simFallback: fb.checked, proxyUrl: pxUrl.value.trim().replace(/\/+$/, ''), taskModel: taskModel.value.trim(), searchModel: searchModel.value.trim(), n8nLennon: n8nOn.checked, n8nUrl: n8nUrl.value.trim(), n8nKey: n8nKey.value.trim(), n8nBholaOn: bOn.checked, n8nBholaUrl: bUrl.value.trim(), n8nBholaKey: bKey.value.trim(), miliRefImg: refData });
    const apply = (v) => { Object.assign(KO.store.settings, v); KO.store.saveSettings(); };
    const test = h('button', { class: 'primary ghost', type: 'button', text: 'Test Connection', onclick: async () => {
      const prev = Object.assign({}, KO.store.settings); apply(collect()); status.className = 'set-status'; status.textContent = 'Menguji koneksi…';
      const r = await KO.ai.test(); status.className = 'set-status ' + (r.ok ? 'ok' : 'bad'); status.textContent = (r.ok ? '' : '⚠ ') + r.message;
      if (!r.ok) apply(prev);
    } });
    const testN8n = h('button', { class: 'primary ghost', type: 'button', text: 'Test n8n', onclick: async () => {
      const prev = Object.assign({}, KO.store.settings); apply(collect()); n8nStatus.className = 'set-status'; n8nStatus.textContent = 'Menguji n8n (bisa sampai 2 menit)…';
      const r = await KO.ai.testN8n('lennon'); n8nStatus.className = 'set-status ' + (r.ok ? 'ok' : 'bad'); n8nStatus.textContent = (r.ok ? '' : '⚠ ') + r.message;
      if (!r.ok) apply(prev);
    } });
    const testBhola = h('button', { class: 'primary ghost', type: 'button', text: 'Test n8n Bhola', onclick: async () => {
      const prev = Object.assign({}, KO.store.settings); apply(collect()); bStatus.className = 'set-status'; bStatus.textContent = 'Menguji n8n Bhola (bisa sampai 2 menit)…';
      const r = await KO.ai.testN8n('bhola'); bStatus.className = 'set-status ' + (r.ok ? 'ok' : 'bad'); bStatus.textContent = (r.ok ? '' : '⚠ ') + r.message;
      if (!r.ok) apply(prev);
    } });
    const save = h('button', { class: 'primary', type: 'button', text: 'Simpan', onclick: () => {
      const v = collect(); const p = KO.PRESETS.find((x) => x.id === v.provider);
      if (v.n8nLennon && !/^https:\/\//i.test(v.n8nUrl)) { status.className = 'set-status bad'; status.textContent = '⚠ URL n8n harus diawali https:// (atau matikan integrasi n8n).'; return; }
      if (v.n8nBholaOn && v.n8nBholaUrl && !/^https:\/\//i.test(v.n8nBholaUrl)) { status.className = 'set-status bad'; status.textContent = '⚠ URL n8n Bhola harus diawali https:// (atau kosongkan).'; return; }
      if ((p.type === 'anthropic' || p.type === 'openai' || p.type === 'gemini') && !v.allowPaid) { status.className = 'set-status bad'; status.textContent = '⚠ Centang izin API berbayar dulu, atau pilih Mode Simulasi.'; return; }
      apply(v); U.toast('Pengaturan API disimpan di perangkat ini.'); root.replaceChildren();
    } });
    const close = h('button', { class: 'primary ghost', type: 'button', text: 'Tutup', onclick: () => root.replaceChildren() });
    const note = KO.ai.builtinAvailable()
      ? h('p', { class: 'hint', text: 'Kamu membuka lewat claude.ai: panggilan langsung ke API lain biasanya diblokir di sini. Pakai "Claude bawaan", atau host paket file di HTTPS sendiri untuk memakai API key.' })
      : h('p', { class: 'hint', text: 'Panggilan langsung dari browser bergantung pada izin CORS penyedia. Bila gagal, aplikasi menampilkan alasannya dan (jika diaktifkan) balasan simulasi yang diberi label.' });
    const dlg = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'API Settings' },
      h('div', { class: 'modal-card' },
        h('div', { class: 'modal-head' }, h('b', { text: '⚙ API Settings' }), h('button', { class: 'x', onclick: () => root.replaceChildren(), text: '✕', 'aria-label': 'Tutup' })),
        h('div', { class: 'n8n-box' },
          h('b', { text: '🤖 Lennon (Ideator) → n8n AI Agent' }),
          h('label', { class: 'check' }, n8nOn, h('span', { text: 'Kirim chat & task Lennon ke n8n (webhook Lennon).' })),
          h('label', { class: 'f' }, h('span', { text: 'Webhook URL' }), n8nUrl),
          h('label', { class: 'f' }, h('span', { text: 'Token (opsional)' }), n8nKey),
          h('div', { class: 'row' }, testN8n), n8nStatus,
          h('p', { class: 'hint', text: 'Bila n8n gagal (CORS, timeout, workflow belum aktif), Lennon menjawab SIMULASI berlabel beserta alasannya. Agar browser boleh memanggil n8n, isi Allowed Origins di node Webhook.' })),
        h('div', { class: 'n8n-box' },
          h('b', { text: '📚 Bhola (Librarian) → n8n AI Agent (Google Drive)' }),
          h('label', { class: 'check' }, bOn, h('span', { text: 'Kirim chat & task Bhola ke n8n miliknya sendiri (terpisah dari Lennon). Kosongkan URL = Bhola pakai provider biasa.' })),
          h('label', { class: 'f' }, h('span', { text: 'Webhook URL Bhola' }), bUrl),
          h('label', { class: 'f' }, h('span', { text: 'Token Bhola (opsional)' }), bKey),
          h('div', { class: 'row' }, testBhola), bStatus,
          h('p', { class: 'hint', text: 'Webhook & token terpisah dari Lennon, jadi kuota/model keduanya tidak saling mengganggu. Bila n8n gagal, balasan SIMULASI berlabel muncul (tanpa memanggil Gemini).' })),
        h('label', { class: 'f' }, h('span', { text: 'Provider / preset (semua agen)' }), sel),
        pxBox,
        h('label', { class: 'f' }, h('span', { text: 'Endpoint URL' }), url),
        h('label', { class: 'f' }, h('span', { text: 'Model' }), model),
        h('label', { class: 'f' }, h('span', { text: 'API key' }), h('div', { class: 'keyrow' }, key, eye)),
        refBox,
        paidRow,
        h('label', { class: 'check' }, fb, h('span', { text: 'Mode Simulasi (Fallback): bila API belum siap atau gagal, tampilkan balasan simulasi yang diberi label jelas.' })),
        h('p', { class: 'hint', text: '🔒 API key disimpan lokal di perangkat ini (localStorage), bukan dikirim ke server mana pun selain penyedia yang kamu pilih. Jangan isi di perangkat bersama.' }),
        note, status,
        h('div', { class: 'row' }, test, save, close)));
    root.append(dlg); fillFromPreset(true);
  };

  /* ====== menu simulasi jam ====== */
  U.toggleSimMenu = function () {
    const m = $('#simMenu');
    if (!m.hidden) { m.hidden = true; return; }
    m.replaceChildren(
      h('div', { class: 'sim-title', text: 'Simulasi jam kantor' }),
      ...[['auto', '🕒 Otomatis (jam perangkat)'], ['work', '🟢 Simulasi Jam Kerja'], ['break', '☕ Simulasi Istirahat'], ['closed', '🌙 Simulasi Kantor Tutup']].map(([k, label]) =>
        h('button', { class: 'sim-opt' + (KO.clock.sim === k ? ' on' : ''), onclick: () => { KO.clock.setSim(k); KO.store.settings.clockSim = k; m.hidden = true; KO.bus.emit('clockmode'); }, text: label })),
      h('small', { text: 'Jam kerja 05:00–00:00 · istirahat 12:30 & 18:00 (30 menit)' }));
    m.hidden = false;
  };

  /* ====== banner install ====== */
  U.initBanner = function () {
    const b = $('#banner'); if (KO.store.state.ui.bannerDismissed) return;
    const standalone = window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (standalone) return;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let text;
    if (KO.ai.builtinAvailable()) text = 'Pratinjau di claude.ai. Untuk dipasang seperti aplikasi: host paket file di HTTPS lalu di Safari pilih Share → Add to Home Screen (lihat README).';
    else if (ios) text = 'Pasang sebagai aplikasi: di Safari ketuk Share ⎋ lalu pilih "Add to Home Screen".';
    else return;
    b.replaceChildren(h('span', { text }), h('button', { class: 'mini', text: 'Mengerti', onclick: () => { b.hidden = true; KO.store.state.ui.bannerDismissed = true; KO.store.save(); } }));
    b.hidden = false;
  };

  /* ====== sinkron dengan event ====== */
  KO.bus.on('chat', ({ ch, msg }) => {
    if (msg && msg.from !== 'boss' && msg.from !== 'sys') {
      const viewing = ui.type && ((ch === 'group' && ui.type === 'group') || (ch !== 'group' && ui.type === 'emp' && ui.id === ch && ui.tab === 'chat'));
      if (!viewing) {
        unread[ch] = (unread[ch] || 0) + 1; U.renderRoster();
        const who = KO.byId(msg.from); if (who) U.toast(who.name + (ch === 'group' ? ' (grup)' : '') + ': ' + String(msg.text).slice(0, 60));
      }
    }
    if (ui.type && (ch === 'group' ? ui.type === 'group' : ui.id === ch && ui.tab === 'chat')) renderBody(msg && msg.from === 'boss');
  });
  KO.bus.on('tasks', () => { if (ui.type === 'emp' && (ui.tab === 'task')) renderBody(); else if (ui.type === 'emp') renderBody(); });
  KO.bus.on('works', () => { if (ui.type === 'emp') renderBody(); });
  KO.bus.on('status', () => {
    U.renderRoster(); updatePanelStatus();
    if (ui.type && (refs.group || ui.tab === 'chat')) renderBody();
  });
  KO.bus.on('taskdone', ({ task, work, error }) => {
    const e = KO.byId(task.emp);
    U.toast(e.name + ' selesai: ' + work.title.slice(0, 50) + (work.simulated ? ' (simulasi)' : ''));
    if (error) KO.store.addMsg(task.emp, 'sys', '⚠ Task "' + task.text.slice(0, 40) + '…": API gagal — ' + error + ' Menampilkan hasil SIMULASI.');

  });
  KO.bus.on('taskfail', ({ task, error }) => U.toast(KO.byId(task.emp).name + ' gagal mengerjakan task: ' + error));
  KO.bus.on('camfree', () => { /* kamera dilepas oleh pengguna: tutup sorotan karyawan */ U.renderRoster(); });

  U.bindHud = function () {
    $('#btnApi').addEventListener('click', U.openSettings);
    $('#btnPin').addEventListener('click', U.openPin);
    $('#btnData').addEventListener('click', () => U.openData());
    KO.bus.on('reminders', (items) => { const b = $('#btnData'); if (b) b.classList.toggle('alert', !!(items && items.length)); });
    $('#btnGroup').addEventListener('click', () => (ui.type === 'group' ? U.closePanel() : U.openGroup()));
    $('#clockChip').addEventListener('click', U.toggleSimMenu);
    window.addEventListener('resize', () => { if (ui.type) shiftScene(true); });
  };
  /* ====== 🔑 PIN Kantor ====== */
  U.openPin = function () {
    const root = $('#modalRoot'); root.replaceChildren();
    const inp = h('input', { type: 'password', id: 'pinInput', placeholder: 'PIN Kantor', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'text' }); inp.value = KO.proxy.pin();
    const eye = h('button', { class: 'mini', type: 'button', text: '👁', 'aria-label': 'Tampilkan/sembunyikan PIN', onclick: () => { inp.type = inp.type === 'password' ? 'text' : 'password'; } });
    const status = h('div', { class: 'set-status' });
    const say = (ok, t) => { status.className = 'set-status ' + (ok ? 'ok' : 'bad'); status.textContent = (ok ? '' : '⚠ ') + t; };
    const test = h('button', { class: 'primary ghost', type: 'button', text: 'Tes PIN', onclick: async () => {
      KO.proxy.setPin(inp.value); status.className = 'set-status'; status.textContent = 'Menguji…';
      try { const r = await KO.proxy.ping(); say(true, 'PIN benar ✔  D1: ' + (r.d1 ? 'siap' : 'belum') + ' · Push: ' + (r.push ? 'siap' : 'belum') + ' · Sheets: ' + (r.sheets ? 'siap' : 'belum') + ' · Tanggal server (WIB): ' + r.today); }
      catch (e) { say(false, e.message); }
    } });
    const save = h('button', { class: 'primary', type: 'button', text: 'Simpan', onclick: () => { KO.proxy.setPin(inp.value); U.toast(KO.proxy.pin() ? 'PIN Kantor disimpan di perangkat ini.' : 'PIN dihapus.'); root.replaceChildren(); } });
    const clear = h('button', { class: 'primary ghost', type: 'button', text: 'Hapus PIN', onclick: () => { KO.proxy.setPin(''); inp.value = ''; say(true, 'PIN dihapus dari perangkat ini.'); } });
    root.append(h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'PIN Kantor' },
      h('div', { class: 'modal-card' },
        h('div', { class: 'modal-head' }, h('b', { text: '🔑 PIN Kantor' }), h('button', { class: 'x', onclick: () => root.replaceChildren(), text: '✕', 'aria-label': 'Tutup' })),
        h('p', { class: 'hint', text: 'PIN dikirim ke Cloudflare Worker lewat header X-Office-Pin pada setiap permintaan AI. Tanpa PIN yang benar, API Gemini tidak bisa dipakai siapa pun yang membuka situs GitHub Pages ini.' }),
        h('label', { class: 'f' }, h('span', { text: 'PIN Kantor' }), h('div', { class: 'keyrow' }, inp, eye)),
        h('p', { class: 'hint', text: '🔒 Disimpan lokal di perangkat ini (localStorage), tidak ada di kode. Jangan isi di perangkat bersama.' }),
        status, h('div', { class: 'row' }, test, save, clear))));
    setTimeout(() => inp.focus(), 50);
  };

  /* ====== 📂 Data Tim ====== */
  U.openData = function (tab) {
    const root = $('#modalRoot'); root.replaceChildren();
    const D = KO.data, R = KO.reminders;
    let cur = tab || 'bhola', draft = D.clientsRaw(), filter = 'all';
    const body = h('div', { class: 'dt-body' });
    const tabs = h('div', { class: 'tabs' });
    const TABS = [['bhola', '📚 Bhola'], ['adit', '👤 Adit'], ['rem', '🔔 Reminder']];
    const statusEl = (txt) => h('div', { class: 'set-status', text: txt || '' });
    const say = (el, ok, t) => { el.className = 'set-status ' + (ok ? 'ok' : 'bad'); el.textContent = (ok ? '' : '⚠ ') + t; };
    const fileInput = (accept, onFile) => {
      const i = h('input', { type: 'file', accept }); i.addEventListener('change', async () => { const f = i.files && i.files[0]; i.value = ''; if (f) await onFile(f); }); return i;
    };

    /* --- Bhola --- */
    function paneBhola() {
      const st = statusEl(), listEl = h('div', { class: 'lib-list' }), cnt = h('small', { class: 'hint' }), sel = new Set(), open = new Set();
      let files = D.libFiles();
      const kb = (n) => n >= 1000 ? Math.round(n / 1000).toLocaleString('id-ID') + ' rb' : n + '';
      const total = () => files.reduce((n, f) => n + f.text.length, 0);
      const key = (f) => f.name;
      const persist = () => { const ok = D.setLibFiles(files); if (!ok) say(st, false, 'Gagal menyimpan (penyimpanan perangkat penuh?).'); return ok; };
      const draw = () => {
        const folders = {}; files.forEach((f) => { (folders[f.folder] = folders[f.folder] || []).push(f); });
        cnt.textContent = files.length + ' file · ' + total().toLocaleString('id-ID') + ' / ' + D.LIM.bholaStore.toLocaleString('id-ID') + ' karakter';
        if (armed) { clearTimeout(armed); armed = 0; }
        delBtn.textContent = '🗑 Hapus terpilih' + (sel.size ? ' (' + sel.size + ')' : ''); delBtn.disabled = !sel.size;
        allBtn.textContent = sel.size && sel.size === files.length ? 'Batal pilih' : 'Pilih semua';
        if (!files.length) { listEl.replaceChildren(h('p', { class: 'hint', text: 'Belum ada file. Unggah file atau folder di bawah.' })); return; }
        const fileRow = (f, nested) => {
          const cb = h('input', { type: 'checkbox', 'aria-label': 'Pilih ' + f.base }); cb.checked = sel.has(key(f));
          cb.addEventListener('change', () => { cb.checked ? sel.add(key(f)) : sel.delete(key(f)); draw(); });
          const isOpen = open.has(key(f));
          const row = h('div', { class: 'lib-row' + (nested ? ' nested' : '') },
            h('label', { class: 'lib-chk' }, cb),
            h('div', { class: 'lib-name', onclick: () => { isOpen ? open.delete(key(f)) : open.add(key(f)); draw(); } }, h('b', { text: (f.manual ? '✎ ' : '📄 ') + f.base }), h('small', { text: kb(f.text.length) + ' karakter' + (isOpen ? ' · tap untuk tutup' : ' · tap untuk lihat isi') })));
          return isOpen ? h('div', null, row, h('pre', { class: 'lib-pre', text: f.text.slice(0, 1500) + (f.text.length > 1500 ? '\n… (' + (f.text.length - 1500).toLocaleString('id-ID') + ' karakter lagi)' : '') })) : row;
        };
        const nodes = [];
        Object.keys(folders).sort((x, y) => (x === '') - (y === '') || x.localeCompare(y)).forEach((fo) => {
          if (fo === '') { folders[fo].forEach((f) => nodes.push(fileRow(f, false))); return; }
          const kids = folders[fo], all = kids.every((f) => sel.has(key(f)));
          const cb = h('input', { type: 'checkbox', 'aria-label': 'Pilih folder ' + fo }); cb.checked = all;
          cb.addEventListener('change', () => { kids.forEach((f) => cb.checked ? sel.add(key(f)) : sel.delete(key(f))); draw(); });
          nodes.push(h('div', { class: 'lib-row folder' }, h('label', { class: 'lib-chk' }, cb), h('div', { class: 'lib-name' }, h('b', { text: '📁 ' + fo }), h('small', { text: kids.length + ' file · ' + kb(kids.reduce((n, f) => n + f.text.length, 0)) + ' karakter' }))));
          kids.forEach((f) => nodes.push(fileRow(f, true)));
        });
        listEl.replaceChildren(...nodes);
      };
      let armed = 0;
      const delBtn = h('button', { class: 'primary ghost danger', type: 'button', onclick: () => {
        if (!sel.size) return;
        const n = sel.size;
        if (!armed) { armed = setTimeout(() => { armed = 0; draw(); }, 6000); delBtn.textContent = '⚠ Yakin hapus ' + n + ' file? Tap lagi'; say(st, false, 'Tap "Hapus" sekali lagi dalam 6 detik untuk menghapus ' + n + ' file. Tidak bisa dibatalkan.'); return; }
        clearTimeout(armed); armed = 0;
        files = files.filter((f) => !sel.has(key(f))); sel.clear(); open.clear();
        if (persist()) say(st, true, n + ' file dihapus.'); draw();
      } });
      const allBtn = h('button', { class: 'primary ghost', type: 'button', onclick: () => { if (sel.size && sel.size === files.length) sel.clear(); else files.forEach((f) => sel.add(key(f))); draw(); } });
      const addFiles = async (list) => {
        const arr = Array.from(list || []); if (!arr.length) return;
        let ok = 0, skip = [];
        for (const f of arr) {
          const nm = (f.webkitRelativePath || f.name);
          if (!/\.(txt|md|csv|tsv|xlsx|xls|pdf)$/i.test(nm)) { skip.push(nm); continue; }
          say(st, true, 'Membaca ' + nm + '… (' + (ok + skip.length + 1) + '/' + arr.length + ')');
          try {
            const t = (await D.importLibraryFile(f)).trim();
            if (total() + t.length > D.LIM.bholaStore) { skip.push(nm + ' (melebihi batas ' + D.LIM.bholaStore.toLocaleString('id-ID') + ' karakter)'); continue; }
            files = files.filter((x) => x.name !== nm); files.push({ name: nm, folder: nm.lastIndexOf('/') > 0 ? nm.slice(0, nm.lastIndexOf('/')) : '', base: nm.slice(nm.lastIndexOf('/') + 1), text: t }); ok++;
          } catch (e) { skip.push(nm + ' (' + e.message + ')'); }
        }
        if (ok) persist(); draw();
        say(st, !skip.length, ok + ' file ditambahkan dan tersimpan.' + (skip.length ? ' Dilewati: ' + skip.join('; ') : ''));
      };
      const mk = (folder) => { const i = h('input', { type: 'file', multiple: true, accept: folder ? '' : '.txt,.md,.csv,.tsv,.xlsx,.xls,.pdf' }); if (folder) { i.setAttribute('webkitdirectory', ''); i.setAttribute('directory', ''); } i.style.display = 'none'; i.addEventListener('change', async () => { const l = Array.from(i.files || []); i.value = ''; await addFiles(l); }); return i; };
      const fIn = mk(false), dIn = mk(true);
      const ta = h('textarea', { rows: 4, placeholder: 'Tempel teks (ringkasan brosur, syarat & ketentuan, …) lalu tap "Tambah teks".' });
      const pane = h('div', { class: 'dt-pane' },
        h('p', { class: 'hint', text: 'Pustaka produk Prudential Syariah — rujukan Bhola bersama pencarian web resmi prudentialsyariah.co.id. File dibaca di browser; teksnya disimpan di perangkat ini. PDF hasil scan (gambar) tidak terbaca.' }),
        h('div', { class: 'row wrap' }, h('button', { class: 'primary', type: 'button', text: '📄 Unggah file', onclick: () => fIn.click() }), h('button', { class: 'primary ghost', type: 'button', text: '📁 Unggah folder', onclick: () => dIn.click() }), fIn, dIn),
        h('div', { class: 'row wrap' }, allBtn, delBtn), listEl, cnt,
        h('details', { class: 'lib-manual' }, h('summary', { text: '✎ Tambah teks manual' }), ta,
          h('div', { class: 'row' }, h('button', { class: 'primary ghost', type: 'button', text: 'Tambah teks', onclick: () => {
            const t = ta.value.trim(); if (!t) return;
            if (total() + t.length > D.LIM.bholaStore) { say(st, false, 'Melebihi batas penyimpanan.'); return; }
            const m = files.find((x) => x.manual); if (m) m.text += '\n\n' + t; else files.unshift({ name: '(teks manual)', folder: '', base: '(teks manual)', text: t, manual: true });
            ta.value = ''; if (persist()) say(st, true, 'Teks ditambahkan dan tersimpan.'); draw();
          } }))), st);
      draw(); return pane;
    }
    /* --- Adit --- */
    function paneAdit() {
      const st = statusEl(), sum = h('div', { class: 'hint' }), tbody = h('tbody'), csvTa = h('textarea', { rows: 4, placeholder: 'nama,no_polis,jatuh_tempo,produk,premi\nBudi Santoso,PSY-2026-00123,2026-12-15,Proteksi Jiwa Syariah,Rp 450.000 / bulan' });
      const badge = (r) => { const d = D.daysLeft(r); return d == null ? ['⚠ tanggal?', 'bad'] : d < 0 ? ['lewat ' + (-d) + ' hr', 'bad'] : d <= 2 ? [d === 0 ? 'hari ini' : d + ' hr', 'soon'] : d <= 30 ? [d + ' hr', 'ok'] : [d + ' hr', '']; };
      const passes = (r) => { const d = D.daysLeft(r); return filter === 'all' || (filter === 'bad' ? d == null : filter === 'late' ? d != null && d < 0 : d != null && d >= 0 && d <= +filter); };
      const summary = () => { const bad = draft.filter((r) => D.daysLeft(r) == null).length; sum.textContent = draft.length + ' baris · ' + draft.filter((r) => { const d = D.daysLeft(r); return d != null && d >= 0 && d <= 30; }).length + ' jatuh tempo ≤30 hari · ' + bad + ' tanggal bermasalah · hari ini ' + D.longDate(D.todayISO()) + ' (WIB)'; };
      const renderRows = () => {
        tbody.replaceChildren(); let shown = 0;
        draft.forEach((r, i) => {
          if (!passes(r) || shown >= 200) return; shown++;
          const b = h('span', { class: 'bd' }); const setB = () => { const [t, c] = badge(r); b.textContent = t; b.className = 'bd ' + c; }; setB();
          const cell = (f, ph) => { const el = h('input', { type: 'text', value: r[f], placeholder: ph, 'aria-label': f }); el.addEventListener('input', () => { r[f] = el.value; }); el.addEventListener('change', () => { if (f === 'jatuh_tempo') { const p = D.parseDate(el.value); if (p) { r[f] = p; el.value = p; } } else if (f === 'premi') { r[f] = D.cleanPremi(el.value); el.value = r[f]; } setB(); summary(); }); return h('td', null, el); };
          tbody.append(h('tr', null, cell('nama', 'Nama'), cell('no_polis', 'No. polis'), h('td', null, h('div', { class: 'cell2' }, cell('jatuh_tempo', 'YYYY-MM-DD').firstChild, b)), cell('produk', 'Produk'), cell('premi', 'Rp … / bulan'),
            h('td', null, h('button', { class: 'mini', type: 'button', text: '✕', 'aria-label': 'Hapus baris', onclick: () => { draft.splice(i, 1); renderRows(); summary(); } }))));
        });
        if (!shown) tbody.append(h('tr', null, h('td', { colspan: 6, class: 'hint', text: draft.length ? 'Tidak ada baris yang cocok dengan filter.' : 'Belum ada data. Unggah file, impor Google Sheets, atau tempel CSV di bawah.' })));
        summary(); csvTa.value = D.toCsv(draft);
      };
      const take = (res, label, merge) => {
        res.rows.forEach((r) => { r._f = r._f || label; });
        draft = merge ? draft.filter((r) => r._f !== label).concat(res.rows) : res.rows; renderRows(); drawFiles();
        say(st, !res.bad, label + ': ' + res.rows.length + ' baris dibaca' + (res.noHeader ? ' (tanpa header → urutan kolom dianggap nama, no_polis, jatuh_tempo, produk, premi)' : '') + (res.bad ? '; ' + res.bad + ' tanggal tak terbaca — perbaiki di tabel (format YYYY-MM-DD). Perhatian: a/b/c dianggap hari/bulan/tahun.' : '') + ' Tap Simpan untuk memakai.');
      };
      const filt = h('select', null, [['all', 'Semua'], ['late', 'Sudah lewat'], ['2', '≤ 2 hari'], ['7', '≤ 7 hari'], ['30', '≤ 30 hari'], ['bad', 'Tanggal bermasalah']].map(([v, t]) => h('option', { value: v, text: t })));
      filt.addEventListener('change', () => { filter = filt.value; renderRows(); });
      const sid = h('input', { type: 'text', placeholder: 'Link / ID Google Sheets', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), rng = h('input', { type: 'text', placeholder: 'Rentang (mis. Nasabah!A1:E500)', value: 'A1:E2000', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
      const sheetBtn = h('button', { class: 'primary ghost', type: 'button', text: '📥 Impor Sheet', onclick: async () => {
        const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(sid.value) || /^([A-Za-z0-9_-]{20,})$/.exec(sid.value.trim());
        if (!m) { say(st, false, 'Tempel link Google Sheets atau ID-nya.'); return; }
        say(st, true, 'Membaca Google Sheets lewat Worker…');
        try { take(await R.importSheet(m[1], rng.value.trim() || 'A1:E2000'), 'Google Sheets', true); } catch (e) { say(st, false, e.message + ' — pastikan Sheet sudah di-share (Viewer) ke email service account dan Worker punya GOOGLE_SERVICE_ACCOUNT.'); }
      } });
      /* --- daftar file/folder (sama seperti Bhola): tiap file = kumpulan barisnya; centang → hapus terpilih --- */
      const fsel = new Set(), fopen = new Set(), flist = h('div', { class: 'lib-list' }); let farm = 0;
      const groups = () => { const m = new Map(); draft.forEach((r) => { const k = r._f || '(input manual)'; m.set(k, (m.get(k) || 0) + 1); }); return m; };
      const baseOf = (n) => n.slice(n.lastIndexOf('/') + 1), dirOf = (n) => n.lastIndexOf('/') > 0 ? n.slice(0, n.lastIndexOf('/')) : '';
      const fDel = h('button', { class: 'primary ghost danger', type: 'button' }), fAll = h('button', { class: 'primary ghost', type: 'button' }), fCnt = h('small', { class: 'hint' });
      function drawFiles() {
        if (farm) { clearTimeout(farm); farm = 0; }
        const g = groups(); [...fsel].forEach((k) => { if (!g.has(k)) fsel.delete(k); });
        fCnt.textContent = g.size + ' file · ' + draft.length.toLocaleString('id-ID') + ' baris nasabah (maks ' + D.LIM.rows.toLocaleString('id-ID') + ')';
        fDel.textContent = '🗑 Hapus terpilih' + (fsel.size ? ' (' + fsel.size + ')' : ''); fDel.disabled = !fsel.size;
        fAll.textContent = fsel.size && fsel.size === g.size ? 'Batal pilih' : 'Pilih semua';
        if (!g.size) { flist.replaceChildren(h('p', { class: 'hint', text: 'Belum ada file. Unggah file atau folder di atas.' })); return; }
        const row = (k, nested) => {
          const cb = h('input', { type: 'checkbox', 'aria-label': 'Pilih ' + baseOf(k) }); cb.checked = fsel.has(k);
          cb.addEventListener('change', () => { cb.checked ? fsel.add(k) : fsel.delete(k); drawFiles(); });
          const isOpen = fopen.has(k);
          const r = h('div', { class: 'lib-row' + (nested ? ' nested' : '') }, h('label', { class: 'lib-chk' }, cb),
            h('div', { class: 'lib-name', onclick: () => { isOpen ? fopen.delete(k) : fopen.add(k); drawFiles(); } }, h('b', { text: '📄 ' + baseOf(k) }), h('small', { text: g.get(k) + ' baris' + (isOpen ? ' · tap untuk tutup' : ' · tap untuk lihat isi') })));
          if (!isOpen) return r;
          const sample = draft.filter((x) => (x._f || '(input manual)') === k).slice(0, 5);
          return h('div', null, r, h('pre', { class: 'lib-pre', text: sample.map((x) => [x.nama, x.no_polis, x.jatuh_tempo, x.produk, x.premi].join(' | ')).join('\n') + (g.get(k) > 5 ? '\n… (' + (g.get(k) - 5) + ' baris lagi)' : '') }));
        };
        const by = {}; [...g.keys()].forEach((k) => { (by[dirOf(k)] = by[dirOf(k)] || []).push(k); });
        const nodes = [];
        Object.keys(by).sort((x, y) => (x === '') - (y === '') || x.localeCompare(y)).forEach((fo) => {
          if (fo === '') { by[fo].forEach((k) => nodes.push(row(k, false))); return; }
          const kids = by[fo], all = kids.every((k) => fsel.has(k)), cb = h('input', { type: 'checkbox', 'aria-label': 'Pilih folder ' + fo }); cb.checked = all;
          cb.addEventListener('change', () => { kids.forEach((k) => cb.checked ? fsel.add(k) : fsel.delete(k)); drawFiles(); });
          nodes.push(h('div', { class: 'lib-row folder' }, h('label', { class: 'lib-chk' }, cb), h('div', { class: 'lib-name' }, h('b', { text: '📁 ' + fo }), h('small', { text: kids.length + ' file · ' + kids.reduce((n, k) => n + g.get(k), 0) + ' baris' }))));
          kids.forEach((k) => nodes.push(row(k, true)));
        });
        flist.replaceChildren(...nodes);
      }
      const saveNow = () => { const ok = D.setClients(draft, D._name || 'manual'); draft = D.clientsRaw(); renderRows(); drawFiles(); return ok; };
      fDel.addEventListener('click', () => {
        if (!fsel.size) return; const n = fsel.size;
        if (!farm) { farm = setTimeout(() => { farm = 0; drawFiles(); }, 6000); fDel.textContent = '⚠ Yakin hapus ' + n + ' file? Tap lagi'; say(st, false, 'Tap "Hapus" sekali lagi dalam 6 detik untuk menghapus ' + n + ' file beserta barisnya. Tidak bisa dibatalkan.'); return; }
        clearTimeout(farm); farm = 0; draft = draft.filter((r) => !fsel.has(r._f || '(input manual)')); fsel.clear(); fopen.clear();
        say(st, saveNow(), n + ' file dihapus.');
      });
      fAll.addEventListener('click', () => { const g = groups(); if (fsel.size && fsel.size === g.size) fsel.clear(); else g.forEach((v, k) => fsel.add(k)); drawFiles(); });
      const addFiles = async (list) => {
        const arr = Array.from(list || []); if (!arr.length) return; let ok = 0, rowsN = 0, bad = 0; const skip = [];
        for (const f of arr) {
          const nm = f.webkitRelativePath || f.name;
          if (!/\.(csv|txt|tsv|xlsx|xls)$/i.test(nm)) { skip.push(nm); continue; }
          say(st, true, 'Membaca ' + nm + '… (' + (ok + skip.length + 1) + '/' + arr.length + ')');
          try { const res = await D.importClientsFile(f); res.rows.forEach((r) => { r._f = nm; }); draft = draft.filter((r) => r._f !== nm).concat(res.rows); ok++; rowsN += res.rows.length; bad += res.bad || 0; }
          catch (e) { skip.push(nm + ' (' + e.message + ')'); }
        }
        if (draft.length > D.LIM.rows) skip.push('baris melebihi batas ' + D.LIM.rows + ' — kelebihannya dipotong');
        if (ok) saveNow(); else drawFiles();
        say(st, !skip.length && !bad, ok + ' file (' + rowsN + ' baris) ditambahkan dan tersimpan.' + (bad ? ' ' + bad + ' tanggal tak terbaca — perbaiki di tabel (YYYY-MM-DD).' : '') + (skip.length ? ' Dilewati: ' + skip.join('; ') : '') + (KO.store.settings.remindSource === 'server' ? ' Buka tab Reminder → Sinkron ke server.' : ''));
      };
      const mkIn = (folder) => { const i = h('input', { type: 'file', multiple: true, accept: folder ? '' : '.csv,.txt,.tsv,.xlsx,.xls' }); if (folder) { i.setAttribute('webkitdirectory', ''); i.setAttribute('directory', ''); } i.style.display = 'none'; i.addEventListener('change', async () => { const l = Array.from(i.files || []); i.value = ''; await addFiles(l); }); return i; };
      const fIn = mkIn(false), dIn = mkIn(true);
      drawFiles();
      renderRows();
      return h('div', { class: 'dt-pane' },
        h('p', { class: 'hint', text: 'Format 5 kolom: nama, no_polis, jatuh_tempo (YYYY-MM-DD), produk, premi (mis. Rp 450.000 / bulan). File lama berkolom polis/jenis_reminder/catatan tetap terbaca (polis → no_polis; dua kolom lainnya diabaikan). Tanggal diproses dengan zona Asia/Jakarta (disarankan YYYY-MM-DD). Adit memakai tabel ini untuk memfilter jatuh tempo & menulis draf pesan; Mili mengingatkan H-2.' }),
        h('div', { class: 'row wrap' }, h('button', { class: 'primary', type: 'button', text: '📄 Unggah file', onclick: () => fIn.click() }), h('button', { class: 'primary ghost', type: 'button', text: '📁 Unggah folder', onclick: () => dIn.click() }), fIn, dIn),
        h('div', { class: 'row wrap' }, fAll, fDel), flist, fCnt,
        h('details', { class: 'lib-manual' }, h('summary', { text: '✎ Edit tabel · Google Sheets · tempel CSV' }),
        h('div', { class: 'f' }, h('span', { text: 'Google Sheets (aman, tanpa dipublikasikan — Sheet di-share ke service account)' }), sid, rng, h('div', { class: 'row' }, sheetBtn)),
        h('label', { class: 'f' }, h('span', { text: 'Filter pratinjau' }), filt), sum,
        h('div', { class: 'dt-wrap' }, h('table', { class: 'dt' }, h('thead', null, h('tr', null, ['Nama', 'No. Polis', 'Jatuh Tempo', 'Produk', 'Premi', ''].map((t) => h('th', { text: t })))), tbody)),
        h('div', { class: 'row' }, h('button', { class: 'primary ghost', type: 'button', text: '+ Baris', onclick: () => { draft.push({ nama: '', no_polis: '', jatuh_tempo: '', produk: '', premi: '' }); filter = 'all'; filt.value = 'all'; renderRows(); } }),
          h('button', { class: 'primary ghost', type: 'button', text: '📋 Contoh', onclick: () => { take({ rows: D.sample(), bad: 0, noHeader: false }, 'Contoh data dummy', true); filter = 'all'; filt.value = 'all'; renderRows(); } }),
          h('button', { class: 'primary ghost', type: 'button', text: '⬇ CSV', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([D.toCsv(draft)], { type: 'text/csv' })), download: 'data-nasabah.csv' }); document.body.append(a); a.click(); a.remove(); } })),
        h('label', { class: 'f' }, h('span', { text: 'Atau tempel / edit sebagai CSV' }), csvTa, h('div', { class: 'row' }, h('button', { class: 'primary ghost', type: 'button', text: 'Terapkan teks ke tabel', onclick: () => take(D.rowsFromCsv(csvTa.value), 'CSV') })))),
        h('div', { class: 'row' }, h('button', { class: 'primary', type: 'button', text: 'Simpan data nasabah', onclick: () => {
          const ok = D.setClients(draft, D._name || 'manual'); draft = D.clientsRaw(); renderRows(); drawFiles();
          const bad = draft.filter((r) => D.daysLeft(r) == null).length;
          say(st, ok && !bad, ok ? 'Tersimpan: ' + draft.length + ' baris.' + (bad ? ' ' + bad + ' baris bertanggal tidak valid tidak akan masuk reminder.' : '') + (KO.store.settings.remindSource === 'server' ? ' Buka tab Reminder → Sinkron ke server agar Cron memakai data terbaru.' : '') : 'Gagal menyimpan (penyimpanan perangkat penuh?).');
        } }), h('button', { class: 'primary ghost', type: 'button', text: 'Kosongkan', onclick: () => { draft = []; D.setClients([], ''); renderRows(); drawFiles(); say(st, true, 'Data nasabah dikosongkan di perangkat ini.'); } })), st,
        h('p', { class: 'hint', text: '🔒 Data nasabah disimpan di perangkat ini. Saat Adit/Mili dipakai, sebagian baris ikut terkirim ke Gemini lewat Worker. Gemini tier gratis dapat dipakai Google untuk perbaikan produk — untuk data nasabah asli pakai akun berbilling (tier berbayar) atau samarkan nama/no. polis.' }));
    }

    /* --- Reminder --- */
    function paneRem() {
      const st = statusEl(), info = h('div', { class: 'hint' }), list = h('div', { class: 'rem-list' }), pst = h('div', { class: 'hint' });
      const draw = async () => {
        const it = R.items();
        info.textContent = 'Sumber: ' + (R.source() === 'server' ? 'server (D1)' : 'lokal di perangkat ini') + ' · ' + (it.length ? it.length + ' reminder aktif belum dikonfirmasi' : 'tidak ada reminder aktif') + (R.lastError() ? ' · ⚠ ' + R.lastError() : '');
        list.replaceChildren(...it.map((x) => h('div', { class: 'rem-item' }, h('b', { text: x.nama || '(tanpa nama)' }), ' — ' + ((x.no_polis || x.polis) ? 'polis ' + (x.no_polis || x.polis) + ' — ' : '') + (x.produk ? x.produk + ' — ' : '') + (x.premi ? 'premi ' + x.premi + ' — ' : '') + D.longDate(x.jatuh_tempo) + ' (' + (x.days < 0 ? 'lewat ' + (-x.days) + ' hari' : x.days === 0 ? 'hari ini' : x.days + ' hari lagi') + ')')));
        const ps = await R.pushState();
        pst.textContent = 'Notifikasi saat aplikasi tertutup: ' + (ps.on ? 'AKTIF di perangkat ini ✔' : 'belum aktif') + (ps.support && !ps.support.ok ? ' — ' + ps.support.reason : '');
      };
      const run = (label, fn) => async () => { say(st, true, label + '…'); try { const r = await fn(); say(st, true, r); await draw(); } catch (e) { say(st, false, e.message); } };
      draw();
      const btn = (t, fn, ghost) => h('button', { class: 'primary' + (ghost === false ? '' : ' ghost'), type: 'button', text: t, onclick: fn });
      return h('div', { class: 'dt-pane' },
        h('p', { class: 'hint', text: 'Mili mengingatkan Bos 2 hari sebelum jatuh tempo (jatuh tempo 15 Des → pengingat 13 Des). Saat aplikasi TERBUKA: pesan di chat Mili + bubble "⚠️ Ada yg jatuh tempo" sampai Bos membalas "OK" / "Terima kasih info nya". Saat aplikasi TERTUTUP: hanya lewat notifikasi push dari Cron Cloudflare (aktifkan di bawah). Tanpa push, bubble/chat tidak bisa muncul ketika aplikasi ditutup.' }),
        info, list,
        h('b', { text: '☁ Server (agar reminder tetap jalan walau aplikasi ditutup)' }),
        h('div', { class: 'row wrap' },
          btn('☁ Sinkron data ke server', run('Mengunggah ke server', async () => 'Server menyimpan ' + (await R.syncToServer()) + ' nasabah. Cron harian (07:00 WIB) memakai data ini.'), false),
          btn('⬇ Ambil dari server', run('Mengambil dari server', async () => (await R.pullFromServer()) + ' nasabah diambil dari server.')),
          btn('▶ Cek harian sekarang', run('Menjalankan pengecekan', async () => { const r = await KO.proxy.call('/api/cron/run', { method: 'POST', body: {} }); return 'Aktif: ' + r.active + ' reminder · push terkirim ' + ((r.push && r.push.sent) || 0) + (r.push && r.push.skipped ? ' (' + r.push.skipped + ')' : '') + '.'; }))),
        h('b', { text: '🔔 Notifikasi push' }), pst,
        h('div', { class: 'row wrap' },
          btn('Aktifkan notifikasi', run('Mengaktifkan', async () => { await R.enablePush(); return 'Notifikasi aktif di perangkat ini ✔'; }), false),
          btn('Matikan', run('Mematikan', async () => { await R.disablePush(); return 'Notifikasi dimatikan.'; })),
          btn('Kirim tes', run('Mengirim tes', async () => { const r = await KO.proxy.call('/api/push/test', { method: 'POST', body: {} }); return 'Terkirim: ' + r.sent + ', gagal: ' + r.failed + (r.skipped ? ' (' + r.skipped + ')' : '') + '.'; }))),
        st,
        h('p', { class: 'hint', text: 'iPhone/iPad: push hanya bekerja bila aplikasi dipasang lewat Safari → Bagikan → Tambah ke Layar Utama (iOS 16.4+), dibuka dari ikon itu, dan izin notifikasi diberikan. Notifikasi push berisi pengingat umum (tanpa nama nasabah); daftar lengkap muncul di chat Mili saat aplikasi dibuka.' }));
    }

    const render = () => {
      tabs.replaceChildren(...TABS.map(([k, t]) => h('button', { class: 'tab' + (k === cur ? ' on' : ''), type: 'button', text: t, onclick: () => { cur = k; render(); } })));
      body.replaceChildren(cur === 'bhola' ? paneBhola() : cur === 'adit' ? paneAdit() : paneRem());
    };
    render();
    root.append(h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Data Tim' },
      h('div', { class: 'modal-card wide' },
        h('div', { class: 'modal-head' }, h('b', { text: '📂 Data Tim' }), h('button', { class: 'x', onclick: () => root.replaceChildren(), text: '✕', 'aria-label': 'Tutup' })),
        tabs, body)));
  };

  U.ui = ui;
  U.statusOf = statusOf;
})();
