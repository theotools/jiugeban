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
:root{color-scheme:dark}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#0b0b0e;color:#f1eee8;font-family:'Noto Sans HK','PingFang HK','PingFang TC','Microsoft JhengHei',system-ui,sans-serif;line-height:1.65;-webkit-font-smoothing:antialiased}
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
</style></head><body>
<header class="reader-top"><div class="reader-top-inner">
<a class="reader-back" href="/manga/${encodeURIComponent(st.slug)}#chapters" aria-label="返回作品章節">‹</a>
<div class="reader-titles"><strong>${escapeHtml(st.title_hant)}</strong><small>${escapeHtml(st.chapter_title_hant)} · ${pages.length} 頁</small></div>
<div class="reader-top-actions"><a class="icon-btn" href="/manga/${encodeURIComponent(st.slug)}#chapters">目錄</a></div>
</div><div class="reader-progress" id="readerProgress"></div></header>
<article class="reader-main">
<header class="reader-head"><span class="pill pill-acc">站內閱讀 · 九格半書庫</span><h1>${escapeHtml(st.title_hant)}</h1><p>${escapeHtml(st.chapter_title_hant)} · 共 ${pages.length} 頁 · 已為你準備</p></header>
<div class="reader-pages" id="readerPages">
${imgs}
</div>
<nav class="reader-end-nav">${prevBtn}${nextBtn}</nav>
<div class="reader-foot">圖片載入失敗會自動重試；鍵盤 ← → 可切換上一話／下一話 · <a href="/manga/${encodeURIComponent(st.slug)}#chapters">返回作品目錄</a></div>
</article>
<script id="readerData" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>
(function(){
  var dataEl=document.getElementById('readerData'); if(!dataEl) return;
  var data=JSON.parse(dataEl.textContent||'{}');
  var HISTORY='jgb_history';
  function read(){try{var v=JSON.parse(localStorage.getItem(HISTORY)||'[]');return Array.isArray(v)?v:[]}catch(e){return []}}
  function write(v){try{localStorage.setItem(HISTORY,JSON.stringify(v.slice(0,40)))}catch(e){}}
  var history=read();
  var previous=history.find(function(h){return h.chapterId===data.chapterId});
  history=history.filter(function(h){return h.id!==data.id});
  history.unshift({id:data.id,slug:data.slug,title:data.title,titleHans:data.titleHans,cover:data.cover||'',author:data.author||'',chapterId:data.chapterId,chapterTitle:data.chapterTitle,chapterTitleHans:data.chapterTitleHans,page:previous?Math.max(1,previous.page||1):1,total:data.total,at:Date.now()});
  write(history);
  var imgs=Array.prototype.slice.call(document.querySelectorAll('#readerPages img'));
  var bar=document.getElementById('readerProgress');
  function currentPage(){var seen=1;var threshold=window.innerHeight*0.72;for(var i=0;i<imgs.length;i++){var r=imgs[i].getBoundingClientRect();if(r.top<threshold)seen=i+1;}return Math.max(1,Math.min(data.total,seen));}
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
  function save(beacon){lastSave=Date.now();var list=read();var item=list.find(function(h){return h.chapterId===data.chapterId});if(!item)return;item.page=currentPage();item.at=Date.now();write(list);pushProgress(item,!!beacon);}
  function onScroll(){var doc=document.documentElement;var max=doc.scrollHeight-window.innerHeight;var ratio=max>0?Math.min(1,Math.max(0,window.scrollY/max)):0;if(bar)bar.style.transform='scaleX('+ratio+')';if(Date.now()-lastSave>1200)save(false);else{clearTimeout(timer);timer=setTimeout(function(){save(false)},800);}}
  window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('pagehide',function(){save(true)});
  var startPage=previous&&previous.page?previous.page:1;
  if(startPage>1&&imgs[startPage-1]){requestAnimationFrame(function(){var root=document.documentElement;var old=root.style.scrollBehavior;root.style.scrollBehavior='auto';var y=imgs[startPage-1].getBoundingClientRect().top+window.scrollY-64;window.scrollTo(0,Math.max(0,y));root.style.scrollBehavior=old;onScroll();});}
  onScroll();
  function toast(msg){var el=document.createElement('div');el.className='toast';el.textContent=msg;document.body.appendChild(el);setTimeout(function(){el.classList.add('show')},20);setTimeout(function(){el.classList.remove('show');setTimeout(function(){el.remove()},250)},1700);}
  imgs.forEach(function(img,idx){
    img.addEventListener('error',function(){
      var tries=Number(img.dataset.retry||'0');
      if(tries===0){img.dataset.retry='1';var u=new URL(img.src,location.href);u.searchParams.set('retry',String(Date.now()));img.src=u.toString();}
      else{img.classList.add('is-broken');var fig=img.closest('figure');if(fig&&!fig.querySelector('.reader-page-err')){var box=document.createElement('div');box.className='reader-page-err';box.innerHTML='<span>第 '+(idx+1)+' 頁載入失敗</span><span style="display:flex;gap:8px"><button type="button" class="btn btn-sm btn-soft" data-retry>重試</button><a class="btn btn-sm btn-ghost" href="/manga/'+encodeURIComponent(data.slug)+'#chapters">返回目錄</a></span>';fig.appendChild(box);var btn=box.querySelector('[data-retry]');if(btn)btn.addEventListener('click',function(){box.remove();img.classList.remove('is-broken');img.dataset.retry='0';var u=new URL(img.src,location.href);u.searchParams.set('retry',String(Date.now()));img.src=u.toString();});}}
    });
    img.addEventListener('load',function(){img.classList.remove('is-broken');var fig=img.closest('figure');if(fig){var err=fig.querySelector('.reader-page-err');if(err)err.remove();}});
  });
  document.addEventListener('keydown',function(e){
    if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return;
    var t=e.target; if(t&&/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))return;
    if(e.key==='ArrowRight'&&data.nextId)location.href='/read/'+encodeURIComponent(data.nextId);
    else if(e.key==='ArrowLeft'&&data.prevId)location.href='/read/'+encodeURIComponent(data.prevId);
  });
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
