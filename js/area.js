/*
 * ② 範囲選び・③ 施設選び（範囲図の上で描く・置く・動かす）
 * Apple Pencil でも指でも描ける。2本指で拡大・移動。描き込みのルールは PC版の AreaPage.cs と同じ。
 */
'use strict';
(function (IM) {
  const U = IM.U, h = U.h, btn = U.btn, M = IM.M, App = IM.App, Screens = IM.Screens;
  const MAX_SIDE = 4000;
  const MAX_HISTORY = 50;
  const FAC_MAX = 10;
  const KINDS = ['駅・交通', '学校・保育', '公園・自然', '商業施設', '買い物', '飲食', '病院・医療', '公共施設', 'その他'];
  const TOOLS = [['move', '移動'], ['rect', '範囲の枠'], ['pin', '物件ピン'], ['arrow', '矢印'], ['pen', '手書き'], ['text', '文字'],
    ['srect', '長方形'], ['sellipse', '楕円'], ['spoly', 'ペン図形'], ['stamp', 'スタンプ']];
  const GROUP_NAMES = [['rect', '範囲の枠'], ['pin', '物件ピン'], ['arrow', '矢印'], ['pen', '手書き'], ['text', '文字'], ['shape', '図形'], ['stamp', 'スタンプ']];

  // 道具と見た目（画面を出し直しても覚えておく）
  const T = { tool: 'move', color: M.Palette[0], penWeight: '1', straight: false, figWeight: '1', dash: false, noFill: false, size: 'S', frame: 'box', stamp: null };
  const WEIGHTS = [['1', '細'], ['2', '中'], ['3', '太']];

  /** 範囲図の編集部品。mode = 'area' | 'facility' */
  function Editor(rec, mode, onChange) {
    const self = this;
    const P = rec.data;
    this.rec = rec;
    const stage = h('div', { class: 'stage' });
    const canvas = h('canvas', { class: 'map-canvas' });
    stage.appendChild(canvas);
    this.el = stage;
    let img = null, W = 1200, H = 800, Uu = M.unit(W, H);
    let stamps = new Map();
    let s = 1, ox = 0, oy = 0, fitted = false;
    let bounds = new Map();
    this.selected = null;
    this.placing = null;        // 施設選び：{ plot, index } を置くところ
    let poly = null;            // ペン図形の書きかけ
    const undo = [], redo = [];
    const dpr = () => window.devicePixelRatio || 1;

    const snap = () => JSON.stringify({ s: P.Shapes, f: P.Facilities.map((f) => [f.PinX, f.PinY]), p: P.Plots.map((f) => [f.PinX, f.PinY]) });
    function restore(j) {
      const o = JSON.parse(j);
      P.Shapes = o.s;
      o.f.forEach((v, i) => { if (P.Facilities[i]) { P.Facilities[i].PinX = v[0]; P.Facilities[i].PinY = v[1]; } });
      o.p.forEach((v, i) => { if (P.Plots[i]) { P.Plots[i].PinX = v[0]; P.Plots[i].PinY = v[1]; } });
      self.selected = null;
    }
    this.push = function (before) {
      undo.push(before || snap());
      if (undo.length > MAX_HISTORY) undo.shift();
      redo.length = 0;
    };
    this.undo = () => { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); changed(); };
    this.redo = () => { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); changed(); };
    this.canUndo = () => undo.length > 0;
    this.canRedo = () => redo.length > 0;
    function changed(noUi) { App.touch(); self.draw(); if (!noUi && onChange) onChange(); }
    this.changed = changed;
    this.hasImage = () => !!img;
    this.unit = () => Uu;

    this.load = async function () {
      img = P.AreaImage ? await IM.Img.get('area/' + rec.folder, 4) : null;
      W = img ? img.naturalWidth : 1200; H = img ? img.naturalHeight : 800;
      Uu = M.unit(W, H);
      const a = await IM.R.mapAssets(rec);
      stamps = a.stamps;
      fitted = false;
      self.draw();
    };
    this.fit = function () {
      const w = stage.clientWidth, hh = stage.clientHeight;
      if (!w || !hh) return;
      s = Math.min(w / W, hh / H) * 0.98;
      ox = (w - W * s) / 2; oy = (hh - H * s) / 2;
      fitted = true;
    };
    let raf = 0;
    this.draw = function () {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; paint(); });
    };
    function paint() {
      const w = stage.clientWidth, hh = stage.clientHeight;
      if (!w || !hh) return;
      if (!fitted) self.fit();
      const k = dpr();
      if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(hh * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(hh * k); }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.fillStyle = '#E4E7EB'; ctx.fillRect(0, 0, w, hh);
      ctx.setTransform(k * s, 0, 0, k * s, k * ox, k * oy);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      bounds = M.draw(ctx, P, { img, W, H, stamps, selected: self.selected, handle: Math.max(Uu * 5, 26 / s), poly: poly ? { pts: poly.pts.concat(poly.hover || []), color: poly.color } : null });
      ctx.restore();
      if (self.placing) {
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.fillStyle = 'rgba(31,95,139,0.92)'; ctx.fillRect(0, 0, w, 40);
        ctx.font = 'bold 16px ' + M.FONT; ctx.fillStyle = '#FFFFFF'; ctx.textBaseline = 'middle';
        ctx.fillText((self.placing.plot ? 'プロット ' : '施設 ') + (self.placing.index + 1) + ' を置く場所をタップしてください', 16, 20);
        ctx.textBaseline = 'alphabetic';
      }
    }
    this.toImage = (cx, cy) => [(cx - ox) / s, (cy - oy) / s];
    const tol = () => Math.max(Uu * 4, 22 / s);

    // ---------- 指・ペンの操作 ----------
    const pts = new Map();
    let gesture = null;     // 2本指の拡大縮小
    let op = null;          // いま行っている操作
    let penDown = false;
    let lastTap = { t: 0, shape: null };

    function local(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function center() { let x = 0, y = 0; for (const v of pts.values()) { x += v[0]; y += v[1]; } return [x / pts.size, y / pts.size]; }
    function spread() { const v = [...pts.values()]; return Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); }

    function cancelOp() {
      if (!op) return;
      if (op.before) restore(op.before);
      op = null;
      self.draw();
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && penDown) return; // ペンで描いているあいだの手のひらは無視
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, local(e));
      if (e.pointerType === 'pen') penDown = true;
      if (pts.size === 2) {
        cancelOp();
        gesture = { c: center(), d: Math.max(1, spread()), s, ox, oy };
        return;
      }
      if (pts.size > 2) return;
      down(local(e), e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) {
        if (poly && e.pointerType !== 'touch') { const [x, y] = self.toImage(...local(e)); poly.hover = [x, y]; self.draw(); }
        return;
      }
      pts.set(e.pointerId, local(e));
      if (gesture && pts.size >= 2) {
        const c = center(), d = spread();
        const ns = Math.max(0.02, Math.min(40, gesture.s * d / gesture.d));
        ox = c[0] - (gesture.c[0] - gesture.ox) * ns / gesture.s;
        oy = c[1] - (gesture.c[1] - gesture.oy) * ns / gesture.s;
        s = ns;
        self.draw();
        return;
      }
      if (op) move(local(e), e);
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (e.pointerType === 'pen') penDown = false;
      if (gesture) { if (pts.size < 2) gesture = null; return; }
      if (op) finish(local(e));
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); if (e.pointerType === 'pen') penDown = false; gesture = null; cancelOp(); });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [cx, cy] = local(e);
      const ns = Math.max(0.02, Math.min(40, s * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      ox = cx - (cx - ox) * ns / s; oy = cy - (cy - oy) * ns / s; s = ns;
      self.draw();
    }, { passive: false });

    function down(c, e) {
      const [x, y] = self.toImage(c[0], c[1]);
      if (mode === 'facility') return downFacility(c, x, y);
      if (!img) { U.toast('先に地図の画像を入れてください（写真から・ファイルから・貼り付け）'); return; }
      const tool = T.tool;
      if (tool === 'move') return downMove(c, x, y);
      if (tool === 'pin') {
        showGroup('pin'); self.push();
        P.Shapes = P.Shapes.filter((q) => q.Kind !== 'pin');
        P.Shapes.push(shape({ Kind: 'pin', Points: [x, y] }));
        return changed();
      }
      if (tool === 'text') {
        U.prompt('文字を入れる', '', { multiline: true, max: 200, help: '地図に書き込む文字（改行できます）' }).then((t) => {
          if (!t || !t.trim()) return;
          showGroup('text'); self.push();
          P.Shapes.push(shape({ Kind: 'text', Points: [x, y], Text: t.replace(/\s+$/, ''), Size: T.size, Frame: T.frame, Color: T.color }));
          changed();
        });
        return;
      }
      if (tool === 'stamp') {
        const st = IM.L.stamps.find((q) => q.file === T.stamp);
        if (!st) { U.toast('左の一覧からスタンプを選んでください'); return; }
        const sh = Uu * 16.5 * 4, sw = sh * st.w / Math.max(1, st.h);
        showGroup('stamp'); self.push();
        P.Shapes.push(shape({ Kind: 'stamp', Stamp: st.file, Points: [x - sw / 2, y - sh / 2], W: sw, H: sh }));
        return changed();
      }
      if (tool === 'spoly') return downPoly(x, y);
      // 範囲の枠・矢印・手書き・長方形・楕円：ドラッグで描く
      showGroup(tool);
      const d = shape({ Kind: tool, Points: [x, y, x, y] });
      if (tool === 'pen' || tool === 'srect' || tool === 'sellipse') d.Color = T.color;
      if (tool === 'pen') d.Weight = T.penWeight;
      if (tool === 'srect' || tool === 'sellipse') { d.Weight = T.figWeight; d.Dash = T.dash; d.NoFill = T.noFill; }
      op = { kind: 'draw', shape: d, before: snap() };
      P.Shapes.push(d);
      self.draw();
    }

    function downMove(c, x, y) {
      const t = tol();
      const hd = M.hitHandle(self.selected, bounds, x, y, Math.max(t, Uu * 5));
      if (hd >= 0) { op = { kind: 'handle', handle: hd, shape: self.selected, r: Object.assign({}, bounds.get(self.selected)), before: snap() }; return; }
      const pin = M.hitPin(P, Uu, x, y, Math.max(Uu * 3, 16 / s));
      if (pin) { op = { kind: 'pin', pin, before: snap(), last: [x, y] }; return; }
      const hit = M.hitShape(P, bounds, x, y, t);
      const now = Date.now();
      if (hit && hit.Kind === 'text' && lastTap.shape === hit && now - lastTap.t < 400) { lastTap = { t: 0, shape: null }; editText(hit); return; }
      lastTap = { t: now, shape: hit };
      self.selected = hit;
      if (onChange) onChange();
      if (hit) { op = { kind: 'move', shape: hit, before: snap(), last: [x, y], moved: false, longTimer: hit.Kind === 'text' ? setTimeout(() => { if (op && !op.moved) { op = null; editText(hit); } }, 600) : null }; }
      else op = { kind: 'pan', c0: c, ox0: ox, oy0: oy };
      self.draw();
    }

    function downFacility(c, x, y) {
      if (self.placing) {
        const pl = self.placing;
        const list = pl.plot ? P.Plots : P.Facilities;
        if (!list[pl.index]) { self.placing = null; return; }
        if (x < 0 || y < 0 || x > W || y > H) { U.toast('地図の上をタップしてください'); return; }
        self.push();
        list[pl.index].PinX = x; list[pl.index].PinY = y;
        if (pl.plot) P.ShowPlotNumbers = true; else P.ShowFacilityNumbers = true;
        self.placing = null;
        return changed();
      }
      const pin = img ? M.hitPin(P, Uu, x, y, Math.max(Uu * 3, 16 / s)) : null;
      if (pin) { op = { kind: 'pin', pin, before: snap(), last: [x, y] }; return; }
      op = { kind: 'pan', c0: c, ox0: ox, oy0: oy };
    }

    function downPoly(x, y) {
      if (!poly) { showGroup('shape'); poly = { pts: [x, y], color: T.color, weight: T.figWeight, dash: T.dash, noFill: T.noFill }; if (onChange) onChange(); self.draw(); return; }
      const n = poly.pts.length / 2;
      const near = Math.hypot(x - poly.pts[0], y - poly.pts[1]) <= Math.max(Uu * 6, 22 / s);
      if (n >= 3 && near) { self.finishPoly(false); return; }
      poly.pts.push(x, y);
      self.draw();
      if (onChange) onChange(); // 「完成」ボタンを押せるようにする
    }
    /** ペン図形を完成させる。open なら閉じずに線のまま（2点以上）。閉じるなら3点以上 */
    this.finishPoly = function (open) {
      if (!poly) return;
      if (poly.pts.length < (open ? 4 : 6)) { U.toast(open ? '点を2つ以上打ってください' : '点を3つ以上打ってください'); return; }
      self.push();
      P.Shapes.push(shape({ Kind: 'spoly', Points: poly.pts.slice(), Color: poly.color, Weight: poly.weight, Dash: poly.dash, NoFill: open ? false : poly.noFill, Open: open }));
      poly = null;
      changed();
    };
    this.polyCount = () => (poly ? poly.pts.length / 2 : 0);
    this.cancelPoly = function () { poly = null; self.draw(); if (onChange) onChange(); };
    this.polyActive = () => !!poly;

    function move(c, e) {
      const [x, y] = self.toImage(c[0], c[1]);
      if (op.kind === 'pan') { ox = op.ox0 + c[0] - op.c0[0]; oy = op.oy0 + c[1] - op.c0[1]; self.draw(); return; }
      if (op.kind === 'draw') {
        const d = op.shape;
        if (d.Kind === 'pen' && T.straight) {
          // まっすぐな線：始点と今の位置の2点だけ
          d.Points = [d.Points[0], d.Points[1], x, y];
        } else if (d.Kind === 'pen') {
          const n = d.Points.length;
          const dx = x - d.Points[n - 2], dy = y - d.Points[n - 1];
          if (dx * dx + dy * dy < Uu * Uu) return;
          d.Points.push(x, y);
        } else { d.Points[2] = x; d.Points[3] = y; }
        self.draw();
        return;
      }
      if (op.kind === 'move') {
        const mx = x - op.last[0], my = y - op.last[1];
        if (!op.moved && Math.hypot(mx * s, my * s) < 4) return;
        op.moved = true;
        if (op.longTimer) { clearTimeout(op.longTimer); op.longTimer = null; }
        const q = op.shape;
        for (let i = 0; i < q.Points.length; i++) q.Points[i] += i % 2 === 0 ? mx : my;
        if (q.TailX != null) q.TailX += mx;
        if (q.TailY != null) q.TailY += my;
        op.last = [x, y];
        self.draw();
        return;
      }
      if (op.kind === 'handle') { M.resize(op.shape, op.r, op.handle, x, y, Uu); self.draw(); return; }
      if (op.kind === 'pin') {
        const f = (op.pin.plot ? P.Plots : P.Facilities)[op.pin.index];
        f.PinX = Math.max(0, Math.min(W, x)); f.PinY = Math.max(0, Math.min(H, y));
        op.moved = true;
        self.draw();
      }
    }

    function finish() {
      const o = op;
      op = null;
      if (!o) return;
      if (o.longTimer) clearTimeout(o.longTimer);
      if (o.kind === 'pan') return;
      if (o.kind === 'draw') {
        const d = o.shape;
        const w = Math.abs(d.Points[2] - d.Points[0]), hh = Math.abs(d.Points[3] - d.Points[1]);
        const tiny = d.Kind === 'pen' && d.Points.length > 4 ? false : (w < Uu * 3 && hh < Uu * 3);
        if (tiny) { P.Shapes = P.Shapes.filter((q) => q !== d); self.draw(); return; }
        self.push(o.before);
        return changed();
      }
      if ((o.kind === 'move' && o.moved) || o.kind === 'handle' || (o.kind === 'pin' && o.moved)) { self.push(o.before); changed(); }
    }

    function editText(q) {
      U.prompt('文字を直す', q.Text || '', { multiline: true, max: 200 }).then((t) => {
        if (t == null) return;
        self.push();
        if (!t.trim()) { P.Shapes = P.Shapes.filter((x) => x !== q); self.selected = null; }
        else q.Text = t.replace(/\s+$/, '');
        changed();
      });
    }
    this.editText = editText;

    function showGroup(kind) {
      const g = M.group(kind);
      if (P.HiddenKinds.includes(g)) { P.HiddenKinds = P.HiddenKinds.filter((x) => x !== g); if (onChange) onChange(); }
    }
    function shape(o) {
      return Object.assign({ Kind: '', Points: [], Text: null, Color: null, Outline: null, Weight: null, NoFill: false, Dash: false, Open: false, Size: null, Frame: null, TailX: null, TailY: null, Stamp: null, W: 0, H: 0, Flip: false }, o);
    }

    this.deleteSelected = function () {
      if (!self.selected) return;
      self.push();
      P.Shapes = P.Shapes.filter((q) => q !== self.selected);
      self.selected = null;
      changed();
    };

    /** 地図の画像を入れる（PNGに描き直して保存。元の画像は変えない） */
    this.setImage = async function (blob) {
      const hasMarks = P.Shapes.length > 0 || P.Facilities.some((f) => f.PinX != null) || P.Plots.some((f) => f.PinX != null);
      if (P.AreaImage && hasMarks && !(await U.confirm('画像を差し替えると、描き込みと施設番号の位置が消えます。差し替えますか？', '差し替える'))) return;
      let bmp;
      try { bmp = await createImageBitmap(blob); } catch (e) { U.alert('この画像は読み込めませんでした。'); return; }
      if (bmp.width < 10 || bmp.height < 10) { U.alert('画像が小さすぎます。'); return; }
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      const png = await new Promise((r) => c.toBlob(r, 'image/png'));
      if (!png) { U.alert('画像を保存できませんでした。'); return; }
      await IM.P.setArea(rec, png);
      P.Shapes = [];
      undo.length = 0; redo.length = 0;
      self.selected = null;
      for (const f of P.Facilities) { f.PinX = null; f.PinY = null; }
      for (const f of P.Plots) { f.PinX = null; f.PinY = null; }
      App.touch();
      await App.saveNow();
      await self.load();
      if (onChange) onChange();
    };

    const onResize = () => { fitted = false; self.draw(); };
    window.addEventListener('resize', onResize);
    this.dispose = () => { window.removeEventListener('resize', onResize); };
    this.zoomFit = () => { fitted = false; self.draw(); };
  }

  // ---------- 画像を入れる ----------
  function pickImage(ed) {
    const input = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) return;
      if (f.size > 60 * 1024 * 1024) { U.alert('画像が大きすぎます（60MBまで）。'); return; }
      ed.setImage(f).catch((e) => U.alert(e.message));
    });
    document.body.appendChild(input);
    input.click();
  }
  async function pasteImage(ed) {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('no');
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) { await ed.setImage(await it.getType(type)); return; }
      }
      U.alert('コピーした画像がありません。スクリーンショットや画像を「コピー」してから押してください。');
    } catch (e) { U.alert('貼り付けできませんでした。「写真から・ファイルから入れる」を使ってください。'); }
  }

  // ---------- ② 範囲選び ----------
  Screens.area = function () {
    const rec = App.rec, P = rec.data;
    const toolsBox = h('div', { class: 'tools' });
    const opts = h('div', { class: 'tool-opts' });
    let ed;
    const refresh = () => { buildTools(); buildOpts(); };
    ed = new Editor(rec, 'area', refresh);
    App.cleanup = () => ed.dispose();

    function buildTools() {
      toolsBox.replaceChildren(
        ...TOOLS.map(([k, l]) => h('button', { type: 'button', class: 'tool' + (T.tool === k ? ' on' : ''), onclick: () => { if (ed.polyActive() && k !== 'spoly') ed.cancelPoly(); T.tool = k; if (k !== 'move') ed.selected = null; ed.draw(); refresh(); } }, l)),
        h('button', { type: 'button', class: 'tool danger', disabled: !ed.selected, onclick: () => ed.deleteSelected() }, '削除'),
        h('div', { class: 'tool-row' },
          h('button', { type: 'button', class: 'tool half', disabled: !ed.canUndo(), onclick: () => ed.undo() }, '取消'),
          h('button', { type: 'button', class: 'tool half', disabled: !ed.canRedo(), onclick: () => ed.redo() }, 'やり直し')));
    }
    function colorRow() {
      return h('div', { class: 'colors' }, M.Palette.map((c, i) => {
        const b = h('button', { type: 'button', class: 'color' + (T.color === c ? ' on' : ''), 'aria-label': '色 ' + M.PaletteNames[i] });
        b.style.background = c;
        b.addEventListener('click', () => {
          T.color = c;
          const sel = ed.selected;
          if (sel && ['pen', 'srect', 'sellipse', 'spoly', 'text'].includes(sel.Kind)) { ed.push(); sel.Color = c; ed.changed(true); }
          buildOpts();
        });
        return b;
      }));
    }
    const choice = (label, items, cur, f) => h('div', { class: 'opt' }, h('div', { class: 'sub', text: label }),
      h('div', { class: 'pills' }, items.map(([v, l]) => h('button', { type: 'button', class: 'pill' + (cur === v ? ' on' : ''), onclick: () => f(v) }, l))));
    function applySel(key, v, kinds) {
      const sel = ed.selected;
      if (sel && kinds.includes(sel.Kind)) { ed.push(); sel[key] = v; ed.changed(true); }
    }
    function buildOpts() {
      const sel = ed.selected;
      const kind = T.tool === 'move' && sel ? sel.Kind : T.tool;
      const parts = [];
      if (['pen', 'srect', 'sellipse', 'spoly', 'text'].includes(kind)) parts.push(h('div', { class: 'opt' }, h('div', { class: 'sub', text: '色' }), colorRow()));
      const editing = sel && T.tool === 'move';
      if (kind === 'pen') {
        parts.push(choice('太さ', WEIGHTS, editing ? (sel.Weight || '1') : T.penWeight, (v) => { if (editing) applySel('Weight', v, ['pen']); else T.penWeight = v; buildOpts(); }));
        if (!editing) parts.push(choice('線の形', [['free', '自由'], ['straight', 'まっすぐ']], T.straight ? 'straight' : 'free', (v) => { T.straight = v === 'straight'; buildOpts(); }));
        if (!editing) parts.push(h('p', { class: 'sub', text: T.straight ? 'なぞった始点と終点を、まっすぐな線で結びます' : 'なぞって線を描きます' }));
      }
      const FIG = ['srect', 'sellipse', 'spoly'];
      if (FIG.includes(kind)) {
        parts.push(choice('太さ', WEIGHTS, editing ? (sel.Weight || '1') : T.figWeight, (v) => { if (editing) applySel('Weight', v, FIG); else T.figWeight = v; buildOpts(); }));
        parts.push(choice('外枠', [['solid', '実線'], ['dash', '破線']], (editing ? sel.Dash : T.dash) ? 'dash' : 'solid', (v) => { if (editing) applySel('Dash', v === 'dash', FIG); else T.dash = v === 'dash'; buildOpts(); }));
        // 閉じていないペンの線には塗りがない
        if (!(editing && sel.Kind === 'spoly' && sel.Open)) parts.push(choice('内側', [['fill', '塗る'], ['none', '塗らない']], (editing ? sel.NoFill : T.noFill) ? 'none' : 'fill', (v) => { if (editing) applySel('NoFill', v === 'none', FIG); else T.noFill = v === 'none'; buildOpts(); }));
      }
      if (kind === 'text') {
        parts.push(choice('文字の大きさ', [['XS', '小'], ['S', '中'], ['M', '大']], sel && T.tool === 'move' ? (sel.Size || 'M') : T.size, (v) => { T.size = v; applySel('Size', v, ['text']); buildOpts(); }));
        parts.push(choice('枠', [['none', 'なし'], ['box', '四角'], ['bubble', '吹き出し定番'], ['cute', '吹き出しカワイイ']], sel && T.tool === 'move' ? (sel.Frame || 'box') : T.frame, (v) => { T.frame = v; applySel('Frame', v, ['text']); buildOpts(); }));
        if (sel && T.tool === 'move') parts.push(btn('文字を直す', () => ed.editText(sel)));
      }
      if (T.tool === 'spoly') {
        parts.push(h('p', { class: 'sub', text: 'タップで点を打ちます。最初の点をタップすると囲んだ図形で完成。「完成」を押すと、囲まずに線のまま完成します' }));
        if (ed.polyActive()) parts.push(h('div', { class: 'line' }, btn('完成', () => ed.finishPoly(true), 'primary'), btn('やめる', () => ed.cancelPoly())));
      }
      if (T.tool === 'stamp' || (sel && sel.Kind === 'stamp')) {
        if (T.tool === 'stamp') {
          const grid = h('div', { class: 'stamps' });
          for (const st of IM.L.stamps) {
            const im = h('img', { alt: st.label });
            IM.Img.url('stamps/' + st.name).then((u) => { if (u) im.src = u; });
            grid.appendChild(h('button', { type: 'button', class: 'stamp' + (T.stamp === st.file ? ' on' : ''), 'aria-label': st.label, onclick: () => { T.stamp = st.file; buildOpts(); } }, im));
          }
          parts.push(h('div', { class: 'opt' }, h('div', { class: 'sub', text: 'スタンプ（選んでから地図をタップ）' }), IM.L.stamps.length ? grid : h('p', { class: 'sub', text: 'スタンプがありません（設定・同期で「更新」）' })));
        }
        if (sel && sel.Kind === 'stamp') parts.push(btn('左右反転', () => { ed.push(); sel.Flip = !sel.Flip; ed.changed(true); }));
      }
      if (T.tool === 'move') parts.push(h('p', { class: 'sub', text: sel ? '動かす：ドラッグ。四隅のつまみで大きさ。文字は長押しかダブルタップで直す' : 'タップで選ぶ。何もないところをドラッグすると地図が動きます' }));
      opts.replaceChildren(...parts);
    }

    const visBtn = btn('表示の切り替え', () => {
      const body = GROUP_NAMES.map(([g, l]) => {
        const cb = h('input', { type: 'checkbox', checked: !P.HiddenKinds.includes(g) });
        cb.addEventListener('change', () => { P.HiddenKinds = cb.checked ? P.HiddenKinds.filter((x) => x !== g) : P.HiddenKinds.concat([g]); ed.selected = null; ed.changed(true); });
        return h('label', { class: 'check' }, cb, l);
      });
      const fn = h('input', { type: 'checkbox', checked: P.ShowFacilityNumbers });
      fn.addEventListener('change', () => { P.ShowFacilityNumbers = fn.checked; ed.changed(true); });
      const pn = h('input', { type: 'checkbox', checked: P.ShowPlotNumbers });
      pn.addEventListener('change', () => { P.ShowPlotNumbers = pn.checked; ed.changed(true); });
      let s; s = U.sheet('表示の切り替え（画面とPDFの両方）', [body, h('label', { class: 'check' }, fn, '施設の番号'), h('label', { class: 'check' }, pn, 'プロットの番号')], [btn('閉じる', () => s.close(), 'primary')]);
    });
    const orientBtn = btn('地図の向き', () => {
      const ang = h('input', { type: 'range', min: -180, max: 180, step: 5, value: P.FreeAngle || 0 });
      const lab = h('span', { class: 'sub', text: (P.FreeAngle || 0) + '°' });
      ang.addEventListener('input', () => { P.Orientation = 'Free'; P.FreeAngle = Number(ang.value); lab.textContent = ang.value + '°'; ed.changed(true); });
      const items = [['N', '北が上'], ['E', '東が上'], ['S', '南が上'], ['W', '西が上'], ['Hidden', '方位を出さない']];
      const pills = h('div', { class: 'pills' }, items.map(([v, l]) => {
        const b = h('button', { type: 'button', class: 'pill' + (P.Orientation === v ? ' on' : '') }, l);
        b.addEventListener('click', () => { P.Orientation = v; ed.changed(true); pills.querySelectorAll('.pill').forEach((x) => x.classList.remove('on')); b.classList.add('on'); });
        return b;
      }));
      let s; s = U.sheet('地図の向き', [pills, h('div', { class: 'sub gap', text: '自由な角度' }), h('div', { class: 'line' }, ang, lab)], [btn('閉じる', () => s.close(), 'primary')]);
    });
    const skip = h('button', { type: 'button', class: 'btn' + (P.SkipArea ? ' amber' : ''), onclick: () => { P.SkipArea = !P.SkipArea; App.touch(); App.render(); } }, P.SkipArea ? 'スキップ中（戻す）' : '範囲選びをスキップ');
    const view = h('div', { class: 'area-body' },
      h('div', { class: 'tool-col' }, toolsBox, opts),
      h('div', { class: 'map-col' },
        h('div', { class: 'line wrap' }, btn('写真・ファイルから入れる', () => pickImage(ed)), btn('貼り付け', () => pasteImage(ed)),
          h('span', { class: 'sep' }), visBtn, orientBtn, btn('全体を表示', () => ed.zoomFit()), h('span', { class: 'grow' }), skip, btn('施設選びへ →', () => App.go('facility'), 'primary')),
        ed.el));
    refresh();
    ed.load();
    return h('div', { class: 'screen' }, Screens.topbar('② 範囲選び（スキップ可）', 'Apple Pencilでも指でも描けます。2本指で拡大・移動'), view);
  };

  // ---------- ③ 施設選び ----------
  Screens.facility = function () {
    const rec = App.rec, P = rec.data;
    const side = h('div', { class: 'fac-side' });
    let ed;
    const build = () => side.replaceChildren(listCard(false), listCard(true));
    ed = new Editor(rec, 'facility', build);
    App.cleanup = () => ed.dispose();

    function listCard(plot) {
      const list = plot ? P.Plots : P.Facilities;
      const rows = list.map((f, i) => {
        const num = h('span', { class: 'fnum' + (plot ? ' plot' : ''), text: String(i + 1) });
        const name = h('input', { class: 'input', type: 'text', maxlength: 200, placeholder: '施設名', 'aria-label': '施設名 ' + (i + 1) });
        name.value = f.Name;
        name.addEventListener('input', () => { f.Name = name.value; App.touch(); });
        const kind = h('select', { class: 'input', 'aria-label': '種別' }, h('option', { value: '', text: '種別' }), KINDS.map((k) => h('option', { value: k, text: k })));
        if (f.Kind && !KINDS.includes(f.Kind)) kind.appendChild(h('option', { value: f.Kind, text: f.Kind }));
        kind.value = f.Kind || '';
        kind.addEventListener('change', () => { f.Kind = kind.value; App.touch(); });
        const placed = f.PinX != null;
        return h('div', { class: 'frow' },
          h('div', { class: 'line' }, num, name, kind),
          h('div', { class: 'line' },
            h('button', { type: 'button', class: 'btn small' + (ed.placing && ed.placing.plot === plot && ed.placing.index === i ? ' primary' : ''), onclick: () => { ed.placing = { plot, index: i }; ed.draw(); build(); } }, placed ? '置き直す' : '地図に置く'),
            placed ? h('button', { type: 'button', class: 'btn small', onclick: () => { ed.push(); f.PinX = null; f.PinY = null; ed.changed(); } }, '外す') : null,
            h('button', { type: 'button', class: 'btn small', disabled: i === 0, onclick: () => { list.splice(i - 1, 0, list.splice(i, 1)[0]); ed.changed(); } }, '↑'),
            h('button', { type: 'button', class: 'btn small', disabled: i === list.length - 1, onclick: () => { list.splice(i + 1, 0, list.splice(i, 1)[0]); ed.changed(); } }, '↓'),
            h('button', { type: 'button', class: 'btn small', onclick: async () => {
              const t = await U.prompt('参考URL・メモ', f.Note, { multiline: true, max: 2000, help: 'URLは記録するだけで、アプリから開きません' });
              if (t != null) { f.Note = t; App.touch(); build(); }
            } }, f.Note ? 'メモあり' : 'メモ'),
            h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
              if (!(await U.confirm('「' + (f.Name || (i + 1) + '番') + '」を削除しますか？', '削除する'))) return;
              ed.push(); list.splice(i, 1); ed.placing = null; ed.changed();
            } }, '削除')));
      });
      return h('div', { class: 'card' },
        h('div', { class: 'line' }, h('b', { class: 'grow', text: (plot ? 'プロット' : 'イラストで描く施設') + '（' + list.length + '／' + FAC_MAX + '）' }),
          h('button', { type: 'button', class: 'btn small', disabled: list.length >= FAC_MAX, onclick: () => { list.push({ Name: '', Kind: '', Priority: '中', Note: '', PinX: null, PinY: null }); ed.changed(); } }, '＋追加')),
        plot ? h('p', { class: 'sub', text: 'イラストでは描かず、●と施設名を表記するもの（地図では黒丸に白抜き数字）' }) : null,
        rows);
    }
    const skip = h('button', { type: 'button', class: 'btn' + (P.SkipFacility ? ' amber' : ''), onclick: () => { P.SkipFacility = !P.SkipFacility; App.touch(); App.render(); } }, P.SkipFacility ? 'スキップ中（戻す）' : '施設選びをスキップ');
    build();
    ed.load();
    return h('div', { class: 'screen' }, Screens.topbar('③ 施設選び（スキップ可）', '「地図に置く」を押してから地図をタップ。置いた番号はドラッグで動かせます。2本指で拡大'),
      h('div', { class: 'area-body' },
        h('div', { class: 'map-col' }, h('div', { class: 'line wrap' }, btn('全体を表示', () => ed.zoomFit()), btn('取消', () => ed.undo()), btn('やり直し', () => ed.redo()), h('span', { class: 'grow' }), skip, btn('出力へ →', () => App.go('output'), 'primary')), ed.el),
        side));
  };
})(window.IM);
