/*
 * 確認シート（A4横2枚）・チェック一覧をcanvasに描いて、PDFにまとめる。
 * レイアウトは PC版の Report.cs と同じ（96dpiで 1123×794 の紙に描き、2倍の細かさで画像にする）。
 * PDFは外部の部品を使わない最小限のもの（1ページ＝画像1枚。文字はPDF上で選べない）。
 */
'use strict';
(function (IM) {
  const R = {};
  IM.R = R;
  const PW = 1123, PH = 794, SCALE = 2;
  const INK = '#1E2329', SUB = '#5B6470', LINESOFT = '#DDE1E6', BLUE = '#1F5F8B';
  const F = () => IM.M.FONT;
  R.PW = PW; R.PH = PH;
  R.Notice = 'トーン＆マナーおよびイラストで描く施設は、ご確認・確定後の変更をお受けできません。あらかじめご了承ください。';
  // お客さまに伝える一文（赤の太字）
  const MSG_RED = '#D40000';
  R.Msg1 = 'このトーン＆マナーで、イラストマップを制作します。';
  R.Msg2Area = '赤枠内の範囲でイラストマップを制作します。';
  R.Msg2Fac = '下記をイラスト化します。';
  R.LikeOptions = ['色味', 'タッチ', '人物', '文字・ラベル', '全体の雰囲気'];

  function font(size, bold) { return (bold ? 'bold ' : '') + size + 'px ' + F(); }

  /** 幅に収まるように折り返す（日本語は1文字ずつ） */
  function wrap(ctx, text, maxW) {
    const out = [];
    for (const para of String(text || '').split('\n')) {
      let line = '';
      for (const ch of Array.from(para)) {
        if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; }
        else line += ch;
      }
      out.push(line);
    }
    return out;
  }

  /** 文字を書く。戻り値は書いたあとの y（次の行の上端） */
  function text(ctx, s, x, y, size, opts) {
    opts = opts || {};
    ctx.font = font(size, opts.bold);
    ctx.fillStyle = opts.color || INK;
    ctx.textBaseline = 'top';
    const lh = size * 1.33;
    const lines = opts.maxW ? wrap(ctx, s, opts.maxW) : String(s || '').split('\n');
    let shown = lines;
    if (opts.maxH) shown = lines.slice(0, Math.max(1, Math.floor(opts.maxH / lh)));
    shown.forEach((l, i) => {
      if (opts.align === 'right') { ctx.textAlign = 'right'; ctx.fillText(l, x, y + i * lh); ctx.textAlign = 'start'; }
      else ctx.fillText(l, x, y + i * lh);
    });
    ctx.textBaseline = 'alphabetic';
    return y + shown.length * lh;
  }
  function textHeight(ctx, s, size, maxW, bold) {
    ctx.font = font(size, bold);
    return wrap(ctx, s, maxW).length * size * 1.33;
  }

  /** 紙を用意して、見出し部分を描く。戻り値 { ctx, canvas, top } */
  function frame(P, section, pageLabel) {
    const c = document.createElement('canvas');
    c.width = PW * SCALE; c.height = PH * SCALE;
    const ctx = c.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, PW, PH);
    let y = 32;
    y = text(ctx, 'イラストマップ確認シート', 44, y, 12, { color: SUB });
    ctx.font = font(22, true);
    const title = P.Name + '　' + section;
    y = text(ctx, title, 44, y, 22, { bold: true, maxW: PW - 88 - 220 });
    text(ctx, '作成日 ' + IM.U.ymdDot() + '　' + pageLabel, PW - 44, y - 12 * 1.33, 12, { color: SUB, align: 'right' });
    y += 14;
    ctx.fillStyle = INK; ctx.fillRect(44, y, PW - 88, 2);
    return { canvas: c, ctx, top: y + 2 + 16 };
  }

  function picture(ctx, img, x, y, w, h) {
    ctx.fillStyle = '#FAFAFB'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = LINESOFT; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (!img) return;
    const iw = w - 10, ih = h - 10;
    const k = Math.min(iw / img.naturalWidth, ih / img.naturalHeight);
    const dw = img.naturalWidth * k, dh = img.naturalHeight * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x + 5 + (iw - dw) / 2, y + 5 + (ih - dh) / 2, dw, dh);
  }

  const BOTTOM = PH - 32;

  // ---------- 1枚目（決定のサンプル） ----------
  R.page1 = async function (P) {
    const { canvas, ctx, top } = frame(P, 'トンマナ', '1/2');
    const s = P.Decided ? IM.L.byId.get(P.Decided) : null;
    if (!s) { text(ctx, '決定したサンプルはまだありません。', 44, top, 16, { color: SUB }); return canvas; }
    const W = PW - 88, colL = (W - 18) * 2.4 / 3.4, colR = W - 18 - colL;
    const img = await IM.Img.get('samples/' + s.Id + '.jpg', 8) || await IM.Img.get('thumbs/' + s.Id + '.jpg');
    picture(ctx, img, 44, top, colL, BOTTOM - top);

    const x = 44 + colL + 18;
    let y = top;
    ctx.font = font(12, true);
    const bw = ctx.measureText('決定したトンマナ').width + 24;
    ctx.fillStyle = BLUE;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, bw, 23, 10) : ctx.rect(x, y, bw, 23); ctx.fill();
    text(ctx, '決定したトンマナ', x + 12, y + 4, 12, { bold: true, color: '#FFFFFF' });
    y += 23 + 10;
    // 決定したトンマナ（12）より大きく、1行に収まる大きさ（最大20。幅が足りなければ縮める）
    ctx.font = font(20, true);
    const m1 = Math.min(20, 20 * colR / Math.max(1, ctx.measureText(R.Msg1).width));
    y = text(ctx, R.Msg1, x, y, m1, { bold: true, color: MSG_RED }) + 6;
    y = text(ctx, s.Id, x, y, 26, { bold: true });
    y = text(ctx, '元ファイル：' + (s.FileName || ''), x, y, 11, { color: SUB, maxW: colR });

    // 下から：確認欄 → 注意書き
    const boxTop = BOTTOM - 44;
    const nh = textHeight(ctx, R.Notice, 10.5, colR, true);
    const noticeTop = boxTop - 10 - nh;
    if (P.Memo1 && P.Memo1.trim()) {
      y = text(ctx, '打合せメモ', x, y + 14, 12, { color: SUB }) + 2;
      text(ctx, P.Memo1.trim(), x, y, 12, { maxW: colR, maxH: Math.min(300, noticeTop - 10 - y) });
    }
    text(ctx, R.Notice, x, noticeTop, 10.5, { bold: true, maxW: colR });
    ctx.strokeStyle = INK; ctx.lineWidth = 1;
    const half = colR / 2;
    ctx.strokeRect(x + 0.5, boxTop + 0.5, half, 43);
    ctx.strokeRect(x + half + 0.5, boxTop + 0.5, colR - half - 1, 43);
    text(ctx, '確認日', x + 8, boxTop + 4, 9, { color: SUB });
    text(ctx, P.ConfirmDate || '', x + 8, boxTop + 18, 12, { bold: true, maxW: half - 16, maxH: 18 });
    text(ctx, '確認者', x + half + 8, boxTop + 4, 9, { color: SUB });
    text(ctx, P.ConfirmBy || '', x + half + 8, boxTop + 18, 12, { bold: true, maxW: half - 16, maxH: 18 });
    return canvas;
  };

  // ---------- 2枚目（範囲・施設・プロット） ----------
  R.mapAssets = async function (rec) {
    const area = rec.data.AreaImage ? await IM.Img.get('area/' + rec.folder, 4) : null;
    const stamps = new Map();
    for (const st of IM.L.stamps) {
      const im = await IM.Img.get('stamps/' + st.name, 64);
      if (im) { stamps.set(st.file, im); stamps.set(st.name, im); }
    }
    return { area, stamps };
  };

  R.page2 = async function (rec) {
    const P = rec.data;
    const named = (l) => l.some((f) => f.Name && f.Name.trim());
    const showArea = !P.SkipArea && !!P.AreaImage;
    const showFac = !P.SkipFacility && (named(P.Facilities) || named(P.Plots));
    const section = showArea && showFac ? '範囲・施設' : showArea ? '範囲' : showFac ? '施設' : '範囲・施設';
    const { canvas, ctx, top } = frame(P, section, '2/2');
    const W = PW - 88;
    let rx = 44, rw = W;
    if (showArea) {
      const lw = (W - 18) * 1.35 / 2.35;
      rx = 44 + lw + 18; rw = W - 18 - lw;
      const y0 = headMsg(ctx, '制作範囲', R.Msg2Area, 44, top, lw, 14) + 6;
      const a = await R.mapAssets(rec);
      const iw = a.area ? a.area.naturalWidth : 1200, ih = a.area ? a.area.naturalHeight : 800;
      const boxW = lw, boxH = BOTTOM - y0;
      const k = Math.min(boxW / iw, boxH / ih);
      const dw = iw * k, dh = ih * k;
      ctx.save();
      ctx.translate(44, y0);
      ctx.beginPath(); ctx.rect(0, 0, dw, dh); ctx.clip();
      ctx.scale(k, k);
      IM.M.draw(ctx, P, { img: a.area, W: iw, H: ih, stamps: a.stamps });
      ctx.restore();
      ctx.strokeStyle = LINESOFT; ctx.lineWidth = 1; ctx.strokeRect(44.5, y0 + 0.5, dw - 1, dh - 1);
    }
    let y = top;
    if (showFac) {
      if (named(P.Facilities)) y = pinList(ctx, rx, y, rw, 'イラストで描く施設', P.Facilities, false, P.ShowFacilityNumbers);
      if (named(P.Plots)) y = pinList(ctx, rx, y + 12, rw, 'プロット（イラストでは描かず、●と施設名を表記）', P.Plots, true, P.ShowPlotNumbers);
    }
    if (!showArea && !showFac) text(ctx, '範囲選び・施設選びは今回スキップしました。', rx, y, 13, { color: SUB });
    return canvas;
  };

  /** 見出しと、その横に赤太字の一文（同じ大きさ。入りきらなければ一文を次の行へ）。戻り値は次の行の上端 */
  function headMsg(ctx, head, msg, x, y, w, size) {
    ctx.font = font(size, true);
    const hw = ctx.measureText(head).width + 12, mw = ctx.measureText(msg).width;
    const end = text(ctx, head, x, y, size, { bold: true });
    if (hw + mw <= w) { text(ctx, msg, x + hw, y, size, { bold: true, color: MSG_RED }); return end; }
    return text(ctx, msg, x, end, size, { bold: true, color: MSG_RED, maxW: w });
  }

  function pinList(ctx, x, y, w, title, items, plot, showNumbers) {
    const count = items.filter((f) => f.Name && f.Name.trim()).length;
    y = plot ? text(ctx, title + '（' + count + '件）', x, y, 12, { bold: true, maxW: w })
      : headMsg(ctx, title + '（' + count + '件）', R.Msg2Fac, x, y, w, 14);
    const d = plot ? 16.5 : 33, col = plot ? 24 : 42;
    items.forEach((f, i) => {
      if (!f.Name || !f.Name.trim() || y > BOTTOM - 20) return;
      y += plot ? 3 : 6;
      const rowTop = y;
      if (showNumbers) {
        ctx.fillStyle = plot ? '#111111' : BLUE;
        ctx.beginPath(); ctx.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); ctx.fill();
        ctx.font = font(d * 0.5, true); ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x + d / 2, y + d / 2 + 0.5);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      } else text(ctx, plot ? '●' : '・', x, y, plot ? 9 : 13);
      ctx.font = font(plot ? 9 : 11);
      const kindW = f.Kind ? ctx.measureText(f.Kind).width + 8 : 0;
      let ny = text(ctx, f.Name, x + col, y, plot ? 10 : 13, { bold: true, maxW: w - col - kindW });
      if (f.Note && f.Note.trim()) ny = text(ctx, f.Note, x + col, ny, plot ? 8 : 10, { color: SUB, maxW: w - col - kindW, maxH: 60 });
      if (f.Kind) text(ctx, f.Kind, x + w, y, plot ? 9 : 11, { color: SUB, align: 'right' });
      y = Math.max(ny, showNumbers ? rowTop + d : ny) + (plot ? 3 : 5);
      ctx.fillStyle = LINESOFT; ctx.fillRect(x, y, w, 1);
      y += 1;
    });
    return y;
  }

  // ---------- チェック一覧（1ページに1枚／4枚） ----------
  R.checkPages = async function (P, list, per) {
    const pages = [];
    const total = Math.ceil(list.length / per);
    const mark = (id) => ({ A: '◎', B: '△', C: '×' }[P.Ratings[id]] || '');
    for (let pg = 0; pg < total; pg++) {
      const { canvas, ctx, top } = frame(P, 'チェック一覧', (pg + 1) + '/' + total);
      const items = list.slice(pg * per, pg * per + per);
      const cols = per === 1 ? 1 : 2, rows = per === 1 ? 1 : 2;
      const cw = (PW - 88) / cols, ch = (BOTTOM - top) / rows;
      for (let i = 0; i < items.length; i++) {
        const s = items[i];
        const m = per === 1 ? 0 : 8;
        const x = 44 + (i % cols) * cw + m, y = top + Math.floor(i / cols) * ch + m, w = cw - m * 2, hh = ch - m * 2;
        const capSize = per === 1 ? 16 : 13;
        text(ctx, s.Id + '　' + mark(s.Id) + (P.Decided === s.Id ? '　決定' : ''), x, y, capSize, { bold: true });
        ctx.font = font(capSize, true);
        const capW = ctx.measureText(s.Id + '　' + mark(s.Id) + (P.Decided === s.Id ? '　決定' : '')).width;
        text(ctx, '　' + (s.FileName || ''), x + capW, y + capSize * 0.35, 10, { color: SUB, maxW: Math.max(40, w - capW), maxH: 14 });
        const capH = capSize * 1.33 + 4;
        const likes = (P.Likes[s.Id] || []).join('・') || '―';
        const lkSize = per === 1 ? 13 : 11;
        const lkH = lkSize * 1.33 + 4;
        const img = await IM.Img.get('samples/' + s.Id + '.jpg', 8) || await IM.Img.get('thumbs/' + s.Id + '.jpg');
        picture(ctx, img, x, y + capH, w, hh - capH - lkH);
        text(ctx, '好きな要素：' + likes, x, y + hh - lkH + 4, lkSize, { maxW: w, maxH: lkSize * 1.4 });
      }
      pages.push(canvas);
    }
    return pages;
  };

  // ---------- PDFにまとめる ----------
  function toJpeg(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PDFの画像を作れませんでした。'))), 'image/jpeg', 0.9));
  }

  /** canvas の配列 → PDF（Blob） */
  R.pdf = async function (canvases) {
    const enc = new TextEncoder();
    const parts = [];
    let pos = 0;
    const offsets = [];
    const push = (u8) => { parts.push(u8); pos += u8.length; };
    const ascii = (s) => push(enc.encode(s));
    const begin = (n) => { offsets[n - 1] = pos; ascii(n + ' 0 obj\n'); };
    const imgs = [];
    for (const c of canvases) imgs.push({ jpeg: new Uint8Array(await (await toJpeg(c)).arrayBuffer()), w: c.width, h: c.height });
    const mw = '841.89', mh = '595.28';
    ascii('%PDF-1.4\n');
    const n = imgs.length;
    let kids = '';
    for (let i = 0; i < n; i++) kids += (3 + i * 3) + ' 0 R ';
    begin(1); ascii('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    begin(2); ascii('<< /Type /Pages /Kids [ ' + kids + '] /Count ' + n + ' >>\nendobj\n');
    imgs.forEach((im, i) => {
      const pageNo = 3 + i * 3, contNo = pageNo + 1, imgNo = pageNo + 2;
      begin(pageNo);
      ascii('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + mw + ' ' + mh + '] /Resources << /XObject << /Im0 ' + imgNo + ' 0 R >> >> /Contents ' + contNo + ' 0 R >>\nendobj\n');
      const content = 'q ' + mw + ' 0 0 ' + mh + ' 0 0 cm /Im0 Do Q\n';
      begin(contNo);
      ascii('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream\nendobj\n');
      begin(imgNo);
      ascii('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.jpeg.length + ' >>\nstream\n');
      push(im.jpeg);
      ascii('\nendstream\nendobj\n');
    });
    const xref = pos;
    let x = 'xref\n0 ' + (offsets.length + 1) + '\n0000000000 65535 f \n';
    for (const off of offsets) x += String(off).padStart(10, '0') + ' 00000 n \n';
    x += 'trailer\n<< /Size ' + (offsets.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    ascii(x);
    return new Blob(parts, { type: 'application/pdf' });
  };
})(window.IM);
