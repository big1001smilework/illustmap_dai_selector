/*
 * 起動
 */
'use strict';
(async function (IM) {
  const U = IM.U, App = IM.App;
  try {
    await IM.D.load();
    let justConnected = false;
    try { justConnected = await IM.D.finishLoginIfReturned(); }
    catch (e) { U.alert(e.message); }
    await IM.P.loadLibrary();
    // ホーム画面から開いたときは、iPadが勝手にデータを消さないように頼む
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* 対応していない端末 */ }
    App.go('start');
    if (justConnected) {
      U.toast('Dropboxにつなぎました');
      if (!IM.L.visible.length) IM.Screens.updateLibrary();
    }
    // 起動したときに一度だけ、物件をそろえる（通信できなければ何もしない）
    if (IM.D.connected()) setTimeout(() => App.syncProjects(true), 400);
  } catch (e) {
    document.getElementById('app').replaceChildren(U.h('p', { class: 'boot', text: '起動できませんでした。' + e.message }));
  }
  // 画面を閉じる・ほかのアプリに切り替えるときは、すぐ保存する
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') App.saveNow(); });
  window.addEventListener('pagehide', () => App.saveNow());
})(window.IM);
