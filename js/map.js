/*
 * 範囲図（地図画像＋描き込み＋施設番号＋プロット＋方位）を canvas に描く。画面とPDFの両方で使う。
 * 大きさ・色の決まりは PC版の MapView.cs と同じ（線の太さなどの基準 U = 画像の長辺 ÷ 400）。
 */
'use strict';
(function (IM) {
  const M = {};
  IM.M = M;

  M.Palette = ['#C2410C', '#1F5F8B', '#2E7D32', '#E07B1F', '#6A4BC4', '#D6457A'];
  M.PaletteNames = ['赤', '青', '緑', 'オレンジ', '紫', 'ピンク'];
  const RED = '#C2410C', BLUE = '#1F5F8B', INK = '#1E2329', LINE = '#C9CED5', SUB = '#5B6470';
  M.FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic",sans-serif';

  M.unit = (W, H) => Math.max(W, H) / 400;
  M.group = (k) => (k === 'srect' || k === 'sellipse' || k === 'spoly' ? 'shape' : k);
  // 文字の大きさ：XS 小 / S 中 / M 大（v1.0 までの L・XL もそのまま表示する）
  M.textFactor = (s) => (s === 'XS' ? 5.5 : s === 'S' ? 7 : s === 'L' ? 12 : s === 'XL' ? 16 : 9);
  M.resizable = (s) => !!s && (s.Kind === 'rect' || s.Kind === 'srect' || s.Kind === 'sellipse' || s.Kind === 'stamp');
  M.hasTail = (s) => !!s && s.Kind === 'text' && (s.Frame === 'bubble' || s.Frame === 'cute');
  M.numSize = (U) => U * 16.5;
  M.plotSize = (U) => U * 16.5 * 0.8;

  function rgba(hex, a) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '') || /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(M.Palette[0]);
    return 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + a + ')';
  }
  const colorOf = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : M.Palette[0]);

  M.rectOf = function (p) {
    const x = Math.min(p[0], p[2]), y = Math.min(p[1], p[3]);
    return { x, y, w: Math.abs(p[2] - p[0]), h: Math.abs(p[3] - p[1]) };
  };
  function ptsBounds(p) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
    return a > c ? null : { x: a, y: b, w: c - a, h: d - b };
  }
  M.corners = (r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
  M.tailOf = function (s, body) {
    if (s.TailX != null && s.TailY != null) return [s.TailX, s.TailY];
    return [body.x + body.w * 0.25, body.y + body.h + body.h * 0.8];
  };

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ellipse(ctx, x, y, w, h) {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.01, w / 2), Math.max(0.01, h / 2), 0, 0, Math.PI * 2);
  }

  /** 文字の大きさ（改行を含む） */
  function measure(ctx, text, fs) {
    ctx.font = 'bold ' + fs + 'px ' + M.FONT;
    const lines = String(text || '').split('\n');
    let w = 0;
    for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    const lh = fs * 1.33;
    return { w, h: lh * lines.length, lines, lh };
  }

  /** 文字の描き込みの大きさだけを求める（描かない） */
  M.textBody = function (ctx, s, U) {
    const fs = U * M.textFactor(s.Size);
    const m = measure(ctx, s.Text, fs);
    const tw = Math.max(fs, m.w), th = Math.max(fs, m.h);
    const frame = s.Frame || 'box';
    let bw, bh;
    if (frame === 'none') { bw = tw + fs * 0.2; bh = th + fs * 0.1; }
    else if (frame === 'cute') { bw = tw * 1.35 + fs * 1.6; bh = th * 1.35 + fs * 1.0; }
    else if (frame === 'bubble') { bw = tw + fs * 1.4; bh = th + fs * 0.9; }
    else { bw = tw + fs * 0.9; bh = th + fs * 0.5; }
    return { x: s.Points[0], y: s.Points[1], w: bw, h: bh, fs, m, tw, th, frame };
  };

  function drawText(ctx, s, U) {
    if (s.Points.length < 2) return null;
    const b = M.textBody(ctx, s, U);
    const { x, y, w: bw, h: bh, fs, frame } = b;
    const t = Math.max(U * 0.6, fs * 0.08);
    const line = colorOf(s.Color);
    ctx.lineJoin = 'round';
    if (frame === 'box') {
      roundRect(ctx, x, y, bw, bh, U * 2);
      ctx.fillStyle = '#FFFFFF'; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = t; ctx.stroke();
    } else if (frame === 'bubble') {
      const tip = M.tailOf(s, b);
      const cx = x + bw / 2, cy = y + bh / 2;
      const dx = tip[0] - cx, dy = tip[1] - cy, len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len, ny = dx / len, half = Math.min(bw, bh) * 0.2;
      const rr = Math.min(bh / 2, U * 6);
      for (let layer = 0; layer < 2; layer++) {
        ctx.fillStyle = layer === 0 ? line : '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(cx + nx * half, cy + ny * half);
        ctx.lineTo(cx - nx * half, cy - ny * half);
        ctx.lineTo(tip[0], tip[1]);
        ctx.closePath();
        if (layer === 0) { ctx.strokeStyle = line; ctx.lineWidth = t * 2; ctx.stroke(); }
        ctx.fill();
        roundRect(ctx, x, y, bw, bh, rr);
        if (layer === 0) { ctx.lineWidth = t * 2; ctx.stroke(); }
        ctx.fill();
      }
    } else if (frame === 'cute') {
      const tip = M.tailOf(s, b);
      const cx = x + bw / 2, cy = y + bh / 2, a = bw / 2, bb = bh / 2;
      const dx = tip[0] - cx, dy = tip[1] - cy, len = Math.max(1, Math.hypot(dx, dy));
      const cos = dx / len, sin = dy / len;
      const r = a * bb / Math.sqrt(Math.pow(bb * cos, 2) + Math.pow(a * sin, 2));
      const ex = cx + cos * r, ey = cy + sin * r;
      const r1 = bh * 0.13, r2 = bh * 0.08;
      const p1x = ex + (tip[0] - ex) * 0.45, p1y = ey + (tip[1] - ey) * 0.45;
      ctx.lineWidth = t; ctx.strokeStyle = line; ctx.fillStyle = '#FFFFFF';
      for (const [ox, oy, rad] of [[p1x, p1y, r1], [tip[0], tip[1], r2]]) {
        ctx.beginPath(); ctx.arc(ox, oy, Math.max(0.01, rad), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ellipse(ctx, x, y, bw, bh); ctx.fill(); ctx.stroke();
    }
    // 文字（中央ぞろえ）
    ctx.font = 'bold ' + fs + 'px ' + M.FONT;
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const top = y + (bh - b.th) / 2;
    b.m.lines.forEach((l, i) => ctx.fillText(l, x + bw / 2, top + b.m.lh * (i + 0.5)));
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
    return { x, y, w: bw, h: bh };
  }

  /** 手書きの線の太さ（細＝v1.0 までの太さ） */
  M.penWidth = (s, U) => U * (s.Weight === '2' ? 2.2 : s.Weight === '3' ? 3.2 : 1.4);
  /** 図形の外枠の太さ（細＝v1.0 までの「細い」）。太さ未指定は v1.0 までの見た目 */
  M.figureWidth = (s, U) => (s.Weight === '1' ? U : s.Weight === '2' ? U * 1.6 : s.Weight === '3' ? U * 2.4 : s.Outline === 'thinner' ? U * 0.5 : U);

  function drawFigure(ctx, s, U) {
    const p = s.Points;
    if (p.length < 4) return null;
    const col = colorOf(s.Color);
    const t = M.figureWidth(s, U);
    const open = s.Kind === 'spoly' && s.Open;
    ctx.lineWidth = t;
    ctx.strokeStyle = col;
    ctx.fillStyle = rgba(col, 0.2);
    ctx.lineJoin = 'round';
    if (open) ctx.lineCap = 'round';
    // 破線は線の太さの倍数（PC版と同じ比率）
    if (s.Dash) ctx.setLineDash([t * 4, t * 2.5]);
    let r;
    if (s.Kind === 'spoly') {
      ctx.beginPath();
      for (let i = 0; i + 1 < p.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, p[i], p[i + 1]);
      if (!open) ctx.closePath();
      r = ptsBounds(p);
    } else {
      r = M.rectOf(p);
      if (s.Kind === 'sellipse') ellipse(ctx, r.x, r.y, r.w, r.h);
      else roundRect(ctx, r.x, r.y, r.w, r.h, U);
    }
    // 閉じていないペンの線と「塗らない」は塗りなし
    if (!open && !s.NoFill) ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
    return r;
  }

  function drawStamp(ctx, s, U, stamps) {
    const p = s.Points;
    if (p.length < 2 || !(s.W > 0) || !(s.H > 0)) return null;
    const im = stamps ? stamps.get(s.Stamp) : null;
    if (im) {
      ctx.save();
      if (s.Flip) { ctx.translate(p[0] + s.W, p[1]); ctx.scale(-1, 1); ctx.drawImage(im, 0, 0, s.W, s.H); }
      else ctx.drawImage(im, p[0], p[1], s.W, s.H);
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(136,136,136,0.24)';
      ctx.fillRect(p[0], p[1], s.W, s.H);
      ctx.strokeStyle = SUB; ctx.lineWidth = U * 0.5;
      ctx.strokeRect(p[0], p[1], s.W, s.H);
      const fs = Math.max(U * 4, s.H * 0.1);
      ctx.font = fs + 'px ' + M.FONT; ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('画像が', p[0] + s.W / 2, p[1] + s.H / 2 - fs * 0.6);
      ctx.fillText('見つかりません', p[0] + s.W / 2, p[1] + s.H / 2 + fs * 0.6);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
    return { x: p[0], y: p[1], w: s.W, h: s.H };
  }

  function drawShape(ctx, s, U, stamps) {
    const p = s.Points;
    switch (s.Kind) {
      case 'rect': {
        if (p.length < 4) return null;
        const r = M.rectOf(p);
        ctx.fillStyle = 'rgba(194,65,12,' + (18 / 255) + ')';
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = RED; ctx.lineWidth = U * 1.6;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        return r;
      }
      case 'pin': {
        if (p.length < 2) return null;
        const d = U * 14;
        ctx.beginPath(); ctx.arc(p[0], p[1], d / 2, 0, Math.PI * 2);
        ctx.fillStyle = RED; ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = U * 1.2; ctx.stroke();
        ctx.font = 'bold ' + (d * 0.3) + 'px ' + M.FONT; ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('物件', p[0], p[1]);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
        return { x: p[0] - d / 2, y: p[1] - d / 2, w: d, h: d };
      }
      case 'arrow': {
        if (p.length < 4) return null;
        const [x1, y1, x2, y2] = p;
        ctx.strokeStyle = RED; ctx.lineWidth = U * 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.lineCap = 'butt';
        const ang = Math.atan2(y2 - y1, x2 - x1), len = U * 8;
        ctx.fillStyle = RED;
        ctx.beginPath(); ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45));
        ctx.lineTo(x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45));
        ctx.closePath(); ctx.fill();
        return ptsBounds(p);
      }
      case 'pen': {
        if (p.length < 4) return null;
        ctx.strokeStyle = colorOf(s.Color); ctx.lineWidth = M.penWidth(s, U); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i + 1 < p.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, p[i], p[i + 1]);
        ctx.stroke();
        ctx.lineCap = 'butt';
        return ptsBounds(p);
      }
      case 'srect': case 'sellipse': case 'spoly': return drawFigure(ctx, s, U);
      case 'text': return drawText(ctx, s, U);
      case 'stamp': return drawStamp(ctx, s, U, stamps);
    }
    return null;
  }

  function drawCircleNum(ctx, n, x, y, d, fill, stroke, k) {
    ctx.beginPath(); ctx.arc(x, y, d / 2, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = stroke; ctx.stroke();
    ctx.font = 'bold ' + (d * k) + 'px ' + M.FONT; ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), x, y + d * 0.02);
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }

  function drawCompass(ctx, P, W, U) {
    if (P.Orientation === 'Hidden') return;
    const deg = { E: -90, S: 180, W: 90, Free: P.FreeAngle || 0 }[P.Orientation] || 0;
    const d = U * 26, x = W - d - U * 6, y = U * 6;
    ctx.beginPath(); ctx.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.strokeStyle = LINE; ctx.lineWidth = U * 0.8; ctx.stroke();
    ctx.save();
    ctx.translate(x + d / 2, y + d / 2);
    ctx.rotate(deg * Math.PI / 180);
    ctx.translate(-d / 2, -d / 2);
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(d / 2, d * 0.14); ctx.lineTo(d * 0.62, d * 0.55); ctx.lineTo(d / 2, d * 0.48); ctx.lineTo(d * 0.38, d * 0.55); ctx.closePath(); ctx.fill();
    ctx.font = 'bold ' + (d * 0.22) + 'px ' + M.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('N', d / 2, d - d * 0.1);
    ctx.restore();
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }

  /**
   * 範囲図を描く。ctx は「1 = 画像の1ピクセル」になるように変換しておく。
   * opts: { img, W, H, stamps(Map), selected(Shape), poly({pts,color}), drawing(Shape) }
   * 戻り値：描き込み → 範囲（当たり判定用）
   */
  M.draw = function (ctx, P, opts) {
    const W = opts.W, H = opts.H, U = M.unit(W, H);
    const bounds = new Map();
    if (opts.img) ctx.drawImage(opts.img, 0, 0, W, H);
    else {
      ctx.fillStyle = '#ECEEF1'; ctx.fillRect(0, 0, W, H);
      ctx.font = (W / 30) + 'px ' + M.FONT; ctx.fillStyle = SUB; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('地図の画像を入れてください', W / 2, H / 2 - W / 50);
      ctx.fillText('（写真から・ファイルから・貼り付け）', W / 2, H / 2 + W / 50);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
    const hidden = new Set(P.HiddenKinds || []);
    const visible = (s) => !hidden.has(M.group(s.Kind));
    // 範囲の枠は、いつ描いても一番後ろ
    for (const s of P.Shapes) if (s.Kind === 'rect' && visible(s)) { const r = drawShape(ctx, s, U, opts.stamps); if (r) bounds.set(s, r); }
    for (const s of P.Shapes) if (s.Kind !== 'rect' && visible(s)) { const r = drawShape(ctx, s, U, opts.stamps); if (r) bounds.set(s, r); }
    if (P.ShowPlotNumbers) P.Plots.forEach((f, i) => { if (f.PinX != null && f.PinY != null) drawCircleNum(ctx, i + 1, f.PinX, f.PinY, M.plotSize(U), '#111111', U * 1.2, 0.58); });
    if (P.ShowFacilityNumbers) P.Facilities.forEach((f, i) => { if (f.PinX != null && f.PinY != null) drawCircleNum(ctx, i + 1, f.PinX, f.PinY, M.numSize(U), BLUE, U * 1.5, 0.55); });
    drawCompass(ctx, P, W, U);
    if (opts.selected && bounds.has(opts.selected)) drawSelection(ctx, opts.selected, bounds.get(opts.selected), U, opts.handle || U * 5);
    if (opts.poly && opts.poly.pts.length >= 2) {
      const p = opts.poly.pts, col = colorOf(opts.poly.color);
      ctx.setLineDash([U * 3, U * 2]); ctx.strokeStyle = col; ctx.lineWidth = U; ctx.fillStyle = rgba(col, 0.13);
      ctx.beginPath();
      for (let i = 0; i + 1 < p.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, p[i], p[i + 1]);
      ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p[0], p[1], U * 3, 0, Math.PI * 2); ctx.fill();
    }
    return bounds;
  };

  function drawSelection(ctx, s, r, U, hs) {
    ctx.setLineDash([U * 2.4, U * 1.8]);
    ctx.strokeStyle = BLUE; ctx.lineWidth = U * 0.6;
    ctx.strokeRect(r.x - U * 2, r.y - U * 2, r.w + U * 4, r.h + U * 4);
    ctx.setLineDash([]);
    const handle = (x, y) => { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x - hs / 2, y - hs / 2, hs, hs); ctx.strokeRect(x - hs / 2, y - hs / 2, hs, hs); };
    if (M.resizable(s)) for (const c of M.corners(r)) handle(c[0], c[1]);
    if (M.hasTail(s)) { const t = M.tailOf(s, r); handle(t[0], t[1]); }
  }

  // ---------- 当たり判定 ----------
  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
    let t = len < 1e-9 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  /** その位置にある描き込み（小さいものを優先、範囲の枠は最後） */
  M.hitShape = function (P, bounds, x, y, tol) {
    let best = null, bestArea = Infinity;
    for (let i = P.Shapes.length - 1; i >= 0; i--) {
      const s = P.Shapes[i], r = bounds.get(s);
      if (!r) continue;
      let hit = false;
      if (s.Kind === 'arrow' || s.Kind === 'pen' || (s.Kind === 'spoly' && s.Open)) {
        const p = s.Points;
        for (let k = 0; k + 3 < p.length; k += 2) if (segDist(x, y, p[k], p[k + 1], p[k + 2], p[k + 3]) <= tol) { hit = true; break; }
      } else hit = x >= r.x - tol && x <= r.x + r.w + tol && y >= r.y - tol && y <= r.y + r.h + tol;
      if (!hit) continue;
      let area = Math.max(1, r.w * r.h);
      if (s.Kind === 'rect') area *= 1000;
      if (area < bestArea) { best = s; bestArea = area; }
    }
    return best;
  };

  /** 選んでいるもののつまみ：0〜3 四隅、4 しっぽ。なければ -1 */
  M.hitHandle = function (s, bounds, x, y, tol) {
    const r = s ? bounds.get(s) : null;
    if (!r) return -1;
    if (M.hasTail(s)) { const t = M.tailOf(s, r); if (Math.hypot(x - t[0], y - t[1]) <= tol) return 4; }
    if (M.resizable(s)) {
      const cs = M.corners(r);
      for (let i = 0; i < 4; i++) if (Math.hypot(x - cs[i][0], y - cs[i][1]) <= tol) return i;
    }
    return -1;
  };

  /** 施設番号・プロットの当たり判定。{ plot, index } か null */
  M.hitPin = function (P, U, x, y, extra) {
    if (P.ShowFacilityNumbers) {
      const r = M.numSize(U) / 2 + extra;
      for (let i = P.Facilities.length - 1; i >= 0; i--) {
        const f = P.Facilities[i];
        if (f.PinX != null && f.PinY != null && Math.hypot(x - f.PinX, y - f.PinY) <= r) return { plot: false, index: i };
      }
    }
    if (P.ShowPlotNumbers) {
      const r = M.plotSize(U) / 2 + extra;
      for (let i = P.Plots.length - 1; i >= 0; i--) {
        const f = P.Plots[i];
        if (f.PinX != null && f.PinY != null && Math.hypot(x - f.PinX, y - f.PinY) <= r) return { plot: true, index: i };
      }
    }
    return null;
  };

  /** つまみで大きさ・しっぽを変える（四隅は向かいの角を固定。スタンプは縦横比を保つ） */
  M.resize = function (s, r, handle, x, y, U) {
    if (handle === 4) { s.TailX = x; s.TailY = y; return; }
    const opp = M.corners(r)[(handle + 2) % 4];
    const min = U * 4;
    if (s.Kind === 'stamp') {
      const aspect = s.H / Math.max(1e-6, s.W);
      const w = Math.max(min, Math.abs(x - opp[0])), h = w * aspect;
      s.Points = [x >= opp[0] ? opp[0] : opp[0] - w, y >= opp[1] ? opp[1] : opp[1] - h];
      s.W = w; s.H = h;
    } else {
      const nx = Math.abs(x - opp[0]) < min ? opp[0] + (x >= opp[0] ? min : -min) : x;
      const ny = Math.abs(y - opp[1]) < min ? opp[1] + (y >= opp[1] ? min : -min) : y;
      s.Points = [opp[0], opp[1], nx, ny];
    }
  };
})(window.IM);
