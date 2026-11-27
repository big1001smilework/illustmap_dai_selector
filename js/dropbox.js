/*
 * Dropboxとのやりとり（PKCE方式。秘密の鍵は使わない）
 * 通信先は api.dropboxapi.com と content.dropboxapi.com だけ（index.html の Content-Security-Policy で制限）。
 * 触れるのは、このアプリ専用フォルダの library / samples / thumbs / stamps / projects だけ。
 */
'use strict';
(function (IM) {
  const CONFIG = {
    appKey: 'wu8yal475esjgkh',
    redirectUri: 'https://big1001smilework.github.io/illustmap_dai_selector/'
  };
  const API = 'https://api.dropboxapi.com';
  const CONTENT = 'https://content.dropboxapi.com';
  const SS_VERIFIER = 'imds_pkce_verifier';
  const SS_STATE = 'imds_oauth_state';
  const KV_REFRESH = 'dropbox_refresh';
  const PATH_RX = /^\/(library|samples|thumbs|stamps|projects)(\/[^/\\:*?"<>|\u0000-\u001F]{1,120}){0,2}$/;
  const REV_RX = /^[A-Za-z0-9]{1,64}$/;

  const D = { config: CONFIG };
  IM.D = D;
  let access = null, accessExp = 0, refresh = null;

  function err(msg, extra) { return Object.assign(new Error(msg), extra || {}); }

  function checkPath(p) {
    if (typeof p !== 'string' || !PATH_RX.test(p) || p.split('/').some((s) => s === '.' || s === '..' || /[. ]$/.test(s)))
      throw err('扱えない場所です：' + p);
    return p;
  }
  D.checkPath = checkPath;

  // Dropbox-API-Arg は ASCII だけ（日本語は \uXXXX にする）
  function argHeader(o) {
    return JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4));
  }

  function b64url(bytes) {
    let s = '';
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function randomStr(n) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    const r = crypto.getRandomValues(new Uint8Array(n));
    return Array.from(r, (x) => chars[x % chars.length]).join('');
  }

  D.load = async function () {
    const r = await IM.S.get('kv', KV_REFRESH);
    refresh = typeof r === 'string' && r.length < 1000 ? r : null;
  };
  D.connected = () => !!refresh;

  D.connect = async function () {
    const verifier = randomStr(64);
    const state = randomStr(32);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(SS_VERIFIER, verifier);
    sessionStorage.setItem(SS_STATE, state);
    const q = new URLSearchParams({
      client_id: CONFIG.appKey, response_type: 'code', code_challenge: b64url(new Uint8Array(digest)),
      code_challenge_method: 'S256', redirect_uri: CONFIG.redirectUri, token_access_type: 'offline', state
    });
    location.assign('https://www.dropbox.com/oauth2/authorize?' + q.toString());
  };

  async function tokenRequest(params) {
    let res;
    try {
      res = await fetch(API + '/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'
      });
    } catch (e) { throw err('Dropboxにつなげません。通信できる場所でもう一度試してください。', { offline: true }); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw err(j.error_description || j.error || ('HTTP ' + res.status), { status: res.status });
    return j;
  }

  /** 許可画面から戻ってきたとき（URLに code がある）。戻り値 true なら接続した */
  D.finishLoginIfReturned = async function () {
    const q = new URLSearchParams(location.search);
    const code = q.get('code'), state = q.get('state'), e = q.get('error');
    if (!code && !e) return false;
    history.replaceState(null, '', CONFIG.redirectUri);
    const saved = sessionStorage.getItem(SS_STATE);
    const verifier = sessionStorage.getItem(SS_VERIFIER);
    sessionStorage.removeItem(SS_STATE);
    sessionStorage.removeItem(SS_VERIFIER);
    if (e) throw err('Dropboxで許可されませんでした。');
    if (!saved || saved !== state || !verifier || !/^[\x21-\x7E]{8,300}$/.test(code)) throw err('接続の確認に失敗しました。もう一度「Dropboxにつなぐ」を押してください。');
    const j = await tokenRequest({ grant_type: 'authorization_code', code, client_id: CONFIG.appKey, code_verifier: verifier, redirect_uri: CONFIG.redirectUri });
    if (!j.refresh_token) throw err('Dropboxから必要な情報が届きませんでした。');
    refresh = j.refresh_token;
    await IM.S.put('kv', KV_REFRESH, refresh);
    access = j.access_token;
    accessExp = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000;
    return true;
  };

  async function accessToken(force) {
    if (!force && access && Date.now() < accessExp) return access;
    if (!refresh) throw err('Dropboxにつながっていません。', { needLogin: true });
    try {
      const j = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh, client_id: CONFIG.appKey });
      access = j.access_token;
      accessExp = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000;
      return access;
    } catch (e) {
      if (e.status === 400 || e.status === 401) {
        refresh = null;
        await IM.S.del('kv', KV_REFRESH);
        throw err('Dropboxとの接続が切れました。設定・同期の画面から、もう一度つないでください。', { needLogin: true });
      }
      throw e;
    }
  }

  async function call(url, opts, retry) {
    const token = await accessToken(retry);
    const o = Object.assign({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }, opts);
    o.headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
    let res;
    try { res = await fetch(url, o); }
    catch (e) { throw err('Dropboxにつなげません。通信できる場所でもう一度試してください。', { offline: true }); }
    if (res.status === 401 && !retry) return call(url, opts, true);
    return res;
  }

  async function fail(res) {
    const t = await res.text().catch(() => '');
    let sum = '';
    try { sum = (JSON.parse(t).error_summary || '').slice(0, 120); } catch (e) { sum = t.slice(0, 80); }
    if (res.status === 409) return err('Dropbox上のファイルを扱えませんでした。' + sum, { conflict: /conflict/.test(sum), notFound: /not_found/.test(sum) });
    if (res.status === 429) return err('Dropboxが混み合っています。しばらくしてから試してください。');
    if (res.status === 507) return err('Dropboxの容量がいっぱいです。');
    return err('Dropboxとの通信に失敗しました（' + res.status + '）。' + sum);
  }

  D.disconnect = async function () {
    try { await call(API + '/2/auth/token/revoke', { headers: {} }); } catch (e) { /* 切断できなくても手元の情報は消す */ }
    refresh = null; access = null;
    await IM.S.del('kv', KV_REFRESH);
  };

  /** フォルダの中身（recursive なら下の段も）。なければ空 */
  D.list = async function (folder, recursive) {
    checkPath(folder);
    const out = [];
    let url = API + '/2/files/list_folder';
    let body = { path: folder, recursive: !!recursive, limit: 2000 };
    for (let page = 0; page < 50; page++) {
      const res = await call(url, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) {
        const e = await fail(res);
        if (e.notFound) return out;
        throw e;
      }
      const j = await res.json();
      for (const e of j.entries || []) {
        if (e['.tag'] !== 'file' && e['.tag'] !== 'folder') continue;
        if (typeof e.path_display !== 'string' || typeof e.name !== 'string') continue;
        const r = { path: e.path_display, name: e.name, folder: e['.tag'] === 'folder' };
        if (!r.folder) {
          if (!REV_RX.test(e.rev || '')) continue;
          r.rev = e.rev; r.size = Number(e.size) || 0;
        }
        out.push(r);
        if (out.length > 20000) throw err('Dropbox上のファイルが多すぎます。');
      }
      if (!j.has_more || !j.cursor) return out;
      url = API + '/2/files/list_folder/continue';
      body = { cursor: j.cursor };
    }
    return out;
  };

  /** ファイルの中身（Uint8Array）と rev。なければ null */
  D.download = async function (path, maxBytes) {
    checkPath(path);
    const res = await call(CONTENT + '/2/files/download', { headers: { 'Dropbox-API-Arg': argHeader({ path }) } });
    if (!res.ok) {
      const e = await fail(res);
      if (e.notFound) return null;
      throw e;
    }
    const len = Number(res.headers.get('Content-Length'));
    if (len && len > maxBytes) throw err('Dropbox上のファイルが大きすぎます：' + path);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > maxBytes) throw err('Dropbox上のファイルが大きすぎます：' + path);
    let rev = null;
    try { rev = JSON.parse(res.headers.get('Dropbox-API-Result') || '{}').rev || null; } catch (e) { rev = null; }
    return { bytes: buf, rev: REV_RX.test(rev || '') ? rev : null };
  };

  /**
   * 保存する。mode: 'add'（新規。autorename なら名前を変えて保存）／'overwrite'／{ update: rev }（その版のときだけ上書き）
   * 戻り値 { rev, name }
   */
  D.upload = async function (path, data, mode, autorename) {
    checkPath(path);
    const arg = { path, mute: true, strict_conflict: true };
    if (mode === 'overwrite') arg.mode = 'overwrite';
    else if (mode && mode.update) {
      if (!REV_RX.test(mode.update)) throw err('revが正しくありません。');
      arg.mode = { '.tag': 'update', update: mode.update };
    } else { arg.mode = 'add'; arg.autorename = !!autorename; }
    const res = await call(CONTENT + '/2/files/upload', {
      headers: { 'Dropbox-API-Arg': argHeader(arg), 'Content-Type': 'application/octet-stream' }, body: data
    });
    if (!res.ok) throw await fail(res);
    const j = await res.json();
    if (!REV_RX.test(j.rev || '')) throw err('Dropboxの応答を読めませんでした。');
    return { rev: j.rev, name: typeof j.name === 'string' ? j.name : null };
  };

  D.remove = async function (path) {
    checkPath(path);
    const res = await call(API + '/2/files/delete_v2', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) });
    if (!res.ok) {
      const e = await fail(res);
      if (e.notFound) return;
      throw e;
    }
  };
})(window.IM);
