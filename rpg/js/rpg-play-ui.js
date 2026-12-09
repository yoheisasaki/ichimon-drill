'use strict';
// 「ゲームらしさ」の画面側：ダメージ表示・HPゲージ・れんぞく日数・あしたの宝箱・スタンプ帳・自慢カード・リベンジの表示
// ロジックは rpg-play.js。ここはDOMだけ。rpg-screens.js・rpg-boost.js の後に読み込む。
(function (root) {
  const RPG = root.RPG; if (!RPG) return;
  const doc = root.document, P = root.RPGPlay, C = root.RPGCore, D = root.RPGData, M = root.RPGMeta;
  if (!P || !doc) return;
  const NOW = () => (root.__RPG_NOW ? root.__RPG_NOW() : Date.now());
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = n => Math.round(n).toLocaleString('ja-JP');
  const reduce = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const FUN = RPG.fun = { lastHit: null };

  // ---------- 小さなおしらせ（画面の上・押せない・1.8秒。つぎの問題を待たせない） ----------
  function toast(html, cls, delay) {
    if (!doc.body) return;
    let box = doc.getElementById('funToasts'); if (!box) { box = doc.createElement('div'); box.id = 'funToasts'; box.setAttribute('aria-live', 'polite'); doc.body.appendChild(box); }
    const el = doc.createElement('div'); el.className = 'fun-toast ' + (cls || ''); el.innerHTML = html; if (delay && !reduce()) el.style.animationDelay = delay + 'ms';
    box.appendChild(el);
    // 正誤画面などが最前面（top layer）で出ていても見えるよう、popover にして毎回いちばん上へ出し直す
    try { if (box.showPopover) { box.setAttribute('popover', 'manual'); if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } } catch (e) { }
    setTimeout(() => { try { el.remove(); } catch (e) { } }, (delay || 0) + 2200);
  }
  FUN.toast = toast;

  // ---------- 回答のたびに呼ばれる（rpg-ui.js の RPG.onAnswer から。rid で二重に数えない） ----------
  FUN.before = function (q, ok, rid, S, extra) {
    const s = RPG.save; if (!s || !RPG.ok) return;
    P.ensure(s); const p = s.play; if (rid && p.seenRid.includes(rid)) return;
    if (rid) { p.seenRid.push(rid); if (p.seenRid.length > 60) p.seenRid.splice(0, p.seenRid.length - 60); }
    const ms = NOW(), msgs = [];
    const st = P.touchStreak(s, ms);
    if (st.added) {
      if (st.rested) msgs.push(['🛌 おやすみ券で ' + st.days + '日れんぞく つづいたよ！', 'streak']);
      else if (st.restart && st.broke > 0) msgs.push(['🌱 またここから！ きょうから 1日め', 'streak']);
      else if (st.days >= 2) msgs.push(['🔥 ' + st.days + '日れんぞく！', 'streak']);
    }
    if (P.revenge(s, rid, ok, !!(extra && extra.prevWrong))) msgs.push(['⚔️ リベンジ成功！', 'revenge']);
    if (ok && typeof DATA !== 'undefined' && DATA && DATA.questions && typeof stats !== 'undefined') {
      P.syncStamps(s, DATA.questions, stats).forEach(u => {
        if (u.to === 4) msgs.push(['🏅 ' + esc(u.unit || u.subject) + ' ：金のスタンプ！', 'stamp gold']);
        else msgs.push(['🔖 ' + esc(u.unit || u.subject) + ' ：スタンプ ' + u.to + '／3', 'stamp']);
      });
    }
    msgs.slice(0, 3).forEach((m, i) => toast(m[0], m[1], 500 + i * 250));
    RPG.persist();
  };
  // recordAnswer のあと：敵に与えたダメージを覚える（正誤画面のゲージ用）／宝箱の確認
  FUN.after = function (r, ok, hp0, ms) {
    const s = RPG.save, a = s && s.active; if (!a || !a.battle) return;
    const e = a.battle.enemy, evs = (r && r.events) || [], hero = evs.filter(x => x.t === 'hero'), sp = evs.find(x => x.t === 'special');
    const dmg = hero.reduce((n, x) => n + (x.dmg || 0), 0) + (sp ? sp.dmg : 0);
    FUN.lastHit = { ok: !!ok, hp0: hp0 == null ? e.hp : hp0, hp1: e.hp, max: e.maxHp, name: e.name, boss: !!e.boss, dmg, sp: sp ? sp.combo : 0, killed: a.battle.status === 'won', shown: false };
    if (P.syncChest(s) && RPG.persist) RPG.persist();
  };

  // ---------- 正誤画面のこうげき表示（HPゲージ・ダメージ数字・ひっさつわざ） ----------
  function hitHtml() {
    const h = FUN.lastHit; if (!h) return '';
    const anim = !h.shown && !reduce(); h.shown = true;
    const p0 = Math.max(0, Math.min(100, h.hp0 / h.max * 100)), p1 = Math.max(0, Math.min(100, h.hp1 / h.max * 100));
    const hit = h.ok && h.dmg > 0;
    return '<div class="fun-hit' + (anim ? ' anim' : '') + (hit ? ' on' : '') + (h.sp ? ' sp' : '') + (h.killed ? ' kill' : '') + '" style="--p0:' + p0.toFixed(1) + '%;--p1:' + p1.toFixed(1) + '%" role="status">' +
      '<div class="fun-en"><b>' + esc(h.name || '敵') + '</b>' + (h.boss ? '<i>ボス</i>' : '') + '</div>' +
      '<div class="fun-bar"><i class="fun-lag"></i><i class="fun-fill"></i></div>' +
      '<div class="fun-hp">HP ' + fmt(h.hp1) + ' / ' + fmt(h.max) + '</div>' +
      (hit ? '<b class="fun-dmg">-' + fmt(h.dmg) + '</b>' : '') +
      (h.sp ? '<div class="fun-sp">✨ ひっさつわざ！ ' + h.sp + 'れんぞく ✨</div>' : '') +
      (h.killed && h.ok ? '<div class="fun-kill">たおした！</div>' : '') +
      (!h.ok ? '<div class="fun-ouch">こうげきを うけた…… つぎは だいじょうぶ！</div>' : '') + '</div>';
  }
  const origProg = RPG.answerProgressHtml;
  if (origProg) RPG.answerProgressHtml = function (S) { const base = origProg(S); return base ? hitHtml() + base : base; };

  // ---------- ホーム：れんぞく日数・あしたの宝箱 ----------
  function homeRows() {
    if (!RPG.ok || !RPG.save) return '';
    const s = RPG.save; P.ensure(s); P.syncChest(s);
    const ms = NOW(), v = P.streakView(s, ms), cs = P.chestState(s, ms);
    let sub;
    if (v.doneToday) sub = 'きょうも できた！';
    else if (v.days > 0) sub = v.restReady ? 'きのうは おやすみ券で つながったよ。きょう 1もん やろう' : 'きょう 1もん やると つづくよ';
    else sub = s.play.streak.broke > 0 ? 'またここから！ 1もん やると スタート' : 'きょう 1もん やると スタート';
    let h = '<div class="fun-row streak"><span class="fun-ic" aria-hidden="true">🔥</span><span class="fun-t"><b>' + v.days + '日 れんぞく</b><small>' + sub + (v.restAvail ? '　🛌おやすみ券 こんしゅう1回' : '　🛌おやすみ券 つかったよ') + '</small></span></div>';
    if (cs === 'ready') h += '<button class="fun-row chest ready" id="funChest"><span class="fun-ic" aria-hidden="true">🎁</span><span class="fun-t"><b>あしたの宝箱が ひらけるよ！</b><small>きのう がんばったごほうび</small></span><span class="fun-go">あける</span></button>';
    else if (cs === 'waiting') h += '<div class="fun-row chest wait"><span class="fun-ic" aria-hidden="true">🎁</span><span class="fun-t"><b>あしたの朝 ひらく宝箱</b><small>20問 がんばったね。あした あけよう</small></span></div>';
    return h;
  }
  const origBonus = RPG.homeBonus;
  RPG.homeBonus = function () { return (origBonus ? origBonus() : '') + homeRows(); };
  const origBind = RPG.bindHomeTop;
  RPG.bindHomeTop = function () {
    if (origBind) origBind();
    const b = doc.getElementById('funChest'); if (!b) return;
    b.onclick = () => {
      const r = P.openMorningChest(RPG.save, NOW()); if (!r) return;
      RPG.persist();
      toast('🎁 コイン +' + fmt(r.coin) + '　🍎 エサ +1' + (r.ticket ? '　🎟 券 +1' : '　🧩 券のかけら +1'), 'chest', 0);
      if (typeof root.home === 'function') root.home();
    };
  };

  // ---------- 画面（スタンプ帳・自慢カード） ----------
  const K = RPG.screenKit; if (!K) return;
  K.ROOT_OF.stamps = 'me'; K.PARENT.stamps = 'me'; K.ROOT_OF.card = 'me'; K.PARENT.card = 'me';
  const origMe = K.VIEWS.me;
  K.VIEWS.me = function (p) {
    const html = origMe(p), s = RPG.save, n = P.shinyIds(s).length;
    const extra = '<div class="rs-entry3 sec fun-entry"><button class="rs-btn" data-go="stamps"><span>🔖 スタンプ帳</span></button><button class="rs-btn" data-go="card"><span>🃏 じまんカード</span></button><button class="rs-btn" data-go="codex"><span>✨ かがやき ' + n + '</span></button></div>';
    return html.replace('<div class="rs-more">', extra + '<div class="rs-more">');
  };

  function liveUnits() {
    if (typeof DATA === 'undefined' || !DATA || !DATA.questions || typeof stats === 'undefined') return null;
    const s = RPG.save, ups = P.syncStamps(s, DATA.questions, stats); if (ups.length) RPG.persist();
    return P.unitStats(DATA.questions, stats).map(u => { u.tier = Math.max(u.tier, P.stampTier(s, u.key)); return u; });
  }
  const dots = t => [1, 2, 3].map(i => '<i class="fun-dot' + (t >= i ? ' on' : '') + '"></i>').join('') + '<i class="fun-dot gold' + (t >= 4 ? ' on' : '') + '"></i>';
  K.VIEWS.stamps = function () {
    const us = liveUnits(), s = RPG.save;
    if (!us) return K.frame('スタンプ帳', '<p class="rs-p">問題のデータを よみこめていません。</p>');
    const subs = []; us.forEach(u => { let g = subs.find(x => x.name === u.subject); if (!g) subs.push(g = { name: u.subject, list: [] }); g.list.push(u); });
    const gold = us.filter(u => u.tier === 4).length;
    const body = subs.map(g => {
      const gg = g.list.filter(u => u.tier === 4).length;
      return '<section class="fun-sub"><h2 class="rs-h2">' + esc(g.name) + '　<small>金 ' + gg + ' / ' + g.list.length + '</small></h2><div class="fun-units">' +
        g.list.sort((a, b) => b.tier - a.tier || a.unit.localeCompare(b.unit, 'ja')).map(u => '<div class="fun-unit' + (u.tier === 4 ? ' gold' : '') + '"><b>' + esc(u.unit || g.name) + '</b><span class="fun-dots">' + dots(u.tier) + '</span><small>' + u.done + ' / ' + u.total + ' 問</small></div>').join('') + '</div></section>';
    }).join('');
    return K.frame('スタンプ帳', '<div class="rs-panel c fun-head"><b>金のスタンプ ' + gold + ' / ' + us.length + '</b><p class="rs-p">べつべつの問題を せいかいするほど、スタンプが ふえるよ。ぜんぶ せいかいで 金！</p><p class="rs-p">リベンジ成功：' + s.play.revenge.n + '回</p></div>' + body);
  };

  // 自慢カード（名前は入れない。「あだ名」は自分で入れたときだけ）
  const CW = 720, CH = 960;
  const imgCache = {};
  const loadImg = src => new Promise(res => { if (!src) return res(null); if (imgCache[src]) return res(imgCache[src]); const i = new Image(); i.onload = () => { imgCache[src] = i; res(i); }; i.onerror = () => res(null); i.src = src; });
  const iconSrc = id => { const it = D.ITEMS[id], a = RPG.assets && (RPG.assets['icon_' + id] || RPG.assets['icon_' + id.replace(/^(u_.+)_\d$/, '$1')] || (it && it.art && RPG.assets['icon_' + it.art])); return a && a.path ? a.path : ''; };
  function petSvgSrc(id, xp) { try { const PA = root.RPGPetArt; if (!PA) return ''; let svg = PA.svg(id, xp, false); if (typeof svg !== 'string' || svg.indexOf('<svg') < 0) return ''; svg = svg.slice(svg.indexOf('<svg')); if (!/xmlns=/.test(svg.slice(0, 200))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'); if (!/viewBox=/.test(svg.slice(0, 300))) svg = svg.replace('<svg', '<svg viewBox="0 0 64 64"'); return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); } catch (e) { return ''; } }
  function cardData() {
    const s = RPG.save, job = s.job, st = M.statsWith(s, s.equip), jl = C.jobLevel(job, s.jobXp[job]), hl = C.heroLevel(s.advXp);
    const gear = ['weapon', 'armor', 'acc'].map(sl => { const id = (C.bestOwned && C.bestOwned(s, sl, job)) || s.equip[sl]; return id && D.ITEMS[id] ? { slot: M.SLOT_NAME[sl], id, name: D.ITEMS[id].name, tier: D.ITEMS[id].tier, shiny: !!s.play.shiny[id] } : null; }).filter(Boolean);
    let pets = []; try { const LF = root.RPGLife; if (LF && LF.party) pets = LF.party(s).map(p => ({ id: p.id, name: p.name, xp: ((LF.ensure(s).pets[p.id]) || {}).xp || 0 })); } catch (e) { }
    const sv = P.streakView(s, NOW());
    const stamps = Object.values(s.play.stamps).filter(t => t === 4).length;
    return { job: D.JOBS[job].name, jlv: jl.lv, hlv: hl.lv, st, gear, pets, days: sv.days, best: s.play.streak.best, rev: s.play.revenge.n, gold: stamps, nick: s.play.nick };
  }
  async function drawCard(cv, heroCv) {
    const d = cardData(), g = cv.getContext('2d'); cv.width = CW; cv.height = CH; g.imageSmoothingEnabled = false;
    const bg = g.createLinearGradient(0, 0, 0, CH); bg.addColorStop(0, '#22397a'); bg.addColorStop(1, '#101c40'); g.fillStyle = bg; g.fillRect(0, 0, CW, CH);
    g.strokeStyle = '#e6c46e'; g.lineWidth = 10; g.strokeRect(14, 14, CW - 28, CH - 28); g.strokeStyle = 'rgba(230,196,110,.45)'; g.lineWidth = 2; g.strokeRect(30, 30, CW - 60, CH - 60);
    g.textAlign = 'center'; g.fillStyle = '#ffe9a6'; g.font = '900 44px sans-serif'; g.fillText('ぼうけんカード', CW / 2, 96);
    if (d.nick) { g.fillStyle = '#fff'; g.font = '700 32px sans-serif'; g.fillText(d.nick, CW / 2, 142); }
    // 主人公
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(60, 160, 270, 300);
    if (heroCv && heroCv.width) { const k = Math.min(270 / heroCv.width, 300 / heroCv.height); const w = heroCv.width * k, h = heroCv.height * k; g.drawImage(heroCv, 60 + (270 - w) / 2, 160 + (300 - h) / 2, w, h); }
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '800 34px sans-serif'; g.fillText(d.job + ' Lv' + d.jlv, 350, 210);
    g.font = '700 28px sans-serif'; g.fillStyle = '#cfe0ff'; g.fillText('冒険者 Lv' + d.hlv, 350, 252);
    g.fillStyle = '#ffd166'; g.font = '900 30px sans-serif'; g.fillText('HP   ' + fmt(d.st.maxHp), 350, 320); g.fillText('攻撃 ' + fmt(d.st.atk), 350, 366); g.fillText('防御 ' + fmt(d.st.def), 350, 412);
    // 装備
    g.fillStyle = '#ffe9a6'; g.font = '800 28px sans-serif'; g.fillText('いまの いちばん強い そうび', 60, 515);
    const icons = await Promise.all(d.gear.map(x => loadImg(iconSrc(x.id))));
    d.gear.forEach((x, i) => {
      const y = 535 + i * 74; g.fillStyle = x.shiny ? 'rgba(255,230,120,.25)' : 'rgba(255,255,255,.08)'; g.fillRect(60, y, CW - 120, 64);
      if (icons[i]) g.drawImage(icons[i], 68, y + 4, 56, 56);
      g.fillStyle = '#fff'; g.font = '700 28px sans-serif'; g.fillText((x.shiny ? '✨ ' : '') + x.name, 138, y + 41);
      g.textAlign = 'right'; g.fillStyle = '#9fb4e8'; g.font = '600 22px sans-serif'; g.fillText(x.tier + '　' + x.slot, CW - 74, y + 40); g.textAlign = 'left';
    });
    // ペット
    g.fillStyle = '#ffe9a6'; g.font = '800 28px sans-serif'; g.fillText('おとも', 60, 782);
    const pimgs = await Promise.all(d.pets.slice(0, 3).map(p => loadImg(petSvgSrc(p.id, p.xp))));
    d.pets.slice(0, 3).forEach((p, i) => { const x = 150 + i * 180; if (pimgs[i]) g.drawImage(pimgs[i], x, 750, 64, 64); g.fillStyle = '#fff'; g.font = '600 22px sans-serif'; g.fillText(p.name, x + (pimgs[i] ? 70 : 0), 790); });
    if (!d.pets.length) { g.fillStyle = '#9fb4e8'; g.font = '600 24px sans-serif'; g.fillText('まだ いないよ', 150, 790); }
    // きろく
    g.textAlign = 'center'; const cells = [['🔥', d.days + '日', 'れんぞく'], ['⚔️', d.rev + '回', 'リベンジ'], ['🏅', d.gold + 'こ', '金スタンプ']];
    cells.forEach((c, i) => { const x = 60 + i * 200 + 100 - 10; g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(60 + i * 200, 822, 180, 88); g.fillStyle = '#fff'; g.font = '900 30px sans-serif'; g.fillText(c[0] + ' ' + c[1], x, 866); g.fillStyle = '#9fb4e8'; g.font = '600 22px sans-serif'; g.fillText(c[2], x, 897); });
  }
  K.VIEWS.card = function () {
    const s = RPG.save;
    return K.frame('じまんカード', '<div class="rs-panel c fun-cardwrap"><canvas id="funCard" class="fun-card" width="' + CW + '" height="' + CH + '" aria-label="ぼうけんカード"></canvas>' +
      '<label class="rs-p" for="funNick">あだ名（なくても OK・8文字まで）</label><input id="funNick" class="fun-nick" maxlength="8" value="' + esc(s.play.nick) + '" placeholder="（空のまま）" autocomplete="off">' +
      '<button class="rs-big" id="funSave">がぞうを 保存</button><p class="rs-p" id="funSaveNote" role="status"></p></div><div class="fun-hide" aria-hidden="true">' + K.heroCv('self') + '</div>');
  };
  K.AFTER.card = function () {
    const cv = doc.getElementById('funCard'), nick = doc.getElementById('funNick'), note = doc.getElementById('funSaveNote'), hv = doc.querySelector('.fun-hide canvas[data-hero]');
    let busy = 0; const redraw = async () => { const my = ++busy; try { K.paintHeroes(doc.querySelector('.fun-hide')); await drawCard(cv, hv); } catch (e) { if (root.console) console.error('card', e); } if (my === busy) cv.dataset.ready = '1'; };
    redraw();
    nick.oninput = () => { RPG.save.play.nick = nick.value.slice(0, 8); RPG.persist(); redraw(); };
    doc.getElementById('funSave').onclick = () => {
      cv.toBlob(b => {
        if (!b) { note.textContent = '保存できませんでした。'; return; }
        const url = URL.createObjectURL(b), a = doc.createElement('a'); a.href = url; a.download = 'bouken-card.png';
        if ('download' in a) { doc.body.appendChild(a); a.click(); a.remove(); note.textContent = 'がぞうを 保存したよ！（ダウンロードを 見てね）'; }
        else { root.open(url, '_blank'); note.textContent = '開いた画像を 長押しして 保存してね。'; }
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }, 'image/png');
    };
  };

  // 図鑑：かがやき版の装備に目印
  const origCodex = K.AFTER.codex;
  K.AFTER.codex = function (p) {
    if (origCodex) origCodex(p);
    const sh = RPG.save.play.shiny;
    doc.querySelectorAll('[data-item]').forEach(el => { if (sh[el.dataset.item]) { el.classList.add('fun-shiny'); const t = el.querySelector('.rs-it-t b'); if (t) t.insertAdjacentHTML('afterend', '<i class="rs-rare fun-shiny-tag">✨かがやき</i>'); } });
  };
})(typeof self !== 'undefined' ? self : this);
