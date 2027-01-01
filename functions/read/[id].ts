/**
 * GET /read/:id — D1 動態 Reader（所有 L2 章節統一由 Function 產生，唔使 static build）
 *
 * 資料來源：
 *  - D1 chapter.pages_json（crawler / sync-d1 寫入；URL list）
 *  - D1 title hidden/mode/epoch；L0 → 410
 *  - 圖片一律經 /i/{source}/{key}/{comicId}/{chapterId}/{idx}?v={epoch}
 *  - 未抓到 pages 的章節 → 品牌化「章節整理中」站內頁（唔跳來源站）
 */

import type { AppEnv, ChapterStateRow } from '../_lib/d1';
import { getChapterTitleState, firstReadableChapterId, neighbourReadableChapters, goneHtml } from '../_lib/d1';

function escapeHtml(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

function parsePageUrls(raw: string): string[] {
  try {
    const arr = JSON.parse(raw || '[]') as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
  } catch {
    return [];
  }
}

function pendingChapterHtml(st: ChapterStateRow, readableId: string | null): Response {
  const readableBtn = readableId
    ? `<a class="btn btn-primary" href="/read/${encodeURIComponent(readableId)}">先讀站內已整理章節</a>`
    : '';
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(st.chapter_title_hant)} · 整理中 | 九格半 9½</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0b0b0e;color:#f1eee8;font-family:'Noto Sans HK','PingFang HK','Microsoft JhengHei',system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:24px}
.card{width:min(560px,100%);background:#14141b;border:1px solid rgba(255,255,255,.09);border-radius:24px;padding:32px;text-align:center;box-shadow:0 24px 80px rgba(0,0,0,.45)}
.half{display:inline-flex;align-items:center;gap:8px;color:#ffb23e;font-weight:700;letter-spacing:.08em;font-size:.85rem;margin-bottom:16px}.half i{width:14px;height:14px;border-radius:4px;background:linear-gradient(135deg,#ffb23e,#ff5a36);display:block}
h1{font-family:Georgia,'Noto Serif HK',serif;font-size:1.55rem;margin:0 0 8px}p{color:#a7a3b3;line-height:1.8;margin:8px 0 22px}
.btns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}.btn{display:inline-flex;align-items:center;justify-content:center;padding:11px 18px;border-radius:999px;font-weight:600;text-decoration:none;font-size:.92rem}.btn-primary{background:linear-gradient(135deg,#ff5a36,#ff7a45);color:#fff}.btn-ghost{border:1px solid rgba(255,255,255,.18);color:#f1eee8}
.tag{display:inline-block;background:rgba(255,90,54,.14);color:#ff8a6a;border-radius:999px;padding:4px 10px;font-size:.78rem;margin-bottom:14px}
</style></head><body><main class="card">
<div class="half"><i></i>九格半 9½</div><div class="tag">章節整理中</div>
<h1>${escapeHtml(st.chapter_title_hant)}</h1>
<p>《${escapeHtml(st.title_hant)}》呢一話嘅圖片正在整理，好快會喺站內開放。${readableId ? '你可以先讀其他已整理章節。' : ''}</p>
<div class="btns">${readableBtn}<a class="btn btn-ghost" href="/manga/${encodeURIComponent(st.slug)}#chapters">返回作品目錄</a></div>
</main></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=30',
      'x-jgb-runtime': 'chapter-pending',
    },
  });
}

function readerHtml(
  st: ChapterStateRow,
  pages: string[],
  epoch: number,
  prevId: string | null,
  nextId: string | null,
): Response {
  const srcBase = `/i/${encodeURIComponent(st.chapter_source)}/${encodeURIComponent(st.chapter_source_key)}/${encodeURIComponent(st.chapter_source_id)}/${encodeURIComponent(st.chapter_source_lookup_id)}`;
  const imgs = pages
    .map((_, i) => {
      const eager = i < 2;
      return `<figure><img src="${srcBase}/${i}?v=${epoch}" alt="${escapeHtml(st.title_hant)} ${escapeHtml(st.chapter_title_hant)} 第 ${i + 1} 頁" width="820" height="1160" loading="${eager ? 'eager' : 'lazy'}" decoding="async"${i === 0 ? ' fetchpriority="high"' : ''} data-idx="${i}" /></figure>`;
    })
    .join('\n');
  const prevBtn = prevId
    ? `<a class="btn btn-ghost" href="/read/${encodeURIComponent(prevId)}">← 上一話</a>`
    : `<a class="btn btn-ghost" href="/manga/${encodeURIComponent(st.slug)}#chapters">← 返回目錄</a>`;
  const nextBtn = nextId
    ? `<a class="btn btn-primary" href="/read/${encodeURIComponent(nextId)}" id="nextChapterBtn">下一話 →</a>`
    : `<a class="btn btn-soft" href="/manga/${encodeURIComponent(st.slug)}#chapters">返回作品目錄</a>`;
  const data = {
    id: st.title_id,
    slug: st.slug,
    title: st.title_hant,
    titleHans: st.title_hans,
    cover: st.cover_url,
    author: st.author_hant,
    chapterId: st.chapter_id,
    chapterTitle: st.chapter_title_hant,
    chapterTitleHans: st.chapter_title_hans,
    total: pages.length,
    prevId,
    nextId,
  };
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b0b0e"><title>${escapeHtml(st.title_hant)} ${escapeHtml(st.chapter_title_hant)} | 九格半 9½</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}html{scroll-behavior:smooth}html.reader-auto{scroll-behavior:auto!important}body{margin:0;background:#0b0b0e;color:#f1eee8;font-family:'Noto Sans HK','PingFang HK','PingFang TC','Microsoft JhengHei',system-ui,sans-serif;line-height:1.65;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}.reader-top{position:sticky;top:0;z-index:40;background:rgba(11,11,14,.9);backdrop-filter:blur(14px);border-bottom:1px solid rgba(255,255,255,.09)}
.reader-top-inner{max-width:960px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:12px}.reader-back{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);font-size:1.1rem;flex:none}
.reader-titles{min-width:0;flex:1}.reader-titles strong{display:block;font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.reader-titles small{display:block;color:#a7a3b3;font-size:.74rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.reader-top-actions{display:flex;gap:8px;align-items:center}.icon-btn{padding:7px 12px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);font-size:.8rem;color:#f1eee8}
.reader-progress{height:3px;background:linear-gradient(90deg,#ff5a36,#ffb23e);transform:scaleX(0);transform-origin:left;transition:transform .12s linear}
.reader-main{max-width:880px;margin:0 auto;padding:18px 16px 70px}.reader-head{padding:10px 0 16px}.pill{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;letter-spacing:.04em}.pill-acc{background:rgba(255,90,54,.14);color:#ff8a6a;border:1px solid rgba(255,90,54,.26)}
.reader-head h1{font-family:'Noto Serif HK','Noto Serif TC',Georgia,serif;font-size:clamp(1.5rem,4vw,2.2rem);margin:10px 0 4px;letter-spacing:.04em}.reader-head p{color:#a7a3b3;font-size:.82rem;margin:0}
.reader-pages{display:flex;flex-direction:column;gap:6px}.reader-pages figure{margin:0;background:#111118;border-radius:8px;overflow:hidden}.reader-pages img{display:block;width:100%;height:auto;min-height:120px;background:#14141b}
.reader-pages img.is-broken{display:none}.reader-page-err{margin:0;padding:26px 16px;display:flex;flex-direction:column;align-items:center;gap:10px;color:#a7a3b3;font-size:.84rem;background:#14141b}
.reader-end-nav{display:flex;justify-content:center;gap:12px;margin-top:24px;flex-wrap:wrap}.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:11px 18px;border-radius:999px;font-weight:650;font-size:.9rem;border:1px solid transparent;cursor:pointer}
.btn-primary{background:linear-gradient(135deg,#ff5a36,#ff7a45);color:#fff}.btn-ghost{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.14);color:#f1eee8}.btn-soft{background:rgba(255,178,62,.12);border-color:rgba(255,178,62,.24);color:#ffb23e}.btn-sm{padding:7px 12px;font-size:.78rem}
.reader-foot{text-align:center;color:#777386;font-size:.76rem;margin-top:20px}.reader-foot a{color:#ff8a6a}.toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);background:#f4efe4;color:#17171d;padding:9px 16px;border-radius:999px;font-size:.82rem;font-weight:650;opacity:0;pointer-events:none;transition:.2s;z-index:80}.toast.show{opacity:1;transform:translate(-50%,0)}
.reader-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0 16px}.reader-tools .chip,.reader-tools button{display:inline-flex;align-items:center;padding:7px 12px;border-radius:999px;font-size:.78rem;font-weight:650;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#f1eee8;cursor:pointer}.reader-tools .chip:hover{background:rgba(255,255,255,.1)}.reader-tools-hint{color:#777386;font-size:.72rem;margin-left:auto}
body.mode-single .reader-pages figure{display:none}body.mode-single .reader-pages figure.is-current{display:block}
.single-nav{display:flex;justify-content:center;align-items:center;gap:10px;margin:16px auto 0;padding:8px 12px;border-radius:999px;background:rgba(11,11,14,.88);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(10px);width:max-content;max-width:100%;position:sticky;bottom:14px;z-index:45}.single-nav[hidden]{display:none}.single-nav span{font-size:.78rem;color:#c9c5d2;min-width:60px;text-align:center}
body[data-reader-bg="sepia"]{background:#f2e8d5;color:#2b2418}body[data-reader-bg="sepia"] .reader-top{background:rgba(242,232,213,.95);border-color:rgba(43,36,24,.14);color:#2b2418}body[data-reader-bg="sepia"] .reader-titles small,body[data-reader-bg="sepia"] .reader-head p,body[data-reader-bg="sepia"] .reader-foot,body[data-reader-bg="sepia"] .reader-tools-hint{color:#6b5e4a}body[data-reader-bg="sepia"] .btn-ghost,body[data-reader-bg="sepia"] .icon-btn,body[data-reader-bg="sepia"] .reader-tools button{background:rgba(43,36,24,.06);border-color:rgba(43,36,24,.18);color:#2b2418}body[data-reader-bg="sepia"] .reader-pages figure{background:#e8dcc5}body[data-reader-bg="sepia"] .reader-interact{background:#eadfc9;border-color:rgba(43,36,24,.16);color:#2b2418}body[data-reader-bg="sepia"] .comment-item,body[data-reader-bg="sepia"] .comment-form textarea{background:rgba(43,36,24,.05);border-color:rgba(43,36,24,.16);color:#2b2418}body[data-reader-bg="sepia"] .comment-item time,body[data-reader-bg="sepia"] .comment-empty,body[data-reader-bg="sepia"] .comment-login-hint,body[data-reader-bg="sepia"] .interact-head span{color:#6b5e4a}
body[data-reader-bg="black"]{background:#000}body[data-reader-bg="black"] .reader-top{background:rgba(0,0,0,.92)}body[data-reader-bg="black"] .reader-pages figure{background:#050505}
.reader-interact{margin-top:34px;padding:20px;border-radius:22px;border:1px solid rgba(255,255,255,.09);background:#14141b}.interact-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:12px}.interact-head h2{font-family:'Noto Serif HK',Georgia,serif;font-size:1.15rem;margin:0}.interact-head span{color:#777386;font-size:.76rem}.reaction-row{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}.reaction-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#f1eee8;font-size:.86rem;cursor:pointer}.reaction-btn.is-acted{border-color:rgba(255,90,54,.45);background:rgba(255,90,54,.14)}.reaction-btn b{font-size:.74rem;color:#ffb23e}.comment-head{display:flex;align-items:baseline;gap:8px;margin:8px 0 10px;font-size:.86rem}.comment-head span{color:#777386;font-size:.74rem}.comment-list{display:grid;gap:8px;margin-bottom:12px}.comment-item{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);font-size:.84rem;line-height:1.65}.comment-item header{display:flex;gap:8px;align-items:baseline;margin-bottom:3px}.comment-item b{font-size:.78rem}.comment-item time{color:#777386;font-size:.7rem}.comment-item p{margin:0;overflow-wrap:anywhere}.comment-item p.spoiler{cursor:pointer;filter:blur(4px);user-select:none}.comment-item p.spoiler.revealed{filter:none;user-select:text}.comment-empty,.comment-login-hint{color:#777386;font-size:.78rem;margin:0}.comment-form{display:grid;gap:8px;margin-bottom:8px}.comment-form textarea{width:100%;box-sizing:border-box;resize:vertical;min-height:64px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.22);color:#f1eee8;padding:10px 12px;font:inherit;font-size:.86rem}.comment-form-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;color:#a7a3b3;font-size:.78rem}
@media(max-width:640px){.reader-tools-hint{display:none}.reader-interact{padding:16px;border-radius:18px}}
.reader-auto-fab{position:fixed;right:16px;bottom:20px;z-index:70;display:inline-flex;align-items:center;justify-content:center;padding:11px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(255,90,54,.94);color:#fff;font:inherit;font-size:.82rem;font-weight:800;box-shadow:0 10px 28px rgba(0,0,0,.35);cursor:pointer}.reader-auto-fab[hidden]{display:none}
.reader-age-gate{position:fixed;inset:0;z-index:120;display:grid;place-items:center;padding:20px;background:rgba(5,5,8,.88);backdrop-filter:blur(10px)}.reader-age-gate[hidden]{display:none}.reader-age-card{width:min(420px,100%);background:#17171f;border:1px solid rgba(255,255,255,.14);border-radius:24px;padding:28px 24px 22px;text-align:center;color:#f1eee8;box-shadow:0 24px 80px rgba(0,0,0,.55)}.reader-age-card .badge18{display:inline-flex;align-items:center;justify-content:center;width:58px;height:58px;margin-bottom:12px;border-radius:16px;background:#ff3b30;color:#fff;font-size:1.25rem;font-weight:900}.reader-age-card h2{margin:0 0 8px;font-size:1.3rem}.reader-age-card p{margin:0 0 18px;color:#c9c5d2;font-size:.9rem;line-height:1.7}.reader-age-actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}</style></head><body data-age-rating="${escapeHtml(st.age_rating || 'general')}">
${st.age_rating === 'r18' ? `<div class="reader-age-gate" id="readerAgeGate" hidden role="dialog" aria-modal="true" aria-labelledby="readerAgeTitle"><div class="reader-age-card"><div class="badge18">18+</div><h2 id="readerAgeTitle">成人內容確認</h2><p>本作品含 18 禁／成人內容。請確認你已年滿 18 歲。</p><div class="reader-age-actions"><button type="button" class="btn btn-primary" id="readerAgeOk">我已滿 18 歲</button><button type="button" class="btn btn-ghost" id="readerAgeNo">未滿 18 歲</button></div></div></div>` : ''}
<header class="reader-top"><div class="reader-top-inner">
<a class="reader-back" href="/manga/${encodeURIComponent(st.slug)}#chapters" aria-label="返回作品章節">‹</a>
<div class="reader-titles"><strong>${escapeHtml(st.title_hant)}</strong><small>${escapeHtml(st.chapter_title_hant)} · ${pages.length} 頁</small></div>
<div class="reader-top-actions"><a class="icon-btn" href="/manga/${encodeURIComponent(st.slug)}#chapters">目錄</a></div>
</div><div class="reader-progress" id="readerProgress"></div></header>
<article class="reader-main">
<header class="reader-head"><span class="pill pill-acc">站內閱讀 · 九格半書庫</span><h1>${escapeHtml(st.title_hant)}</h1><p>${escapeHtml(st.chapter_title_hant)} · 共 ${pages.length} 頁 · 已為你準備</p></header>
<div class="reader-tools" aria-label="閱讀設定">
  <button type="button" id="readerModeBtn">直向模式</button>
  <button type="button" id="readerBgBtn">背景：深墨</button>
  <button type="button" id="readerAutoBtn">▶ 開始自動播放</button>
  <button type="button" id="readerSpeedBtn">速度 1x</button>
  <button type="button" id="readerAutoNextBtn">自動下一話：開</button>
  <span class="reader-tools-hint" id="readerToolHint">點圖或 ← → 可切換頁／話</span>
</div>
<button type="button" id="readerAutoFab" class="reader-auto-fab" hidden>⏸ 停止自動播放</button>
<div class="reader-pages" id="readerPages">
${imgs}
</div>
<div class="single-nav" id="singleNav" hidden>
  <button type="button" class="btn btn-sm btn-ghost" id="singlePrev">‹ 上一頁</button>
  <span id="singleCount">1 / ${pages.length}</span>
  <button type="button" class="btn btn-sm btn-primary" id="singleNext">下一頁 ›</button>
</div>
<nav class="reader-end-nav">${prevBtn}${nextBtn}</nav>
<section class="reader-interact" id="readerInteract" aria-labelledby="interactTitle">
  <div class="interact-head"><h2 id="interactTitle">第九格半 · 本章反應</h2><span id="interactHint">用表情同短評記低呢一話</span></div>
  <div class="reaction-row" id="reactionRow"></div>
  <div class="comment-head"><b>短評</b><span id="commentCount"></span></div>
  <div class="comment-list" id="commentList"><span class="comment-empty">載入中…</span></div>
  <form class="comment-form" id="commentForm" hidden>
    <textarea id="commentBody" rows="2" maxlength="500" placeholder="寫低你對呢一話嘅感覺…" required></textarea>
    <div class="comment-form-foot">
      <label><input type="checkbox" id="commentSpoiler" /> 含劇透</label>
      <button type="submit" class="btn btn-sm btn-primary" id="commentSubmit">留 言</button>
    </div>
  </form>
  <p class="comment-login-hint" id="commentLoginHint">登入後可留言 · <a href="/account">登入／註冊</a></p>
</section>
<div class="reader-foot">圖片載入失敗會自動重試；鍵盤 ← → 可切換上一話／下一話 · <a href="/manga/${encodeURIComponent(st.slug)}#chapters">返回作品目錄</a></div>
</article>
<script id="readerData" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>
(function(){
  var ageGate=document.getElementById('readerAgeGate');
  if(ageGate){
    var age=''; try{age=localStorage.getItem('jgb_age')||''}catch(e){}
    if(age!=='ok'){
      ageGate.hidden=false;
      var okBtn=document.getElementById('readerAgeOk'), noBtn=document.getElementById('readerAgeNo');
      if(okBtn) okBtn.onclick=function(){try{localStorage.setItem('jgb_age','ok')}catch(e){}; ageGate.hidden=true;};
      if(noBtn) noBtn.onclick=function(){try{localStorage.setItem('jgb_age','no')}catch(e){}; location.href='/manga/${encodeURIComponent(st.slug)}';};
    }
  }
})();
(function(){
  var dataEl=document.getElementById('readerData'); if(!dataEl) return;
  var data=JSON.parse(dataEl.textContent||'{}');
  var HISTORY='jgb_history';
  function read(){try{var v=JSON.parse(localStorage.getItem(HISTORY)||'[]');return Array.isArray(v)?v:[]}catch(e){return []}}
  function write(v){try{localStorage.setItem(HISTORY,JSON.stringify(v.slice(0,40)))}catch(e){}}
  function toast(msg){var el=document.createElement('div');el.className='toast';el.textContent=msg;document.body.appendChild(el);setTimeout(function(){el.classList.add('show')},20);setTimeout(function(){el.classList.remove('show');setTimeout(function(){el.remove()},250)},1700);}
  var history=read();
  var previous=history.find(function(h){return h.chapterId===data.chapterId});
  history=history.filter(function(h){return h.id!==data.id});
  history.unshift({id:data.id,slug:data.slug,title:data.title,titleHans:data.titleHans,cover:data.cover||'',author:data.author||'',chapterId:data.chapterId,chapterTitle:data.chapterTitle,chapterTitleHans:data.chapterTitleHans,page:previous?Math.max(1,previous.page||1):1,total:data.total,at:Date.now()});
  write(history);
  var imgs=Array.prototype.slice.call(document.querySelectorAll('#readerPages img'));
  var figures=Array.prototype.slice.call(document.querySelectorAll('#readerPages figure'));
  var bar=document.getElementById('readerProgress');
  var startPage=previous&&previous.page?previous.page:1;
  var singlePage=Math.max(1,Math.min(data.total,startPage));
  var PREF_KEY='jgb_reader_pref';
  var PREF_BGS=['dark','sepia','black'];
  var PREF_BG_LABEL={dark:'深墨',sepia:'暖紙',black:'純黑'};
  var PREF_SPEEDS=[0.5,1,1.5,2,3];
  var AUTO_BASE_PX=90;
  var pref={mode:'scroll',bg:'dark',auto:false,speed:1,autoNext:true};
  try{var savedPref=JSON.parse(localStorage.getItem(PREF_KEY)||'{}');if(savedPref.mode==='single'||savedPref.mode==='scroll')pref.mode=savedPref.mode;if(PREF_BGS.indexOf(savedPref.bg)>=0)pref.bg=savedPref.bg;if(typeof savedPref.auto==='boolean')pref.auto=savedPref.auto;if(PREF_SPEEDS.indexOf(Number(savedPref.speed))>=0)pref.speed=Number(savedPref.speed);if(typeof savedPref.autoNext==='boolean')pref.autoNext=savedPref.autoNext;}catch(e){}
  var modeBtn=document.getElementById('readerModeBtn'),bgBtn=document.getElementById('readerBgBtn');
  var autoBtn=document.getElementById('readerAutoBtn'),speedBtn=document.getElementById('readerSpeedBtn'),autoNextBtn=document.getElementById('readerAutoNextBtn'),autoFab=document.getElementById('readerAutoFab');
  var singleNav=document.getElementById('singleNav'),singlePrev=document.getElementById('singlePrev'),singleNext=document.getElementById('singleNext'),singleCount=document.getElementById('singleCount');
  var autoRaf=0,autoLastTs=0,singleTimer=0,autoAcc=0;
  function savePref(){try{localStorage.setItem(PREF_KEY,JSON.stringify(pref))}catch(e){}}
  function clearAuto(){if(autoRaf){cancelAnimationFrame(autoRaf);autoRaf=0;}if(singleTimer){clearInterval(singleTimer);singleTimer=0;}autoLastTs=0;autoAcc=0;document.documentElement.classList.remove('reader-auto');}
  function updateAutoUi(){if(autoBtn)autoBtn.textContent=pref.auto?'⏸ 停止自動播放':'▶ 開始自動播放';if(speedBtn)speedBtn.textContent='速度 '+pref.speed+'x';if(autoNextBtn)autoNextBtn.textContent='自動下一話：'+(pref.autoNext?'開':'關');if(autoFab){autoFab.hidden=!pref.auto;autoFab.textContent='⏸ 停止自動播放';}}
  function stopAuto(){pref.auto=false;savePref();applyPref(false);}
  function startAuto(){
    clearAuto();
    if(!pref.auto)return;
    if(pref.mode==='single'){
      singleTimer=setInterval(function(){
        if(!pref.auto||pref.mode!=='single')return;
        if(singlePage<data.total){singlePage++;applyPref(true);onScroll();save(false);}
        else if(pref.autoNext&&data.nextId){clearAuto();location.href='/read/'+encodeURIComponent(data.nextId);}
        else{pref.auto=false;savePref();applyPref(false);}
      },Math.max(1200,5000/pref.speed));
    }else{
      document.documentElement.classList.add('reader-auto');
      autoLastTs=0;autoAcc=0;
      function tick(ts){
        if(!pref.auto||pref.mode!=='scroll'){autoRaf=0;return;}
        if(document.hidden){autoLastTs=0;autoRaf=requestAnimationFrame(tick);return;}
        if(autoLastTs){
          var dt=Math.min(0.1,(ts-autoLastTs)/1000);
          autoAcc+=dt*AUTO_BASE_PX*pref.speed;
          if(autoAcc>=1){
            var move=Math.floor(autoAcc);
            autoAcc-=move;
            var root=document.documentElement;
            var prevBehavior=root.style.scrollBehavior;
            root.style.scrollBehavior='auto';
            window.scrollTo(0,window.scrollY+move);
            root.style.scrollBehavior=prevBehavior;
          }
          if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-6){
            autoRaf=0;
            if(pref.autoNext&&data.nextId){clearAuto();location.href='/read/'+encodeURIComponent(data.nextId);return;}
            pref.auto=false;savePref();applyPref(false);return;
          }
        }
        autoLastTs=ts;
        autoRaf=requestAnimationFrame(tick);
      }
      autoRaf=requestAnimationFrame(tick);
    }
  }
  function currentPage(){var seen=1;var threshold=window.innerHeight*0.72;for(var i=0;i<imgs.length;i++){var r=imgs[i].getBoundingClientRect();if(r.top<threshold)seen=i+1;}return Math.max(1,Math.min(data.total,seen));}
  function effectivePage(){return pref.mode==='single'?singlePage:currentPage();}
  function updateSingle(){if(singleCount)singleCount.textContent=singlePage+' / '+data.total;figures.forEach(function(fig,i){fig.classList.toggle('is-current',i===singlePage-1)});if(singlePrev)singlePrev.disabled=singlePage<=1;if(singleNext)singleNext.disabled=singlePage>=data.total;if(pref.mode==='single'){var cur=figures[singlePage-1];if(cur){var im=cur.querySelector('img');if(im)im.loading='eager';}}}
  function applyPref(resetScroll){document.body.classList.toggle('mode-single',pref.mode==='single');document.body.dataset.readerBg=pref.bg;if(modeBtn)modeBtn.textContent=pref.mode==='single'?'單頁模式':'直向模式';if(bgBtn)bgBtn.textContent='背景：'+PREF_BG_LABEL[pref.bg];if(singleNav)singleNav.hidden=pref.mode!=='single';updateSingle();updateAutoUi();if(pref.mode==='single'&&resetScroll)window.scrollTo(0,0);startAuto();}
  var lastSave=0,timer,lastPush=0;
  function pushProgress(item,beacon){
    try{
      if(!localStorage.getItem('jgb_account_user')) return;
      var body=JSON.stringify({history:item});
      if(beacon&&navigator.sendBeacon){navigator.sendBeacon('/api/me/progress',new Blob([body],{type:'application/json'}));return;}
      if(Date.now()-lastPush<3000) return;
      lastPush=Date.now();
      fetch('/api/me/progress',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:body,keepalive:true}).catch(function(){});
    }catch(e){}
  }
  function save(beacon){lastSave=Date.now();var list=read();var item=list.find(function(h){return h.chapterId===data.chapterId});if(!item)return;item.page=effectivePage();item.at=Date.now();write(list);pushProgress(item,!!beacon);}
  function onScroll(){var doc=document.documentElement;var max=doc.scrollHeight-window.innerHeight;var ratio=max>0?Math.min(1,Math.max(0,window.scrollY/max)):0;if(bar)bar.style.transform='scaleX('+ratio+')';if(pref.mode==='single'){if(bar)bar.style.transform='scaleX('+(singlePage/data.total)+')';return;}if(Date.now()-lastSave>1200)save(false);else{clearTimeout(timer);timer=setTimeout(function(){save(false)},800);}}
  window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('pagehide',function(){save(true)});
  if(startPage>1&&imgs[startPage-1]&&pref.mode!=='single'){requestAnimationFrame(function(){var root=document.documentElement;var old=root.style.scrollBehavior;root.style.scrollBehavior='auto';var y=imgs[startPage-1].getBoundingClientRect().top+window.scrollY-64;window.scrollTo(0,Math.max(0,y));root.style.scrollBehavior=old;onScroll();});}
  imgs.forEach(function(img,idx){
    img.addEventListener('error',function(){
      var tries=Number(img.dataset.retry||'0');
      if(tries===0){img.dataset.retry='1';var u=new URL(img.src,location.href);u.searchParams.set('retry',String(Date.now()));img.src=u.toString();}
      else{img.classList.add('is-broken');var fig=img.closest('figure');if(fig&&!fig.querySelector('.reader-page-err')){var box=document.createElement('div');box.className='reader-page-err';box.innerHTML='<span>第 '+(idx+1)+' 頁載入失敗</span><span style="display:flex;gap:8px"><button type="button" class="btn btn-sm btn-soft" data-retry>重試</button><a class="btn btn-sm btn-ghost" href="/manga/'+encodeURIComponent(data.slug)+'#chapters">返回目錄</a></span>';fig.appendChild(box);var btn=box.querySelector('[data-retry]');if(btn)btn.addEventListener('click',function(){box.remove();img.classList.remove('is-broken');img.dataset.retry='0';var u=new URL(img.src,location.href);u.searchParams.set('retry',String(Date.now()));img.src=u.toString();});}}
    });
    img.addEventListener('load',function(){img.classList.remove('is-broken');var fig=img.closest('figure');if(fig){var err=fig.querySelector('.reader-page-err');if(err)err.remove();}});
  });
  applyPref(false);onScroll();
  if(modeBtn)modeBtn.addEventListener('click',function(){if(pref.mode==='scroll'){singlePage=currentPage();pref.mode='single';}else{pref.mode='scroll';}savePref();applyPref(pref.mode==='single');if(pref.mode==='scroll'){requestAnimationFrame(function(){var fig=figures[singlePage-1];if(fig){var y=fig.getBoundingClientRect().top+window.scrollY-64;window.scrollTo(0,Math.max(0,y));}onScroll();});}save(false);});
  if(bgBtn)bgBtn.addEventListener('click',function(){var i=PREF_BGS.indexOf(pref.bg);pref.bg=PREF_BGS[(i+1)%PREF_BGS.length];savePref();applyPref(false);});
  if(autoBtn)autoBtn.addEventListener('click',function(){if(pref.auto){stopAuto();}else{pref.auto=true;savePref();applyPref(false);}});
  if(autoFab)autoFab.addEventListener('click',stopAuto);
  if(speedBtn)speedBtn.addEventListener('click',function(){var i=PREF_SPEEDS.indexOf(pref.speed);pref.speed=PREF_SPEEDS[(i+1)%PREF_SPEEDS.length];savePref();applyPref(false);});
  if(autoNextBtn)autoNextBtn.addEventListener('click',function(){pref.autoNext=!pref.autoNext;savePref();updateAutoUi();});
  // 手動滾輪／觸控即刻暫停自動播放，避免同用戶搶 scroll
  window.addEventListener('wheel',function(){if(pref.auto&&pref.mode==='scroll')stopAuto();},{passive:true});
  window.addEventListener('touchstart',function(e){if(!pref.auto)return;var t=e.target;if(t&&t.closest&&t.closest('.reader-tools,#readerAutoFab,.single-nav'))return;stopAuto();},{passive:true});
  document.addEventListener('visibilitychange',function(){if(document.hidden){autoLastTs=0;autoAcc=0;}});
  if(singlePrev)singlePrev.addEventListener('click',function(){if(singlePage>1){singlePage--;applyPref(true);onScroll();save(false);}});
  if(singleNext)singleNext.addEventListener('click',function(){if(singlePage<data.total){singlePage++;applyPref(true);onScroll();save(false);}});
  var pagesWrap=document.getElementById('readerPages');
  if(pagesWrap)pagesWrap.addEventListener('click',function(e){if(pref.mode!=='single')return;var fig=figures[singlePage-1];if(!fig)return;var r=fig.getBoundingClientRect();var x=e.clientX-r.left;if(x<r.width*0.35&&singlePage>1){singlePage--;applyPref(true);onScroll();save(false);}else if(x>r.width*0.65&&singlePage<data.total){singlePage++;applyPref(true);onScroll();save(false);}});
  document.addEventListener('keydown',function(e){
    if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return;
    var t=e.target; if(t&&/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))return;
    if(e.key==='ArrowRight'){
      if(pref.mode==='single'){if(singlePage<data.total){singlePage++;applyPref(true);onScroll();save(false);}else if(data.nextId){location.href='/read/'+encodeURIComponent(data.nextId);}}
      else if(data.nextId)location.href='/read/'+encodeURIComponent(data.nextId);
    } else if(e.key==='ArrowLeft'){
      if(pref.mode==='single'){if(singlePage>1){singlePage--;applyPref(true);onScroll();save(false);}else if(data.prevId){location.href='/read/'+encodeURIComponent(data.prevId);}}
      else if(data.prevId)location.href='/read/'+encodeURIComponent(data.prevId);
    } else if(e.key==='Escape' && pref.auto){stopAuto();}
  });
  var interactEl=document.getElementById('readerInteract');
  if(interactEl){
    var reactionRow=document.getElementById('reactionRow'),commentList=document.getElementById('commentList');
    var commentForm=document.getElementById('commentForm'),commentBody=document.getElementById('commentBody'),commentSpoiler=document.getElementById('commentSpoiler');
    var commentHint=document.getElementById('commentLoginHint'),commentCount=document.getElementById('commentCount'),commentSubmit=document.getElementById('commentSubmit');
    var reactedKey='jgb_reacted_'+data.chapterId,reacted=[];
    try{var rr=JSON.parse(localStorage.getItem(reactedKey)||'[]');if(Array.isArray(rr))reacted=rr;}catch(e){}
    function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
    function renderReactions(list){if(!reactionRow)return;reactionRow.innerHTML=(list||[]).map(function(r){var acted=reacted.indexOf(r.emoji)>=0;return '<button type="button" class="reaction-btn'+(acted?' is-acted':'')+'" data-emoji="'+esc(r.emoji)+'">'+esc(r.emoji)+' <b>'+Number(r.count||0)+'</b></button>';}).join('');}
    function renderComments(list){if(!commentList)return;if(!list||list.length===0){commentList.innerHTML='<span class="comment-empty">未有短評，成為第一個留言嘅讀者。</span>';if(commentCount)commentCount.textContent='';return;}if(commentCount)commentCount.textContent=list.length+' 則';commentList.innerHTML=list.map(function(c){return '<div class="comment-item"><header><b>'+esc(c.displayName)+'</b><time>'+esc(new Date((c.createdAt||0)*1000).toLocaleString('zh-HK',{hour12:false}))+'</time></header><p'+(c.spoiler?' class="spoiler" data-spoiler':'')+'>'+esc(c.body)+'</p></div>';}).join('');}
    function loadInteract(){fetch('/api/chapter/interact?chapterId='+encodeURIComponent(data.chapterId),{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.json();}).then(function(j){if(!j||!j.ok)throw new Error();renderReactions(j.reactions||[]);renderComments(j.comments||[]);if(j.me){if(commentForm)commentForm.hidden=false;if(commentHint)commentHint.hidden=true;}else{if(commentForm)commentForm.hidden=true;if(commentHint)commentHint.hidden=false;}}).catch(function(){if(commentList)commentList.innerHTML='<span class="comment-empty">互動載入失敗，請重新整理再試。</span>';});}
    if(reactionRow)reactionRow.addEventListener('click',function(e){var btn=e.target&&e.target.closest?e.target.closest('[data-emoji]'):null;if(!btn)return;var emoji=btn.dataset.emoji;if(reacted.indexOf(emoji)>=0){toast('呢個表情已反應');return;}reacted.push(emoji);try{localStorage.setItem(reactedKey,JSON.stringify(reacted));}catch(e){}fetch('/api/chapter/interact',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({chapterId:data.chapterId,action:'react',emoji:emoji})}).then(function(r){return r.json();}).then(function(j){if(j&&j.ok&&j.reactions)renderReactions(j.reactions);}).catch(function(){});});
    if(commentList)commentList.addEventListener('click',function(e){var p=e.target&&e.target.closest?e.target.closest('p[data-spoiler]'):null;if(p)p.classList.toggle('revealed');});
    if(commentForm)commentForm.addEventListener('submit',function(e){e.preventDefault();var text=(commentBody&&commentBody.value||'').trim();if(!text)return;if(commentSubmit)commentSubmit.disabled=true;fetch('/api/chapter/interact',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({chapterId:data.chapterId,action:'comment',body:text,spoiler:Boolean(commentSpoiler&&commentSpoiler.checked)})}).then(function(r){return r.json();}).then(function(j){if(!j||!j.ok)throw new Error((j&&j.error)||'留言失敗');if(commentBody)commentBody.value='';if(commentSpoiler)commentSpoiler.checked=false;loadInteract();toast('已留言');}).catch(function(err){toast(err&&err.message?err.message:'留言失敗');}).then(function(){if(commentSubmit)commentSubmit.disabled=false;});});
    loadInteract();
  }
})();
</script>
</body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=30',
      'x-jgb-runtime': `d1-reader;epoch=${epoch}`,
    },
  });
}

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env, params }) => {
  const raw = params.id as string | string[] | undefined;
  const id = (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).replace(/\/+$/, '');
  const db = env.DB;
  let epoch = 1;
  let state: ChapterStateRow | null = null;
  if (db && id) {
    try {
      state = await getChapterTitleState(db, id);
      if (state) {
        if (state.hidden === 1 || state.mode === 'L0') return goneHtml(state.slug);
        epoch = Number(state.epoch ?? 1) || 1;
      }
    } catch (err) {
      console.warn('[read] D1 lookup failed', err);
    }
  }
  if (db && state) {
    const pages = parsePageUrls(state.pages_json);
    if (pages.length === 0) {
      let readableId: string | null = null;
      try {
        readableId = await firstReadableChapterId(db, state.title_id);
      } catch {
        /* ignore */
      }
      return pendingChapterHtml(state, readableId);
    }
    let neighbours = { prevId: null as string | null, nextId: null as string | null };
    try {
      neighbours = await neighbourReadableChapters(db, state.title_id, Number(state.ord ?? 0));
    } catch {
      /* ignore */
    }
    return readerHtml(state, pages, epoch, neighbours.prevId, neighbours.nextId);
  }
  const asset = env.ASSETS ? await env.ASSETS.fetch(request) : await fetch(request);
  return asset;
};
