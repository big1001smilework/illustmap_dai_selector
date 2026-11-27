/*
 * iPadの中の物件・サンプルと、Dropboxとの受け渡し
 * Dropbox上の場所（PC版と同じ）：
 *   library/manifest.json・library/illustmap_library.json／samples/IM-001.jpg／thumbs/IM-001.jpg／stamps/*.png
 *   projects/物件フォルダ/project.json・area.png・PDF
 */
'use strict';
(function (IM) {
  const U = IM.U, S = IM.S, V = IM.V, D = IM.D;
  const P = {};
  IM.P = P;
  const MAX_JSON = 20 * 1024 * 1024;
  const MAX_IMG = 40 * 1024 * 1024;

  // ---------- サンプル・スタンプ・分類タグ ----------
  const L = { manifest: null, library: null, byId: new Map(), visible: [], stamps: [], at: '' };
  IM.L = L;

  function index() {
    L.byId = new Map();
    const lib = new Map((L.library ? L.library.Samples : []).map((s) => [s.Id, s]));
    L.visible = [];
    for (const m of (L.manifest ? L.manifest.samples : [])) {
      const s = lib.get(m.id) || { Id: m.id, FileName: '', Tags: [], R: 128, G: 128, B: 128, PickCount: 0, HoldCount: 0 };
      const x = Object.assign({}, s, { w: m.w, h: m.h, tw: m.tw, th: m.th });
      L.byId.set(m.id, x);
      L.visible.push(x);
    }
    L.visible.sort((a, b) => (a.Id < b.Id ? -1 : 1));
    L.stamps = L.manifest ? L.manifest.stamps : [];
  }

  P.loadLibrary = async function () {
    L.manifest = (await S.get('kv', 'manifest')) || null;
    L.library = (await S.get('kv', 'library')) || null;
    L.at = (await S.get('kv', 'libraryAt')) || '';
    index();
  };

  /** 「更新」：PC版が書き出したサンプル・スタンプ・分類タグを取り込む（変わったものだけ） */
  P.updateLibrary = async function (progress) {
    progress('Dropboxの一覧を確認しています…');
    const mf = await D.download('/library/manifest.json', 4 * 1024 * 1024);
    if (!mf) throw new Error('Dropboxにサンプルの一覧がありません。PC版で「iPad用に書き出す」を押してください。');
    const manifest = V.manifest(JSON.parse(new TextDecoder().decode(mf.bytes)));
    const lb = await D.download('/library/illustmap_library.json', MAX_JSON);
    const library = lb ? V.library(JSON.parse(new TextDecoder().decode(lb.bytes))) : { Axes: [], Samples: [] };

    const remote = new Map();
    for (const folder of ['/samples', '/thumbs', '/stamps']) {
      for (const e of await D.list(folder, false)) if (!e.folder) remote.set(folder.slice(1) + '/' + e.name.toLowerCase(), e);
    }
    const want = [];
    for (const s of manifest.samples) { want.push(['thumbs/' + s.id + '.jpg', 'jpg']); want.push(['samples/' + s.id + '.jpg', 'jpg']); }
    for (const s of manifest.stamps) want.push(['stamps/' + s.name, 'png']);

    const keys = new Set(want.map((w) => w[0]));
    let done = 0, got = 0;
    for (const [key, kind] of want) {
      done++;
      const e = remote.get(key.toLowerCase());
      if (!e) continue; // PC版の書き出しが途中のもの
      const cur = await S.get('files', key);
      if (cur && cur.rev === e.rev) continue;
      progress('取り込んでいます（' + done + '／' + want.length + '）…');
      const r = await D.download(e.path, 30 * 1024 * 1024);
      if (!r) continue;
      if (kind === 'jpg' ? !IM.Img.isJpeg(r.bytes) : !IM.Img.isPng(r.bytes)) continue; // 画像でないものは捨てる
      if (!IM.Img.sizeOk(r.bytes, 6000)) continue; // 大きすぎる画像も捨てる
      await S.put('files', key, { blob: new Blob([r.bytes], { type: kind === 'jpg' ? 'image/jpeg' : 'image/png' }), rev: e.rev, size: r.bytes.length });
      IM.Img.drop(key);
      got++;
    }
    // 一覧から外れたものは消す
    for (const k of await S.keys('files')) {
      if (/^(samples|thumbs|stamps)\//.test(k) && !keys.has(k)) { await S.del('files', k); IM.Img.drop(k); }
    }
    await S.put('kv', 'manifest', manifest);
    await S.put('kv', 'library', library);
    await S.put('kv', 'libraryAt', U.isoNow());
    await P.loadLibrary();
    return { got, samples: manifest.samples.length, stamps: manifest.stamps.length };
  };

  // ---------- 物件（iPadの中） ----------
  P.list = async function () {
    const all = await S.all('projects');
    return all.filter((r) => r && !r.deleted && r.data).sort((a, b) => (a.data.Updated < b.data.Updated ? 1 : -1));
  };
  P.get = (folder) => S.get('projects', folder);

  /** 物件を保存する（更新日時を新しくする） */
  P.save = async function (rec) {
    rec.data.Updated = U.isoNow();
    await S.put('projects', rec.folder, rec);
  };

  P.create = async function (name) {
    const base = U.safeName(name);
    const used = new Set((await S.keys('projects')).map((k) => String(k).toLowerCase()));
    for (const k of P.remoteFolders) used.add(k.toLowerCase());
    let folder = base, n = 2;
    while (used.has(folder.toLowerCase())) folder = base + '_' + (n++);
    const rec = { folder, data: V.newProject(name.trim(), folder), syncedRev: null, syncedUpdated: null, areaRev: null, areaDirty: false, pdfs: [] };
    await S.put('projects', folder, rec);
    return rec;
  };
  P.remoteFolders = new Set(); // 前回の確認で Dropbox にあった物件フォルダ（名前の重なりを避ける）

  P.changed = (rec) => !!rec && !rec.deleted && rec.data && rec.data.Updated !== rec.syncedUpdated;

  /** 範囲図を保存する（PNG） */
  P.setArea = async function (rec, blob) {
    await S.put('files', 'area/' + rec.folder, { blob, rev: null, size: blob.size });
    IM.Img.drop('area/' + rec.folder);
    rec.areaDirty = true;
    rec.data.AreaImage = 'area.png';
  };

  /** データ消去（このiPadと、つながっていればDropbox上の物件データも。PDFは残す） */
  P.removeData = async function (rec) {
    await S.del('files', 'area/' + rec.folder);
    IM.Img.drop('area/' + rec.folder);
    if (rec.syncedRev) {
      // Dropboxにあるものは、つぎにそろえるときに消す（すぐ通信できればその場で消す）
      await S.put('projects', rec.folder, { folder: rec.folder, deleted: true, syncedRev: rec.syncedRev, pdfs: rec.pdfs || [] });
      if (D.connected()) {
        try { await deleteRemote(rec.folder); await S.del('projects', rec.folder); } catch (e) { /* あとで */ }
      }
    } else if ((rec.pdfs || []).length) {
      await S.put('projects', rec.folder, { folder: rec.folder, deleted: true, syncedRev: null, pdfs: rec.pdfs });
    } else {
      await S.del('projects', rec.folder);
    }
  };

  async function deleteRemote(folder) {
    await D.remove('/projects/' + folder + '/project.json');
    await D.remove('/projects/' + folder + '/area.png');
  }

  /** 送信待ちのPDFを置く */
  P.addPdf = async function (rec, name, blob) {
    await S.put('files', 'pdf/' + rec.folder + '/' + name, { blob, rev: null, size: blob.size });
    rec.pdfs = rec.pdfs || [];
    if (!rec.pdfs.includes(name)) rec.pdfs.push(name);
  };

  // ---------- 物件をそろえる ----------
  P.busy = false;

  async function download(folder, files, old) {
    const j = await D.download('/projects/' + folder + '/project.json', MAX_JSON);
    if (!j) throw new Error('Dropboxに物件データが見つかりません。');
    const data = V.project(JSON.parse(new TextDecoder().decode(j.bytes)), folder);
    const rec = Object.assign({ pdfs: [] }, old || {}, { folder, data, deleted: false, areaDirty: false });
    const ae = files.get('area.png');
    if (ae && (!old || old.areaRev !== ae.rev || !(await S.get('files', 'area/' + folder)))) {
      const a = await D.download(ae.path, MAX_IMG);
      if (a && IM.Img.isPng(a.bytes) && IM.Img.sizeOk(a.bytes, 8000)) {
        await S.put('files', 'area/' + folder, { blob: new Blob([a.bytes], { type: 'image/png' }), rev: ae.rev, size: a.bytes.length });
        IM.Img.drop('area/' + folder);
        rec.areaRev = ae.rev;
      }
    }
    rec.syncedRev = files.get('project.json').rev;
    rec.syncedUpdated = data.Updated;
    await S.put('projects', folder, rec);
    return rec;
  }

  async function upload(rec, baseRev) {
    const folder = rec.folder;
    if (rec.areaDirty || (rec.data.AreaImage && !rec.areaRev)) {
      const a = await S.get('files', 'area/' + folder);
      if (a && a.blob) {
        const r = await D.upload('/projects/' + folder + '/area.png', a.blob, 'overwrite');
        rec.areaRev = r.rev;
      }
      rec.areaDirty = false;
    }
    const text = JSON.stringify(rec.data);
    const r = await D.upload('/projects/' + folder + '/project.json', new Blob([text], { type: 'application/json' }), baseRev ? { update: baseRev } : 'add');
    rec.syncedRev = r.rev;
    rec.syncedUpdated = rec.data.Updated;
    await S.put('projects', folder, rec);
  }

  async function sendPdfs(rec, files) {
    let renamed = false;
    for (const name of [...(rec.pdfs || [])]) {
      const f = await S.get('files', 'pdf/' + rec.folder + '/' + name);
      if (f && f.blob) {
        // 同じ名前があっても上書きしない（Dropboxが名前を変えて保存する）
        const r = await D.upload('/projects/' + rec.folder + '/' + name, f.blob, 'add', true);
        if (r.name && r.name !== name && rec.data) {
          for (const o of rec.data.Outputs) if (o.FileName === name) { o.FileName = r.name; renamed = true; }
        }
      }
      await S.del('files', 'pdf/' + rec.folder + '/' + name);
      rec.pdfs = rec.pdfs.filter((x) => x !== name);
      await S.put('projects', rec.folder, rec);
    }
    return renamed;
  }

  /** 物件1件をそろえる。ask(説明, 選択肢) は選んだ番号（やめたら -1）を返す */
  async function one(folder, files, rec, ask) {
    const rj = files.get('project.json') || null;
    const name = (rec && rec.data && rec.data.Name) || folder;
    if (rec && rec.deleted) {
      if (!rj) { if (!(rec.pdfs || []).length) await S.del('projects', folder); return 'none'; }
      if (rj.rev === rec.syncedRev) { await deleteRemote(folder); await S.del('projects', folder); return 'up'; }
      const c = await ask('「' + folder + '」はこのiPadでデータ消去しましたが、そのあとPCで変更されています。', ['Dropboxからも消す', 'Dropboxから取り込み直す']);
      if (c === 0) { await deleteRemote(folder); await S.del('projects', folder); return 'up'; }
      if (c === 1) { await download(folder, files, null); return 'down'; }
      return 'skip';
    }
    if (!rec && !rj) return 'none';
    if (!rec) { await download(folder, files, null); return 'down'; }
    const lc = P.changed(rec);
    if (!rj) {
      if (rec.syncedRev && !lc) {
        const c = await ask('「' + name + '」はPCでデータ消去されています。', ['このiPadのデータも消去する', 'このiPadのデータを送り直す']);
        if (c === 0) { await S.del('files', 'area/' + folder); await S.del('projects', folder); return 'down'; }
        if (c === 1) { rec.areaDirty = true; await upload(rec, null); return 'up'; }
        return 'skip';
      }
      await upload(rec, null);
      return 'up';
    }
    const rc = rec.syncedRev !== rj.rev;
    if (lc && rc) {
      let remoteUpdated = '';
      try {
        const peek = await D.download(rj.path, MAX_JSON);
        remoteUpdated = peek ? String(JSON.parse(new TextDecoder().decode(peek.bytes)).Updated || '') : '';
      } catch (e) { if (e.offline || e.needLogin) throw e; }
      const ipadNewer = !remoteUpdated || new Date(rec.data.Updated) >= new Date(remoteUpdated);
      const c = await ask('「' + name + '」はこのiPadとDropbox（PC）の両方で変更されています。\n\nこのiPad：' + U.md(rec.data.Updated) + '\nDropbox：' + (U.md(remoteUpdated) || '不明') +
        '\n\n' + (ipadNewer ? 'このiPad' : 'Dropbox') + 'の方が新しいです。どちらを残しますか？（残さなかった方は上書きされます）',
        ipadNewer ? ['このiPadを残す（新しい方）', 'Dropboxを残す'] : ['このiPadを残す', 'Dropboxを残す（新しい方）']);
      if (c === 0) { await upload(rec, rj.rev); return 'up'; }
      if (c === 1) { await download(folder, files, rec); return 'down'; }
      return 'skip';
    }
    if (lc) { await upload(rec, rj.rev); return 'up'; }
    if (rc) { await download(folder, files, rec); return 'down'; }
    if (rec.areaDirty) { await upload(rec, rj.rev); return 'up'; }
    return 'none';
  }

  function groupRemote(entries) {
    const map = new Map();
    for (const e of entries) {
      if (e.folder) continue;
      const parts = e.path.split('/'); // "", "projects", 物件フォルダ, ファイル
      if (parts.length !== 4) continue;
      if (!map.has(parts[2])) map.set(parts[2], new Map());
      map.get(parts[2]).set(parts[3].toLowerCase() === 'project.json' ? 'project.json' : parts[3].toLowerCase() === 'area.png' ? 'area.png' : parts[3], e);
    }
    return map;
  }

  /** すべての物件をそろえる */
  P.syncAll = async function (ask, progress) {
    if (P.busy) return null;
    P.busy = true;
    const res = { up: 0, down: 0, skip: 0, errors: [] };
    try {
      progress('Dropboxの物件を確認しています…');
      const remote = groupRemote(await D.list('/projects', true));
      P.remoteFolders = new Set(remote.keys());
      const locals = new Map();
      for (const r of await S.all('projects')) if (r && r.folder) locals.set(r.folder.toLowerCase(), r);
      const names = new Map();
      for (const k of remote.keys()) names.set(k.toLowerCase(), k);
      for (const r of locals.values()) if (!names.has(r.folder.toLowerCase())) names.set(r.folder.toLowerCase(), r.folder);
      for (const [low, folder] of names) {
        if (!U.safeRemoteName(folder)) continue;
        const rec = locals.get(low) || null;
        const files = remote.get(folder) || remote.get(rec ? rec.folder : folder) || new Map();
        const realFolder = rec ? rec.folder : folder;
        try {
          progress('「' + ((rec && rec.data && rec.data.Name) || realFolder) + '」を確認しています…');
          const r = await one(realFolder, files, rec, ask);
          if (r === 'up') res.up++; else if (r === 'down') res.down++; else if (r === 'skip') res.skip++;
          const now = await S.get('projects', realFolder);
          if (now && (now.pdfs || []).length) {
            const renamed = await sendPdfs(now, files);
            if (renamed && now.data && !now.deleted) { now.data.Updated = U.isoNow(); await upload(now, now.syncedRev); }
          }
        } catch (e) {
          if (e.offline || e.needLogin) throw e;
          res.errors.push('「' + realFolder + '」：' + e.message);
        }
      }
      await S.put('kv', 'syncAt', U.isoNow());
      return res;
    } finally { P.busy = false; }
  };

  /** 開いている物件1件だけを送る（PDFを作ったあと）。Dropboxの方が変わっていたら送らずに、あとでそろえる */
  P.pushOne = async function (rec) {
    if (P.busy || !D.connected()) return false;
    P.busy = true;
    try {
      const files = groupRemote(await D.list('/projects/' + rec.folder, false).then((l) => l.map((e) => Object.assign(e, { path: e.path }))))
        .get(rec.folder) || new Map();
      const rj = files.get('project.json');
      if (rj && rj.rev !== rec.syncedRev) return false;
      await upload(rec, rj ? rj.rev : null);
      const renamed = await sendPdfs(rec, files);
      if (renamed) { rec.data.Updated = U.isoNow(); await upload(rec, rec.syncedRev); }
      return true;
    } finally { P.busy = false; }
  };

  /** 送信待ち（まだDropboxに送っていない物件・PDF）の数 */
  P.pendingCount = async function () {
    let n = 0;
    for (const r of await S.all('projects')) {
      if (!r) continue;
      if (r.deleted || P.changed(r) || r.areaDirty || (r.pdfs || []).length) n++;
    }
    return n;
  };
})(window.IM);
