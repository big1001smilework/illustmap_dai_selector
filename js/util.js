/*
 * illustmap_dai_selector（iPad版）共通の部品
 * 画面に出す文字はすべて textContent で入れる（HTMLとして解釈しない）。
 */
'use strict';
window.IM = window.IM || {};
window.IM.VERSION = '1.1.0';

(function (IM) {
  const U = {};
  IM.U = U;

  // ---------- 画面部品 ----------
  U.h = function (tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k === 'disabled') el.disabled = !!v;
        else if (k === 'style' || k === 'html' || k === 'innerHTML') continue; // 使わない（CSPと安全のため）
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const k of kids.flat(3)) {
      if (k == null || k === false) continue;
      el.appendChild(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
    }
    return el;
  };
  const h = U.h;

  U.btn = function (label, onclick, cls) {
    return h('button', { type: 'button', class: 'btn ' + (cls || ''), onclick: onclick }, label);
  };

  let toastTimer = null;
  U.toast = function (msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  };

  // ---------- 重ねて出す画面（確認・入力） ----------
  const layer = () => document.getElementById('layer');

  /** シートを出す。close() で閉じる。戻り値は { el, close } */
  U.sheet = function (title, body, buttons, opts) {
    opts = opts || {};
    const back = h('div', { class: 'sheet-back' });
    const box = h('div', { class: 'sheet' + (opts.wide ? ' wide' : '') + (opts.full ? ' full' : '') });
    if (title) box.appendChild(h('div', { class: 'sheet-title', text: title }));
    if (body) box.appendChild(h('div', { class: 'sheet-body' }, body));
    const row = h('div', { class: 'sheet-buttons' });
    for (const b of buttons || []) row.appendChild(b);
    if (buttons && buttons.length) box.appendChild(row);
    back.appendChild(box);
    const close = () => { back.remove(); };
    if (opts.dismiss) back.addEventListener('click', (e) => { if (e.target === back) { close(); opts.dismiss(); } });
    layer().appendChild(back);
    return { el: box, close };
  };

  /** 選択肢を出して、選んだ番号を返す（やめたら -1） */
  U.choose = function (title, message, options, cancelLabel) {
    return new Promise((resolve) => {
      let s;
            // 「新しい方」と書いた選択肢があれば、それを目立たせる（なければ最初の選択肢）
      const main = options.findIndex((o) => o.includes('新しい方'));
      const btns = options.map((o, i) => U.btn(o, () => { s.close(); resolve(i); }, i === (main >= 0 ? main : 0) ? 'primary' : ''));
      btns.push(U.btn(cancelLabel || 'やめる', () => { s.close(); resolve(-1); }));
      s = U.sheet(title, h('p', { class: 'pre', text: message }), btns.reverse());
    });
  };

  U.confirm = async function (message, okLabel) {
    return (await U.choose('確認', message, [okLabel || 'OK'])) === 0;
  };

  U.alert = function (message) {
    return new Promise((resolve) => {
      let s;
      s = U.sheet('お知らせ', h('p', { class: 'pre', text: message }), [U.btn('OK', () => { s.close(); resolve(); }, 'primary')]);
    });
  };

  /** 文字を入れてもらう（multiline なら改行可） */
  U.prompt = function (title, initial, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const max = opts.max || 200;
      const input = opts.multiline
        ? h('textarea', { class: 'input area', maxlength: max, rows: 4 })
        : h('input', { class: 'input', type: 'text', maxlength: max });
      input.value = initial || '';
      let s;
      const ok = () => { const v = input.value.slice(0, max); s.close(); resolve(v); };
      if (!opts.multiline) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
      s = U.sheet(title, [opts.help ? h('p', { class: 'sub', text: opts.help }) : null, input],
        [U.btn('やめる', () => { s.close(); resolve(null); }), U.btn(opts.okLabel || '決定', ok, 'primary')]);
      setTimeout(() => input.focus(), 50);
    });
  };

  // ---------- 文字・日付 ----------
  const pad = (n, w) => String(n).padStart(w || 2, '0');

  /** PC版（C#）と同じ形の日時の文字（例 2026-11-27T14:32:05.123+09:00） */
  U.isoNow = function (d) {
    d = d || new Date();
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const a = Math.abs(off);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' +
      pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3) + sign + pad(Math.floor(a / 60)) + ':' + pad(a % 60);
  };
  U.ymd = (d) => { d = d || new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); };
  U.ymdDot = (d) => { d = d || new Date(); return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()); };
  U.md = function (iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };

  /** 物件名をフォルダ名・ファイル名に使える形にする（PC版の SafeName と同じ考え方） */
  U.safeName = function (name) {
    let s = String(name || '').trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim().replace(/\.+$/, '');
    if (s.length > 60) s = s.slice(0, 60);
    return s.length ? s : '物件';
  };

  /** ファイル名・フォルダ名として安全か */
  U.safeRemoteName = function (name) {
    if (typeof name !== 'string' || !name.trim() || name.length > 120) return false;
    if (/^[. ]|[. ]$/.test(name)) return false;
    return !/[<>:"/\\|?*\u0000-\u001F]/.test(name);
  };

  U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  U.bytesText = function (n) {
    if (!(n >= 0)) return '不明';
    if (n < 1024 * 1024) return Math.round(n / 1024) + 'KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + 'MB';
    return (n / 1024 / 1024 / 1024).toFixed(2) + 'GB';
  };

  /** 長押し（とタップ）を受け付ける */
  U.pressable = function (el, onTap, onLong) {
    let timer = null, longDone = false, sx = 0, sy = 0;
    el.addEventListener('pointerdown', (e) => {
      longDone = false; sx = e.clientX; sy = e.clientY;
      if (onLong) timer = setTimeout(() => { longDone = true; onLong(e); }, 500);
    });
    const cancel = () => { clearTimeout(timer); timer = null; };
    el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10) cancel(); });
    el.addEventListener('pointerup', () => { cancel(); if (!longDone && onTap) onTap(); });
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
})(window.IM);
