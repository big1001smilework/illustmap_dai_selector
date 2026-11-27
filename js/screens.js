/*
 * 画面（起動・トンマナ選び・1枚拡大・チェック一覧・出力・設定・メモ）
 * 範囲選び・施設選びは area.js
 */
'use strict';
(function (IM) {
  const U = IM.U, h = U.h, btn = U.btn;
  const MAX_PREP = 8;

  // ---------- アプリ全体の状態 ----------
  const App = {
    rec: null,          // 開いている物件
    prep: false,        // 事前準備モード
    present: false,     // プレゼンモード（社内メモを隠す）
    screen: 'start',
    cleanup: null,
    savedAt: null,
    status: '',         // Dropboxとの受け渡しの状態
    t: { count: 4, page: 0, rated: false, tags: [], similar: null, popular: false, sel: 0 }
  };
  IM.App = App;

  let saveTimer = null;
  let dirty = false;
  App.touch = function () {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(App.saveNow, 700);
  };
  App.saveNow = async function () {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!App.rec || !dirty) return; // 変えていなければ保存しない（更新日時を動かさない）
    dirty = false;
    try {
      await IM.P.save(App.rec);
      App.savedAt = new Date();
      const el = document.getElementById('saved');
      if (el) el.textContent = 'iPadに保存済み ' + U.md(App.rec.data.Updated).split(' ')[1];
    } catch (e) { U.alert('保存できませんでした。\n' + e.message); }
  };

  App.go = async function (screen) {
    if (App.cleanup) { try { App.cleanup(); } catch (e) { /* 無視 */ } App.cleanup = null; }
    if (screen === 'start') { await App.saveNow(); App.rec = null; App.prep = false; App.present = false; }
    if (App.rec && ['tonmana', 'area', 'facility', 'output'].includes(screen)) {
      const step = { tonmana: 1, area: 2, facility: 3, output: 4 }[screen];
      if (!App.prep && App.rec.data.Step !== step) { App.rec.data.Step = step; App.touch(); }
    }
    App.screen = screen;
    App.render();
  };

  App.render = function () {
    const root = document.getElementById('app');
    const f = Screens[App.screen] || Screens.start;
    const el = f();
    root.replaceChildren(el instanceof Promise ? h('p', { class: 'boot', text: '読み込み中…' }) : el);
    if (el instanceof Promise) el.then((x) => { if (x) root.replaceChildren(x); }).catch((e) => U.alert(e.message));
  };

  App.open = async function (rec, prep) {
    if (IM.P.busy) { U.alert('Dropboxと物件をそろえています。終わるまで少しお待ちください。'); return; }
    if (!IM.L.visible.length) {
      if (!(await U.confirm('iPadにサンプルが入っていません。設定・同期の画面で「更新」を押して取り込んでください。\n\nこのまま開きますか？', '開く'))) return;
    }
    App.rec = rec;
    App.prep = !!prep;
    App.present = false;
    App.t = { count: 4, page: 0, rated: false, tags: [], similar: null, popular: false, sel: 0 };
    const step = prep ? 1 : rec.data.Step;
    App.go(step === 2 ? 'area' : step === 3 ? 'facility' : step === 4 ? 'output' : 'tonmana');
  };

  App.ask = (msg, options) => U.choose('確認', msg, options, '今回は何もしない');

  /** 物件をそろえる（起動画面から） */
  App.syncProjects = async function (quiet) {
    if (!IM.D.connected() || IM.P.busy) return;
    const set = (t) => { App.status = t; const el = document.getElementById('sync-status'); if (el) el.textContent = t; };
    try {
      const r = await IM.P.syncAll(App.ask, set);
      if (!r) return;
      set('物件をそろえました ' + U.md(U.isoNow()) + '（取り込み ' + r.down + '件・送信 ' + r.up + '件' + (r.skip ? '・見送り ' + r.skip + '件' : '') + '）' +
        (r.errors.length ? '\nうまくいかなかった物件：' + r.errors.slice(0, 3).join(' ／ ') : ''));
    } catch (e) {
      set(e.offline ? '通信できないため、物件はそろえていません（iPadの中のデータで使えます）' : '物件をそろえられませんでした：' + e.message);
      if (!quiet && !e.offline) U.alert(e.message);
    }
    if (App.screen === 'start' && !App.rec) App.render();
  };

  const Screens = {};
  IM.Screens = Screens;

  // ---------- 起動画面 ----------
  Screens.start = async function () {
    const list = await IM.P.list();
    const pending = await IM.P.pendingCount();
    const connected = IM.D.connected();
    const L = IM.L;
    const name = h('input', { class: 'input big', type: 'text', maxlength: 80, placeholder: '物件名を入力', 'aria-label': '物件名' });
    name.value = App.typed || '';
    name.addEventListener('input', () => { App.typed = name.value; });

    const start = async (prep) => {
      const n = name.value.trim();
      if (!n) { U.alert('物件名を入力してください。'); return; }
      const same = list.find((r) => r.data.Name === n);
      if (same) {
        const c = await U.choose('確認', '「' + n + '」はすでにあります。', ['前のデータを開く', '新しく作る']);
        if (c < 0) return;
        if (c === 0) { App.typed = ''; App.open(same, prep); return; }
      }
      const rec = await IM.P.create(n);
      App.typed = '';
      App.open(rec, prep);
    };

    const rows = list.map((r) => {
      const p = r.data;
      const a = Object.values(p.Ratings).filter((v) => v === 'A').length, b = Object.values(p.Ratings).filter((v) => v === 'B').length;
      let st = p.Outputs.length ? '④出力済み（第' + Math.max(...p.Outputs.map((o) => o.Version)) + '版）' :
        p.Step === 2 ? '②範囲選び' : p.Step === 3 ? '③施設選び（' + p.Facilities.length + '件）' : p.Step === 4 ? '④出力' : '①トンマナ選び（◎' + a + '・△' + b + '）';
      if (p.PrepPicks.length) st = '事前準備 ' + p.PrepPicks.length + '枚・' + st;
      const unsent = IM.P.changed(r) || r.areaDirty || (r.pdfs || []).length;
      const sync = !r.syncedRev && !unsent ? '' : unsent ? '未送信（iPadに保存）' : 'Dropboxと同じ';
      return h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'row-title', text: p.Name }),
          h('div', { class: 'sub' }, st, sync ? h('span', { class: unsent ? 'warn' : 'ok', text: '・' + sync }) : null)),
        h('span', { class: 'sub', text: U.md(p.Updated) }),
        btn('打合せで再開', () => App.open(r, false)),
        btn('事前準備で再開', () => App.open(r, true)),
        btn('データ消去', async () => {
          if (!(await U.confirm('「' + p.Name + '」のデータを消去します。\n\n消えるもの：評価・事前準備の選択・範囲図・施設・メモ・出力履歴\nDropboxにある物件データも消します（PDFは残ります）。\n\n元に戻せません。消去しますか？', '消去する'))) return;
          await IM.P.removeData(r);
          App.render();
        }, 'danger'));
    });

    const libInfo = L.visible.length
      ? 'サンプル ' + L.visible.length + '枚 ・ スタンプ ' + L.stamps.length + '個'
      : 'サンプルがまだ入っていません';
    return h('div', { class: 'start' },
      h('div', { class: 'start-col' },
        h('div', { class: 'head-row' },
          h('div', null, h('div', { class: 'sub', text: 'illustmap_dai_selector（iPad）' }), h('h1', { text: 'イラストマップの打合せを始める' })),
          btn('設定・同期', () => App.go('settings'))),
        h('div', { class: 'card sync-card' },
          h('div', { class: 'grow' },
            h('div', { class: 'line' }, h('b', { text: libInfo }), L.visible.length ? h('span', { class: 'chip ok', text: '通信なしで使えます' }) : null),
            h('div', { class: 'sub', text: (L.at ? '最終更新 ' + U.md(L.at) + '（PC版で書き出した内容）' : 'PC版で「iPad用に書き出す」を押したあと、ここで「更新」を押します') + (pending ? ' ・ 送信待ち ' + pending + '件' : '') }),
            h('div', { class: 'sub pre', id: 'sync-status', text: connected ? App.status : 'Dropboxにつながっていません（設定・同期の画面からつなぎます）' })),
          connected ? h('div', { class: 'col-buttons' },
            btn('更新（サンプルを取り込む）', () => Screens.updateLibrary(), 'primary'),
            btn('物件をそろえる', () => App.syncProjects(false))) : btn('Dropboxにつなぐ', () => App.go('settings'), 'primary')),
        h('div', { class: 'card' },
          h('label', { class: 'label', for: 'pname', text: '物件名' }),
          Object.assign(name, { id: 'pname' }),
          h('div', { class: 'mode-grid' },
            h('button', { type: 'button', class: 'mode on', onclick: () => start(false) }, h('b', { text: '【1】クライアント打合せを開始' }), h('span', { text: 'トンマナ選び → 範囲 → 施設 → PDF' })),
            h('button', { type: 'button', class: 'mode', onclick: () => start(true) }, h('b', { text: '【2】事前準備を開始' }), h('span', { text: '見せるサンプルを最大' + MAX_PREP + '枚選ぶ' })))),
        h('div', { class: 'card' },
          h('div', { class: 'label', text: '途中から再開（PCとiPadの物件をまとめて表示）' }),
          rows.length ? rows : h('p', { class: 'sub', text: 'まだ物件はありません。' }))));
  };

  /** 「更新」：サンプル・スタンプ・分類タグを取り込む */
  Screens.updateLibrary = async function () {
    if (!IM.D.connected()) { App.go('settings'); return; }
    const msg = h('p', { class: 'pre', text: '準備しています…' });
    const s = U.sheet('サンプルを取り込んでいます', msg, []);
    try {
      const r = await IM.P.updateLibrary((t) => { msg.textContent = t; });
      s.close();
      U.toast('取り込みました（サンプル ' + r.samples + '枚・スタンプ ' + r.stamps + '個、今回 ' + r.got + 'ファイル）');
    } catch (e) {
      s.close();
      U.alert(e.offline ? '通信できないため、取り込めませんでした。iPadの中のサンプルはそのまま使えます。' : '取り込めませんでした。\n' + e.message);
    }
    if (App.screen === 'start' || App.screen === 'settings') App.render();
  };

  // ---------- 上の帯（物件を開いているとき） ----------
  Screens.topbar = function (title, sub) {
    const p = App.rec.data;
    const steps = [['1', 'トンマナ選び', 'tonmana'], ['2', '範囲選び', 'area'], ['3', '施設選び', 'facility'], ['4', '出力', 'output']];
    const cur = { tonmana: '1', check: '1', area: '2', facility: '3', output: '4' }[App.screen];
    const nav = App.prep
      ? h('div', { class: 'prep-banner' }, h('b', { text: '事前準備モード' }), h('span', { text: '選んだ ' + p.PrepPicks.length + '／' + MAX_PREP + '枚' }),
        btn('打合せモードで開く', () => { App.prep = false; App.t.rated = false; App.go('tonmana'); }, 'primary'))
      : h('nav', { class: 'steps', 'aria-label': 'ステップ' }, steps.map(([n, l, sc]) =>
        h('button', { type: 'button', class: 'step' + (n === cur ? ' on' : ''), onclick: () => App.go(sc) }, h('span', { class: 'num', text: n }), h('span', { text: l }),
          n === '2' && p.SkipArea ? h('small', { text: 'スキップ' }) : null, n === '3' && p.SkipFacility ? h('small', { text: 'スキップ' }) : null)));
    return h('div', { class: 'top' },
      h('div', { class: 'top-bar' },
        h('div', { class: 'top-left' },
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': '起動画面へ', onclick: () => App.go('start') }, '‹'),
          h('div', null, h('div', { class: 'top-name', text: p.Name }), h('div', { class: 'sub', id: 'saved', text: 'iPadに自動保存' }))),
        nav,
        h('div', { class: 'top-right' },
          btn('打合せメモ', () => Screens.memo()),
          h('button', { type: 'button', class: 'btn' + (App.present ? ' amber' : ''), onclick: () => { App.present = !App.present; App.render(); } }, App.present ? 'プレゼン中' : 'プレゼン'))),
      h('div', { class: 'top-title' }, h('div', { class: 'title', text: title }), sub ? h('div', { class: 'sub', text: sub }) : null));
  };

  /** 打合せメモ（①〜④共通）と社内メモ（ステップごと。プレゼン中は隠す） */
  Screens.memo = function () {
    const p = App.rec.data;
    const step = { tonmana: 1, check: 1, area: 2, facility: 3, output: 3 }[App.screen] || 1;
    const memo = h('textarea', { class: 'input area', rows: 7, maxlength: 20000, 'aria-label': '打合せメモ' });
    memo.value = p.Memo1;
    memo.addEventListener('input', () => { p.Memo1 = memo.value; App.touch(); });
    const key = 'Internal' + step;
    const internal = h('textarea', { class: 'input area', rows: 4, maxlength: 20000, 'aria-label': '社内メモ' });
    internal.value = p[key] || '';
    internal.addEventListener('input', () => { p[key] = internal.value; App.touch(); });
    let s;
    s = U.sheet('打合せメモ', [
      h('p', { class: 'sub', text: '①〜④で共通のメモです。PDFの1枚目に載ります。' }), memo,
      App.present ? null : h('div', { class: 'label gap', text: '社内メモ（このステップだけ・プレゼン中は隠れる・PDFに載らない）' }),
      App.present ? null : internal
    ], [btn('閉じる', () => { s.close(); App.saveNow(); if (App.screen === 'output') App.render(); }, 'primary')], { wide: true });
  };

  // ---------- ① トンマナ選び ----------
  function pool() {
    const vis = IM.L.visible;
    const p = App.rec.data;
    if (App.prep || !p.PrepPicks.length) return vis;
    const set = new Set(p.PrepPicks);
    const l = vis.filter((s) => set.has(s.Id));
    return l.length ? l : vis;
  }
  function similar(base, n, list) {
    const dist = (a, b) => Math.hypot(a.R - b.R, a.G - b.G, a.B - b.B);
    return list.filter((x) => x.Id !== base.Id)
      .map((x) => ({ x, score: x.Tags.filter((t) => base.Tags.includes(t)).length * 10 - dist(x, base) / 8 }))
      .sort((a, b) => b.score - a.score).slice(0, n).map((a) => a.x);
  }
  function filtered() {
    const t = App.t, p = App.rec.data;
    const pl = pool();
    let q;
    const base = t.similar ? IM.L.byId.get(t.similar) : null;
    if (base) q = similar(base, 12, pl);
    else {
      t.similar = null;
      q = [...pl];
      if (t.popular) q.sort((a, b) => (b.PickCount * 2 + b.HoldCount) - (a.PickCount * 2 + a.HoldCount) || (a.Id < b.Id ? -1 : 1));
    }
    if (t.rated && App.prep) q = q.filter((s) => p.PrepPicks.includes(s.Id));
    else if (t.rated) q = q.filter((s) => p.Ratings[s.Id] === 'A' || p.Ratings[s.Id] === 'B');
    for (const tag of t.tags) q = q.filter((s) => s.Tags.includes(tag));
    return q;
  }
  const tagLabel = (t) => { const i = t.indexOf('|'); return i < 0 ? t : t.slice(i + 1); };

  function rate(id, v) {
    const p = App.rec.data;
    if (p.Ratings[id] === v) delete p.Ratings[id]; else p.Ratings[id] = v;
    if (p.Decided === id && p.Ratings[id] !== 'A' && p.Ratings[id] !== 'B') p.Decided = null;
    App.touch();
  }
  function togglePrep(id) {
    const p = App.rec.data;
    const i = p.PrepPicks.indexOf(id);
    if (i >= 0) p.PrepPicks.splice(i, 1);
    else if (p.PrepPicks.length >= MAX_PREP) { U.toast('選べるのは' + MAX_PREP + '枚までです'); return; }
    else p.PrepPicks.push(id);
    App.touch();
  }

  Screens.tonmana = function () {
    const t = App.t, p = App.rec.data;
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / t.count));
    t.page = Math.min(Math.max(0, t.page), pages - 1);
    const items = list.slice(t.page * t.count, t.page * t.count + t.count);
    if (t.sel >= items.length) t.sel = 0;
    const pl = pool();

    const pill = (label, on, f) => h('button', { type: 'button', class: 'pill' + (on ? ' on' : ''), onclick: f }, label);
    const filters = h('div', { class: 'pills' },
      pill(!App.prep && p.PrepPicks.length ? '事前準備の ' + pl.length + '枚' : 'すべて ' + pl.length, !t.rated && !t.tags.length && !t.similar, () => { t.rated = false; t.tags = []; t.similar = null; t.page = 0; App.render(); }),
      pill(App.prep ? '選んだものだけ（' + p.PrepPicks.length + '）' : '◎△だけ（2周目）', t.rated, () => { t.rated = !t.rated; t.page = 0; App.render(); }),
      t.similar ? pill(t.similar + ' に近いもの ×', true, () => { t.similar = null; t.page = 0; App.render(); }) : null,
      t.tags.map((tag) => pill(tagLabel(tag) + ' ×', true, () => { t.tags = t.tags.filter((x) => x !== tag); t.page = 0; App.render(); })),
      pill('＋分類で絞り込む', false, () => Screens.tagFilter()));
    const counts = h('div', { class: 'counts' }, h('span', { class: 'sub', text: '表示枚数' }),
      [1, 2, 4, 6].map((c) => h('button', { type: 'button', class: 'count' + (t.count === c ? ' on' : ''), onclick: () => { t.count = c; t.page = Math.floor((t.page * t.count) / c); App.render(); } }, String(c))),
      h('button', { type: 'button', class: 'pill' + (t.popular ? ' on' : ''), onclick: () => { t.popular = !t.popular; t.page = 0; App.render(); } }, t.popular ? '並び：よく選ばれる順' : '並び：番号順'));

    const grid = h('div', { class: 'grid c' + t.count });
    items.forEach((s, i) => grid.appendChild(tile(s, i, items)));
    if (!items.length) grid.appendChild(h('p', { class: 'empty', text: IM.L.visible.length ? '条件に合うサンプルがありません。' : 'iPadにサンプルが入っていません（設定・同期の画面で「更新」）。' }));
    swipe(grid, (dir) => { const np = t.page + dir; if (np >= 0 && np < pages) { t.page = np; App.render(); } });

    const a = Object.values(p.Ratings).filter((v) => v === 'A').length, b = Object.values(p.Ratings).filter((v) => v === 'B').length;
    const cur = items[t.sel];
    const foot = h('div', { class: 'foot' },
      h('div', { class: 'line' },
        btn('← 前の' + t.count + '枚', () => { if (t.page > 0) { t.page--; App.render(); } }),
        btn('次の' + t.count + '枚 →', () => { if (t.page < pages - 1) { t.page++; App.render(); } }),
        h('span', { class: 'sub', text: list.length ? (t.page * t.count + 1) + '〜' + Math.min(list.length, (t.page + 1) * t.count) + ' ／ ' + list.length : '0枚' })),
      h('div', { class: 'line' },
        cur ? btn(cur.Id + ' に近いもの', () => { t.similar = cur.Id; t.page = 0; App.render(); }) : null,
        App.prep ? btn('打合せモードで開く（' + p.PrepPicks.length + '枚）', () => { App.prep = false; App.t.rated = false; App.go('tonmana'); }, 'primary')
          : btn('チェック一覧へ（◎' + a + '・△' + b + '）', () => App.go('check'), 'primary')));

    return h('div', { class: 'screen' },
      Screens.topbar(App.prep ? '事前準備：見せるサンプルを選ぶ' : '① トンマナ選び',
        App.prep ? 'タップで選ぶ／外す（最大' + MAX_PREP + '枚）。長押しで拡大' : 'サンプルの下の ◎好き／△保留／×なし をタップ。左右にスワイプで次の組へ。長押しで拡大'),
      h('div', { class: 'bar' }, filters, counts), grid, foot);
  };

  function tile(s, i, items) {
    const p = App.rec.data, t = App.t;
    const img = h('img', { class: 'tile-img', alt: s.Id, draggable: 'false' });
    IM.Img.url('thumbs/' + s.Id + '.jpg').then((u) => { if (u) img.src = u; });
    const imgBox = h('div', { class: 'tile-pic' }, img, h('span', { class: 'big-num', text: String(i + 1) }));
    U.pressable(imgBox, () => { t.sel = i; if (App.prep) togglePrep(s.Id); App.render(); }, () => Screens.zoom(s.Id, items.map((x) => x.Id)));
    let marks;
    if (App.prep) {
      const on = p.PrepPicks.includes(s.Id);
      marks = h('div', { class: 'marks' }, h('button', { type: 'button', class: 'mark pick' + (on ? ' on' : ''), onclick: () => { togglePrep(s.Id); App.render(); } }, on ? '選んでいる（外す）' : '選ぶ'));
    } else {
      marks = h('div', { class: 'marks' }, [['A', '◎'], ['B', '△'], ['C', '×']].map(([v, m]) =>
        h('button', { type: 'button', class: 'mark m' + v + (p.Ratings[s.Id] === v ? ' on' : ''), 'aria-label': m + 'を付ける', onclick: () => { rate(s.Id, v); t.sel = i; App.render(); } }, m)));
    }
    const hist = s.PickCount || s.HoldCount ? '　◎' + s.PickCount + '・△' + s.HoldCount : '';
    return h('div', { class: 'tile' + (t.sel === i ? ' sel' : '') },
      imgBox,
      h('div', { class: 'tile-info' }, h('span', { text: s.Id }), h('span', { class: 'sub', text: s.Tags.slice(0, 3).map(tagLabel).join('・') + (App.present ? '' : hist) })),
      marks);
  }

  function swipe(el, f) {
    let sx = null, sy = 0, n = 0;
    el.addEventListener('touchstart', (e) => { n = e.touches.length; if (n === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (sx == null || n !== 1) { sx = null; return; }
      const c = e.changedTouches[0];
      const dx = c.clientX - sx, dy = c.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5) f(dx < 0 ? 1 : -1);
    });
  }

  Screens.tagFilter = function () {
    const t = App.t;
    const axes = (IM.L.library && IM.L.library.Axes) || [];
    const chosen = new Set(t.tags);
    const body = axes.map((a) => h('div', { class: 'axis' }, h('div', { class: 'label', text: a.Name }),
      h('div', { class: 'pills' }, a.Tags.map((tag) => {
        const key = a.Name + '|' + tag;
        const n = pool().filter((s) => s.Tags.includes(key)).length;
        const b = h('button', { type: 'button', class: 'pill' + (chosen.has(key) ? ' on' : '') }, tag + '（' + n + '）');
        b.addEventListener('click', () => { if (chosen.has(key)) chosen.delete(key); else chosen.add(key); b.classList.toggle('on'); });
        return b;
      }))));
    let s;
    s = U.sheet('分類で絞り込む', body.length ? body : h('p', { class: 'sub', text: '分類タグがありません（PC版で書き出すと入ります）。' }),
      [btn('やめる', () => s.close()), btn('この条件で表示', () => { t.tags = [...chosen]; t.page = 0; s.close(); App.render(); }, 'primary')], { wide: true });
  };

  // ---------- 1枚拡大（2本指で拡大・移動、ルーペ） ----------
  Screens.zoom = async function (id, ids) {
    const p = App.rec.data;
    let idx = Math.max(0, ids.indexOf(id));
    const back = h('div', { class: 'zoom' });
    const canvas = h('canvas', { class: 'zoom-canvas' });
    const lens = h('canvas', { class: 'lens' });
    let img = null, k = 1, ox = 0, oy = 0, loupe = 0;
    const onResize = () => { fit(); draw(); };
    const info = h('div', { class: 'zoom-info' });
    const marks = h('div', { class: 'marks zoom-marks' });
    const close = () => { window.removeEventListener('resize', onResize); back.remove(); App.render(); };
    const loupeBtn = btn('ルーペ：なし', () => { loupe = loupe === 0 ? 2 : loupe === 4 ? 0 : loupe + 1; loupeBtn.textContent = loupe ? 'ルーペ：' + loupe + '倍' : 'ルーペ：なし'; });
    const bar = h('div', { class: 'zoom-bar' },
      btn('← 前', () => { if (idx > 0) { idx--; load(); } }), btn('次 →', () => { if (idx < ids.length - 1) { idx++; load(); } }),
      loupeBtn, btn('全体を表示', () => { fit(); draw(); }), marks, btn('閉じる', close, 'primary'));
    back.append(h('div', { class: 'zoom-stage' }, canvas, lens), h('div', { class: 'zoom-side' }, info), bar);
    document.getElementById('layer').appendChild(back);
    const dpr = window.devicePixelRatio || 1;

    function fit() {
      if (!img) return;
      const w = canvas.clientWidth, hh = canvas.clientHeight;
      k = Math.min(w / img.naturalWidth, hh / img.naturalHeight);
      ox = (w - img.naturalWidth * k) / 2; oy = (hh - img.naturalHeight * k) / 2;
    }
    function draw() {
      const w = canvas.clientWidth, hh = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = hh * dpr;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#2A2E33'; ctx.fillRect(0, 0, w, hh);
      if (img) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, ox, oy, img.naturalWidth * k, img.naturalHeight * k); }
    }
    async function load() {
      const sid = ids[idx];
      const s = IM.L.byId.get(sid);
      img = await IM.Img.get('samples/' + sid + '.jpg', 8) || await IM.Img.get('thumbs/' + sid + '.jpg');
      fit(); draw();
      info.replaceChildren(h('div', { class: 'zoom-id', text: sid + '（' + (idx + 1) + '／' + ids.length + '）' }),
        h('div', { class: 'sub', text: s ? s.Tags.map(tagLabel).join('・') : '' }),
        s && !App.present && (s.PickCount || s.HoldCount) ? h('div', { class: 'sub', text: 'これまで ◎' + s.PickCount + '回 ／ △' + s.HoldCount + '回' }) : null);
      marks.replaceChildren(...(App.prep
        ? [h('button', { type: 'button', class: 'mark pick' + (p.PrepPicks.includes(sid) ? ' on' : ''), onclick: () => { togglePrep(sid); load(); } }, p.PrepPicks.includes(sid) ? '選んでいる' : '選ぶ')]
        : [['A', '◎'], ['B', '△'], ['C', '×']].map(([v, m]) => h('button', { type: 'button', class: 'mark m' + v + (p.Ratings[sid] === v ? ' on' : ''), onclick: () => { rate(sid, v); load(); } }, m))));
    }
    // 指の操作：1本指＝移動（ルーペ中はルーペ）、2本指＝拡大縮小
    const pts = new Map();
    let start = null;
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); start = snapshot(); showLens(e); });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (pts.size >= 2 && start && start.n >= 2) {
        const c = center(), d = spread();
        const nk = Math.max(0.05, Math.min(20, start.k * d / Math.max(1, start.d)));
        ox = c[0] - (start.c[0] - start.ox) * nk / start.k; oy = c[1] - (start.c[1] - start.oy) * nk / start.k; k = nk;
        draw(); lens.classList.remove('show');
      } else if (pts.size === 1 && start) {
        if (loupe) { showLens(e); return; }
        const c = center();
        ox = start.ox + c[0] - start.c[0]; oy = start.oy + c[1] - start.c[1];
        draw();
      }
    });
    const up = (e) => { pts.delete(e.pointerId); start = pts.size ? snapshot() : null; if (!pts.size) lens.classList.remove('show'); };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    function center() { let x = 0, y = 0; for (const v of pts.values()) { x += v[0]; y += v[1]; } return [x / pts.size, y / pts.size]; }
    function spread() { const v = [...pts.values()]; return v.length < 2 ? 1 : Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); }
    function snapshot() { return { n: pts.size, c: center(), d: spread(), k, ox, oy }; }
    function showLens(e) {
      if (!loupe || !img || pts.size !== 1) return;
      const size = 260;
      lens.width = size * dpr; lens.height = size * dpr;
      lens.style.left = (e.offsetX - size / 2) + 'px'; lens.style.top = (e.offsetY - size - 30) + 'px';
      const ctx = lens.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const ix = (e.offsetX - ox) / k, iy = (e.offsetY - oy) / k, kk = k * loupe;
      ctx.fillStyle = '#2A2E33'; ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, size / 2 - ix * kk, size / 2 - iy * kk, img.naturalWidth * kk, img.naturalHeight * kk);
      lens.classList.add('show');
    }
    window.addEventListener('resize', onResize);
    requestAnimationFrame(load);
  };

  // ---------- ① チェック一覧 ----------
  Screens.check = function () {
    const p = App.rec.data;
    const ids = IM.L.visible.filter((s) => p.Ratings[s.Id] === 'A').concat(IM.L.visible.filter((s) => p.Ratings[s.Id] === 'B'));
    const cards = ids.map((s) => {
      const img = h('img', { class: 'check-img', alt: s.Id });
      IM.Img.url('thumbs/' + s.Id + '.jpg').then((u) => { if (u) img.src = u; });
      const pic = h('div', { class: 'check-pic' }, img);
      U.pressable(pic, null, () => Screens.zoom(s.Id, ids.map((x) => x.Id)));
      const likes = p.Likes[s.Id] || [];
      const note = h('input', { class: 'input', type: 'text', maxlength: 200, placeholder: 'ひとことメモ', 'aria-label': s.Id + ' のメモ' });
      note.value = p.SampleNotes[s.Id] || '';
      note.addEventListener('input', () => { if (note.value.trim()) p.SampleNotes[s.Id] = note.value; else delete p.SampleNotes[s.Id]; App.touch(); });
      const decided = p.Decided === s.Id;
      return h('div', { class: 'check-card' + (decided ? ' decided' : '') },
        pic,
        h('div', { class: 'check-body' },
          h('div', { class: 'line' }, h('b', { class: 'check-id', text: s.Id + '　' + (p.Ratings[s.Id] === 'A' ? '◎' : '△') }),
            h('button', { type: 'button', class: 'btn ' + (decided ? 'primary' : ''), onclick: () => { p.Decided = decided ? null : s.Id; App.touch(); App.render(); } }, decided ? '決定（外す）' : 'これに決定')),
          h('div', { class: 'sub', text: '好きな要素' }),
          h('div', { class: 'pills' }, IM.R.LikeOptions.map((o) => h('button', {
            type: 'button', class: 'pill' + (likes.includes(o) ? ' on' : ''), onclick: () => {
              const l = p.Likes[s.Id] || (p.Likes[s.Id] = []);
              const i = l.indexOf(o);
              if (i >= 0) l.splice(i, 1); else l.push(o);
              if (!l.length) delete p.Likes[s.Id];
              App.touch(); App.render();
            }
          }, o))),
          note));
    });
    return h('div', { class: 'screen' },
      Screens.topbar('① チェック一覧', '◎と△を付けたサンプルから、決定の1枚と好きな要素を選びます。PDFの1枚目には「決定」の1枚だけが載ります'),
      h('div', { class: 'bar' },
        h('div', { class: 'line' }, btn('← 比較に戻る', () => App.go('tonmana')),
          btn('チェック一覧PDF（1ページ1枚）', () => checkPdf(ids, 1)), btn('チェック一覧PDF（1ページ4枚）', () => checkPdf(ids, 4))),
        btn('範囲選びへ →', () => App.go('area'), 'primary')),
      h('div', { class: 'check-list' }, cards.length ? cards : h('p', { class: 'empty', text: 'まだ◎・△を付けたサンプルがありません。' })));
  };

  async function checkPdf(list, per) {
    if (!list.length) { U.alert('◎・△を付けたサンプルがありません。'); return; }
    const s = U.sheet('PDFを作っています', h('p', { text: '少しお待ちください…' }), []);
    try {
      const pages = await IM.R.checkPages(App.rec.data, list, per);
      const blob = await IM.R.pdf(pages);
      s.close();
      await share(blob, U.ymd() + '_' + U.safeName(App.rec.data.Name) + '_チェック一覧.pdf');
    } catch (e) { s.close(); U.alert('PDFを作れませんでした。\n' + e.message); }
  }

  /** 共有シート（メール・AirDrop・「ファイル」に保存）でPDFを渡す */
  async function share(blob, name) {
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const u = URL.createObjectURL(blob);
    const a = h('a', { href: u, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  Screens.share = share;

  // ---------- ④ 出力 ----------
  Screens.output = function () {
    const rec = App.rec, p = rec.data;
    App.outPage = App.outPage || 1;
    const preview = h('canvas', { class: 'preview' });
    const box = h('div', { class: 'preview-box' }, preview);
    const paint = async () => {
      const c = App.outPage === 1 ? await IM.R.page1(p) : await IM.R.page2(rec);
      const w = box.clientWidth - 24, hh = box.clientHeight - 24;
      const k = Math.min(w / IM.R.PW, hh / IM.R.PH);
      preview.width = c.width; preview.height = c.height;
      preview.style.width = (IM.R.PW * k) + 'px'; preview.style.height = (IM.R.PH * k) + 'px';
      preview.getContext('2d').drawImage(c, 0, 0);
    };
    swipe(box, (d) => { App.outPage = d > 0 ? 2 : 1; App.render(); });
    requestAnimationFrame(paint);

    const memo = h('textarea', { class: 'input area', rows: 6, maxlength: 20000, id: 'memo' });
    memo.value = p.Memo1;
    memo.addEventListener('input', () => { p.Memo1 = memo.value; App.touch(); });
    memo.addEventListener('change', paint);
    const field = (id, label, key) => {
      const i = h('input', { class: 'input', id, type: 'text', maxlength: 100 });
      i.value = p[key];
      i.addEventListener('input', () => { p[key] = i.value; App.touch(); });
      i.addEventListener('change', paint);
      return h('div', { class: 'field' }, h('label', { class: 'sub', for: id, text: label }), i);
    };
    const version = p.Outputs.length ? Math.max(...p.Outputs.map((o) => o.Version)) + 1 : 1;
    const sent = !IM.P.changed(rec) && !(rec.pdfs || []).length && rec.syncedRev;
    const last = p.Outputs.length ? p.Outputs[p.Outputs.length - 1] : null;
    return h('div', { class: 'screen' },
      Screens.topbar('④ 出力', 'PDFを作ると、物件データと一緒にDropboxへ送ります。通信できないときはiPadに残して、あとで送ります'),
      h('div', { class: 'out' },
        h('div', { class: 'out-left' },
          h('div', { class: 'line' },
            h('button', { type: 'button', class: 'count wide' + (App.outPage === 1 ? ' on' : ''), onclick: () => { App.outPage = 1; App.render(); } }, '1枚目'),
            h('button', { type: 'button', class: 'count wide' + (App.outPage === 2 ? ' on' : ''), onclick: () => { App.outPage = 2; App.render(); } }, '2枚目'),
            h('span', { class: 'sub', text: '左右にスワイプでも切り替え' })),
          box),
        h('div', { class: 'out-right' },
          h('div', { class: 'card' }, h('label', { class: 'label', for: 'memo', text: '打合せメモ（①〜④共通）' }), memo,
            h('div', { class: 'two' }, field('cd', '確認日（任意）', 'ConfirmDate'), field('cb', '確認者（任意）', 'ConfirmBy'))),
          h('button', { type: 'button', class: 'btn primary huge', onclick: () => makePdf(version) }, 'PDFを作る（第' + version + '版）'),
          h('div', { class: 'card' },
            h('div', { class: 'line' }, h('span', { class: 'dot ' + (sent ? 'ok' : 'warn') }), h('b', { text: sent ? 'Dropboxへ送信済み' : 'まだDropboxに送っていない変更があります' })),
            last ? h('div', { class: 'sub', text: '第' + last.Version + '版：' + last.FileName }) : null,
            !sent && IM.D.connected() ? btn('今すぐ送る', async () => { await push(); }) : null),
          last ? btn('第' + last.Version + '版をもう一度共有（メール・AirDrop・「ファイル」に保存）', () => reShare()) : null,
          h('div', { class: 'sub', text: '出力履歴：' + (p.Outputs.length ? p.Outputs.map((o) => '第' + o.Version + '版 ' + U.md(o.Date).split(' ')[0]).join(' ・ ') : 'まだありません') }))));
  };

  let lastPdf = null; // 直前に作ったPDF（もう一度共有する用）
  async function makePdf(version) {
    const rec = App.rec, p = rec.data;
    if (!p.Decided || !IM.L.byId.get(p.Decided)) {
      if (await U.confirm('PDFの1枚目には「決定」のサンプル1枚だけを載せます。まだ決定が選ばれていません。\n\nチェック一覧を開いて「これに決定」を選びますか？', 'チェック一覧を開く')) App.go('check');
      return;
    }
    const s = U.sheet('PDFを作っています', h('p', { text: '少しお待ちください…' }), []);
    try {
      const pages = [await IM.R.page1(p), await IM.R.page2(rec)];
      const blob = await IM.R.pdf(pages);
      let name = U.ymd() + '_' + U.safeName(p.Name) + '_イラストマップ確認.pdf';
      if (p.Outputs.some((o) => o.FileName === name)) name = name.replace(/\.pdf$/, '_' + version + '.pdf');
      p.Outputs.push({ Version: version, Date: U.isoNow(), Note: '', FileName: name });
      await IM.P.addPdf(rec, name, blob);
      App.touch();
      await App.saveNow();
      lastPdf = { blob, name };
      s.close();
      const ok = await push(true);
      await share(blob, name);
      U.toast('第' + version + '版を作りました' + (ok ? '（Dropboxに送りました）' : '（Dropboxにはあとで送ります）'));
    } catch (e) { s.close(); U.alert('PDFを作れませんでした。\n' + e.message); }
    App.render();
  }
  async function reShare() {
    if (lastPdf) { await share(lastPdf.blob, lastPdf.name); return; }
    const p = App.rec.data, last = p.Outputs[p.Outputs.length - 1];
    const f = await IM.S.get('files', 'pdf/' + App.rec.folder + '/' + last.FileName);
    if (f && f.blob) { await share(f.blob, last.FileName); return; }
    U.alert('このPDFはDropboxに送ったため、iPadには残っていません。もう一度「PDFを作る」で作り直すか、Dropboxのアプリから開いてください。');
  }
  async function push(quiet) {
    try {
      const ok = await IM.P.pushOne(App.rec);
      if (!ok && !quiet) U.alert('Dropboxの方が変わっているため、送りませんでした。起動画面の「物件をそろえる」で、どちらを残すか選べます。');
      if (!quiet) App.render();
      return ok;
    } catch (e) {
      if (!quiet) U.alert(e.offline ? '通信できないため、送れませんでした。iPadに残してあります。' : '送れませんでした。\n' + e.message);
      return false;
    }
  }

  // ---------- 設定・同期 ----------
  Screens.settings = async function () {
    const connected = IM.D.connected();
    const pending = await IM.P.pendingCount();
    const L = IM.L;
    let est = null;
    try { est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) { est = null; }
    let persisted = null;
    try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (e) { persisted = null; }
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const row = (a, b, button, warn) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'row-title', text: a }), h('div', { class: 'sub' + (warn ? ' warn' : ''), text: b })), button);
    const projects = await IM.P.list();
    return h('div', { class: 'screen' },
      h('div', { class: 'top' }, h('div', { class: 'top-bar' },
        h('div', { class: 'top-left' }, h('button', { type: 'button', class: 'icon-btn', 'aria-label': '戻る', onclick: () => App.go('start') }, '‹'), h('div', { class: 'title', text: '設定・同期' })))),
      h('div', { class: 'settings' },
        h('div', { class: 'card' }, h('div', { class: 'label', text: 'Dropbox' }),
          connected
            ? [row('接続済み', 'このアプリ専用のフォルダだけを読み書きします', btn('接続を解除', async () => {
              if (!(await U.confirm('Dropboxとの接続を解除します。iPadのデータとDropboxのデータは、どちらもそのまま残ります。', '解除する'))) return;
              await IM.D.disconnect(); App.render();
            })),
            row('サンプル・スタンプ・分類タグを取り込む', L.at ? '最終更新 ' + U.md(L.at) + '・変わったものだけ取り込みます' : 'まだ取り込んでいません', btn('今すぐ更新', () => Screens.updateLibrary(), 'primary')),
            row('送信待ちの物件 ' + pending + '件', pending ? '通信できるときに「物件をそろえる」で送ります' : 'すべて送信済みです', btn('物件をそろえる', async () => { await App.syncProjects(false); App.render(); }), pending > 0)]
            : row('つながっていません', 'Dropboxにログインして「許可」を押すと、PC版と同じデータを使えます', btn('Dropboxにつなぐ', () => IM.D.connect().catch((e) => U.alert(e.message)), 'primary'))),
        h('div', { class: 'card' }, h('div', { class: 'label', text: 'iPadに保存しているデータ' }),
          row('サンプル ' + L.visible.length + '枚（縮小版）・スタンプ ' + L.stamps.length + '個', est ? '使用量 ' + U.bytesText(est.usage) + '（この端末でこのアプリが使える上限の目安 ' + U.bytesText(est.quota) + '）' : '使用量はこの端末では表示できません'),
          row('物件 ' + projects.length + '件', 'データはDropboxにもあります（送信済みのもの）'),
          row('データが消えにくい設定', persisted ? 'オン（iPadが勝手に消さない設定になっています）' : standalone ? 'オフ（iPadの空き容量が少なくなると消されることがあります）' : 'ホーム画面から開いていません。Safariの共有ボタン →「ホーム画面に追加」で、データが消えにくくなります', null, !persisted),
          row('iPadのデータを消す', '物件・サンプルをこのiPadから消します（Dropboxとは別。送信済みのものは「更新」「物件をそろえる」で戻せます）', btn('iPadのデータを消す', async () => {
            if (pending && !(await U.confirm('まだDropboxに送っていない物件が ' + pending + '件あります。消すと元に戻せません。', 'それでも消す'))) return;
            if (!(await U.confirm('このiPadの物件・サンプル・スタンプをすべて消します。', '消す'))) return;
            IM.Img.forgetAll();
            await IM.S.clear('files'); await IM.S.clear('projects');
            await IM.S.del('kv', 'manifest'); await IM.S.del('kv', 'library'); await IM.S.del('kv', 'libraryAt');
            await IM.P.loadLibrary(); App.render();
          }, 'danger'))),
        h('div', { class: 'card' }, h('div', { class: 'label', text: '使い方の注意' }),
          row('アプリの版', 'iPad版 v' + IM.VERSION + '（新しい版を公開したら、アプリを閉じて開き直すと切り替わります）'),
          h('p', { class: 'sub pre', text: '・Safariの共有ボタン（□に↑）から「ホーム画面に追加」して、そのアイコンから開いてください。\n・サンプルの追加・タグの直し・重複の確認はPC版で行い、PC版の「iPad用に書き出す」でiPadに届きます。\n・打合せの前に一度「更新」を押しておけば、客先で通信がなくても使えます。\n・iPadのパスコードと「探す」をオンにしておいてください。なくしたときは、Dropboxの「設定 → セキュリティ → 連携アプリ」からこのアプリを外せます。' }))));
  };
})(window.IM);
