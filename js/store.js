/*
 * iPadの中の保存（IndexedDB）と、受け取ったデータの検査
 * 保存するもの：設定・接続情報（kv）、サンプル・スタンプ・範囲図・送信待ちPDF（files）、物件（projects）
 */
'use strict';
(function (IM) {
  const DB_NAME = 'illustmap_dai_selector';
  const DB_VER = 1;
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('iPadの保存領域を開けませんでした。'));
    });
    return dbp;
  }

  function tx(store, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const st = t.objectStore(store);
      let out;
      const req = fn(st);
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error || new Error('保存に失敗しました。'));
      t.onabort = () => reject(t.error || new Error('保存に失敗しました（容量不足の可能性があります）。'));
    }));
  }

  const S = {
    get: (store, key) => tx(store, 'readonly', (st) => st.get(key)),
    put: (store, key, val) => tx(store, 'readwrite', (st) => st.put(val, key)),
    del: (store, key) => tx(store, 'readwrite', (st) => st.delete(key)),
    keys: (store) => tx(store, 'readonly', (st) => st.getAllKeys()),
    all: (store) => tx(store, 'readonly', (st) => st.getAll()),
    clear: (store) => tx(store, 'readwrite', (st) => st.clear())
  };
  IM.S = S;

  // ---------- 受け取ったデータの検査（決まった項目・決まった値だけを取り込む） ----------
  const V = {};
  IM.V = V;
  const ID_RX = /^IM-\d{1,6}$/;
  const COLOR_RX = /^#[0-9A-Fa-f]{6}$/;
  const KINDS = ['rect', 'pin', 'arrow', 'pen', 'text', 'srect', 'sellipse', 'spoly', 'stamp'];
  const GROUPS = ['rect', 'pin', 'arrow', 'pen', 'text', 'shape', 'stamp'];

  function bad(msg) { throw new Error(msg || '物件データの形式が正しくありません。'); }
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const strOrNull = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
  function num(v) { return typeof v === 'number' && isFinite(v) && Math.abs(v) <= 1e6 ? v : null; }
  const bool = (v) => v === true;
  function int(v, min, max, def) { return Number.isInteger(v) && v >= min && v <= max ? v : def; }
  function arr(v, max) {
    if (v == null) return [];
    if (!Array.isArray(v)) bad();
    if (v.length > max) bad('物件データの件数が多すぎます。');
    return v;
  }
  function idList(v, max) { return arr(v, max).filter((x) => typeof x === 'string' && ID_RX.test(x)); }
  function obj(v) {
    if (v == null) return {};
    if (typeof v !== 'object' || Array.isArray(v)) bad();
    return v;
  }

  function cleanShape(s) {
    if (!s || typeof s !== 'object') bad();
    if (!KINDS.includes(s.Kind)) return null;
    const pts = arr(s.Points, 40000);
    const p = [];
    for (const x of pts) { const n = num(x); if (n == null) bad('描き込みの座標が正しくありません。'); p.push(n); }
    return {
      Kind: s.Kind,
      Points: p,
      Text: strOrNull(s.Text, 5000),
      Color: typeof s.Color === 'string' && COLOR_RX.test(s.Color) ? s.Color : null,
      Outline: s.Outline === 'thinner' ? 'thinner' : (s.Outline === 'thin' || s.Outline === 'blur' ? 'thin' : null),
      Weight: ['1', '2', '3'].includes(s.Weight) ? s.Weight : null,
      NoFill: bool(s.NoFill),
      Dash: bool(s.Dash),
      Open: bool(s.Open),
      Size: ['XS', 'S', 'M', 'L', 'XL'].includes(s.Size) ? s.Size : null,
      Frame: ['none', 'box', 'bubble', 'cute'].includes(s.Frame) ? s.Frame : null,
      TailX: num(s.TailX),
      TailY: num(s.TailY),
      Stamp: typeof s.Stamp === 'string' && IM.U.safeRemoteName(s.Stamp) ? s.Stamp : null,
      W: num(s.W) || 0,
      H: num(s.H) || 0,
      Flip: bool(s.Flip)
    };
  }

  function cleanFacility(f) {
    if (!f || typeof f !== 'object') bad();
    return {
      Name: str(f.Name, 200), Kind: str(f.Kind, 40), Priority: str(f.Priority, 10) || '中', Note: str(f.Note, 2000),
      PinX: num(f.PinX), PinY: num(f.PinY)
    };
  }

  /** 物件データ（PC版の ProjectData と同じ形）を検査して、新しく作り直す */
  V.project = function (o, folder) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) bad();
    const ratings = {};
    for (const [k, v] of Object.entries(obj(o.Ratings))) if (ID_RX.test(k) && (v === 'A' || v === 'B' || v === 'C')) ratings[k] = v;
    if (Object.keys(ratings).length > 5000) bad('物件データの件数が多すぎます。');
    const likes = {};
    for (const [k, v] of Object.entries(obj(o.Likes))) {
      if (!ID_RX.test(k) || !Array.isArray(v)) continue;
      const l = v.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 40));
      if (l.length) likes[k] = l;
    }
    const notes = {};
    for (const [k, v] of Object.entries(obj(o.SampleNotes))) if (ID_RX.test(k) && typeof v === 'string') notes[k] = v.slice(0, 1000);
    const shapes = arr(o.Shapes, 5000).map(cleanShape).filter(Boolean);
    const outputs = arr(o.Outputs, 1000).map((r) => {
      if (!r || typeof r !== 'object') bad();
      return { Version: int(r.Version, 0, 100000, 0), Date: str(r.Date, 40), Note: str(r.Note, 2000), FileName: str(r.FileName, 200) };
    });
    const orient = ['N', 'E', 'S', 'W', 'Free', 'Hidden'].includes(o.Orientation) ? o.Orientation : 'N';
    const p = {
      Name: str(o.Name, 200) || folder || '物件',
      FolderName: folder,
      Created: str(o.Created, 40) || IM.U.isoNow(),
      Updated: str(o.Updated, 40) || IM.U.isoNow(),
      Step: int(o.Step, 1, 4, 1),
      PrepPicks: idList(o.PrepPicks, 50),
      Ratings: ratings,
      Likes: likes,
      SampleNotes: notes,
      Decided: typeof o.Decided === 'string' && ID_RX.test(o.Decided) ? o.Decided : null,
      Candidates: idList(o.Candidates, 20),
      Memo1: str(o.Memo1, 20000),
      Internal1: str(o.Internal1, 20000),
      SkipArea: bool(o.SkipArea),
      AreaImage: o.AreaImage ? 'area.png' : null,
      Shapes: shapes,
      Orientation: orient,
      FreeAngle: num(o.FreeAngle) || 0,
      ShowFacilityNumbers: o.ShowFacilityNumbers !== false,
      ShowPlotNumbers: o.ShowPlotNumbers !== false,
      HiddenKinds: arr(o.HiddenKinds, 20).filter((x) => GROUPS.includes(x)),
      Memo2: '',
      Internal2: str(o.Internal2, 20000),
      SkipFacility: bool(o.SkipFacility),
      Facilities: arr(o.Facilities, 100).map(cleanFacility),
      Plots: arr(o.Plots, 100).map(cleanFacility),
      Memo3: '',
      Internal3: str(o.Internal3, 20000),
      ConfirmDate: str(o.ConfirmDate, 100),
      ConfirmBy: str(o.ConfirmBy, 100),
      Outputs: outputs,
      CountedPick: idList(o.CountedPick, 5000),
      CountedHold: idList(o.CountedHold, 5000)
    };
    // 古い版の②③のメモは①のメモにまとめる（PC版と同じ）
    for (const [label, m] of [['範囲', o.Memo2], ['施設', o.Memo3]]) {
      if (typeof m === 'string' && m.trim()) p.Memo1 = (p.Memo1.trimEnd() + '\n【' + label + '】' + m.trim()).trim();
    }
    return p;
  };

  V.newProject = function (name, folder) {
    const now = IM.U.isoNow();
    return V.project({ Name: name, Created: now, Updated: now }, folder);
  };

  /** サンプル台帳（PC版の Library） */
  V.library = function (o) {
    if (!o || typeof o !== 'object') throw new Error('分類タグの台帳を読めませんでした。');
    const axes = arr(o.Axes, 50).filter((a) => a && typeof a.Name === 'string').map((a) => ({
      Name: a.Name.slice(0, 40),
      Tags: arr(a.Tags, 100).filter((t) => typeof t === 'string').map((t) => t.slice(0, 40))
    }));
    const samples = arr(o.Samples, 5000).filter((s) => s && typeof s.Id === 'string' && ID_RX.test(s.Id)).map((s) => ({
      Id: s.Id,
      FileName: str(s.FileName, 300),
      Tags: arr(s.Tags, 100).filter((t) => typeof t === 'string').map((t) => t.slice(0, 90)),
      Hidden: bool(s.Hidden),
      Missing: bool(s.Missing),
      R: int(s.R, 0, 255, 128), G: int(s.G, 0, 255, 128), B: int(s.B, 0, 255, 128),
      PickCount: int(s.PickCount, 0, 1e7, 0), HoldCount: int(s.HoldCount, 0, 1e7, 0)
    }));
    return { Axes: axes, Samples: samples };
  };

  /** PC版が書き出した一覧（library/manifest.json） */
  V.manifest = function (o) {
    if (!o || typeof o !== 'object' || o.v !== 1) throw new Error('サンプルの一覧を読めませんでした（PC版で「iPad用に書き出す」を押してください）。');
    const dim = (n) => int(n, 1, 20000, 0);
    const samples = arr(o.samples, 5000).filter((s) => s && ID_RX.test(s.id || '')).map((s) => ({ id: s.id, w: dim(s.w), h: dim(s.h), tw: dim(s.tw), th: dim(s.th) }))
      .filter((s) => s.w && s.h);
    const stamps = arr(o.stamps, 300).filter((s) => s && IM.U.safeRemoteName(s.name) && /\.png$/i.test(s.name)).map((s) => ({
      name: s.name, file: IM.U.safeRemoteName(s.file) ? s.file : s.name, label: str(s.label, 60) || s.name, w: dim(s.w), h: dim(s.h)
    })).filter((s) => s.w && s.h);
    return { exportedAt: str(o.exportedAt, 40), samples, stamps };
  };

  // ---------- 画像 ----------
  const Img = {};
  IM.Img = Img;

  Img.isJpeg = (b) => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
  Img.isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;

  /** 画像を開かずに縦横の大きさだけを読む（PNG・JPEG）。読めなければ null */
  Img.dims = function (b) {
    if (Img.isPng(b) && b.length > 24) {
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return { w: v.getUint32(16), h: v.getUint32(20) };
    }
    if (Img.isJpeg(b)) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xFF) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7) || m === 0xFF) { i += m === 0xFF ? 1 : 2; continue; }
        const len = (b[i + 2] << 8) | b[i + 3];
        if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { w: (b[i + 7] << 8) | b[i + 8], h: (b[i + 5] << 8) | b[i + 6] };
        i += 2 + len;
      }
    }
    return null;
  };
  /** 大きすぎない画像か（iPadのメモリを使い切らせない） */
  Img.sizeOk = function (b, maxSide) {
    const d = Img.dims(b);
    return !!d && d.w > 0 && d.h > 0 && d.w <= maxSide && d.h <= maxSide && d.w * d.h <= 50000000;
  };

  const urls = new Map(); // ファイルの鍵 → 表示用のURL
  /** iPadに保存した画像の表示用URL（ないときは null） */
  Img.url = async function (key) {
    if (urls.has(key)) return urls.get(key);
    const rec = await S.get('files', key);
    if (!rec || !rec.blob) return null;
    const u = URL.createObjectURL(rec.blob);
    urls.set(key, u);
    return u;
  };
  Img.forget = function (key) {
    const u = urls.get(key);
    if (u) { URL.revokeObjectURL(u); urls.delete(key); }
  };
  Img.forgetAll = function () { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); };

  /** 画像を読み込む（描画用）。読めなければ null */
  Img.load = function (src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });
  };

  const cache = new Map(); // 鍵 → 読み込み済みの画像（最近のものだけ）
  Img.get = async function (key, maxKeep) {
    if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
    const im = await Img.load(await Img.url(key));
    cache.set(key, im);
    while (cache.size > (maxKeep || 24)) { const first = cache.keys().next().value; cache.delete(first); }
    return im;
  };
  Img.drop = function (key) { cache.delete(key); Img.forget(key); };
})(window.IM);
