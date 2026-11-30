'use strict';
// 演出：1問ごとの「キラッ・ドバッ・うおー！」（正解）／ガチャ／宝箱／ペットとの出会い／レベルアップ。見た目は案の絵 v2。
// 獲得の情報は rpg-ui.js の RPG.onGain(gain, {q, ok, S}) と RPG.lastGain から受け取る。経済の数字は触らない（表示だけ）。
// 守ること：正解の演出は1秒以内でタップを邪魔しない／どの演出もタップでスキップ／点滅は1秒3回まで／問題文・選択肢・入力欄は隠さない。
(function (root) {
  const RPG = root.RPG; if (!RPG) return;
  const doc = root.document;
  const D = root.RPGData, C = root.RPGCore, B = root.RPGBattle, M = root.RPGMeta;
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const reduce = () => { try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } };
  const snd = n => { try { if (RPG.sound) RPG.sound.play(n); } catch (e) {} };
  const BOOST = 'rpg/assets/boost/';
  const TC = { N: '#e8ecf8', R: '#4aa3ff', SR: '#b062ff', SSR: '#ffb300', UR: '#ff7de0' };
  const TI = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const asset = id => { const a = RPG.assets && RPG.assets[id]; return a && a.path ? a.path : ''; };
  const rarityTag = t => '<i class="tag" style="--tc:' + (TC[t] || TC.N) + '">' + esc(t || 'N') + '</i>';
  const ttl = (txt, cls, extra) => '<span class="ttl ' + (cls || '') + '"' + (extra ? ' style="' + extra + '"' : '') + '>' + txt + '</span>';
  function itemIcon(id) {
    const it = D.ITEMS[id]; if (!it) return '';
    const p = asset('icon_' + id) || asset('icon_' + String(id).replace(/^(u_.+)_\d$/, '$1')) || (it.art && asset('icon_' + it.art)) || '';
    return p ? '<img class="px" src="' + p + '" alt="">' : '';
  }
  function confetti(n, ox, oy, spread, base) {
    const cols = ['#ff9be6', '#5ee0ff', '#ff6b6b', '#fff', '#8dff8a', '#ffd54a']; let h = '';
    for (let i = 0; i < n; i++) h += '<i class="cf" style="left:' + ox + ';top:' + oy + 'px;background:' + cols[i % cols.length] + ';--x:' + Math.round(rnd(-spread, spread)) + 'px;--y:' + Math.round(rnd(40, spread * 1.7)) + 'px;--r:' + Math.round(rnd(-500, 500)) + 'deg;--d:' + Math.round(rnd(560, 920)) + 'ms;--dl:' + (Math.round(rnd(60, 260)) + (base || 0)) + 'ms"></i>';
    return h;
  }
  const FLAME = '<svg class="flame" viewBox="0 0 17 21" shape-rendering="crispEdges"><path fill="#fff35a" d="M8 0h2v3h2v3h2v4h2v7h-2v2h-2v2H6v-2H4v-2H2v-6h2V8h2V4h2z"/><path fill="#ff7a1f" d="M8 5h2v3h2v3h2v5h-2v2H6v-2H4v-4h2V9h2z" transform="translate(0,2)"/></svg>';

  // ---------- 場面の順番待ち（1つずつ。ガチャや宝箱の途中にレベルアップが割り込まない） ----------
  let cur = null; const Q = [];
  function pump() {
    if (cur || !Q.length || !doc || !doc.body) return;
    const sc = Q.shift(); cur = sc; sc.timers = []; sc.finished = false;
    sc.at = (ms, fn) => { const t = setTimeout(() => { if (!sc.finished) { try { fn(); } catch (e) {} } }, ms); sc.timers.push(t); return t; };
    sc.clear = () => { sc.timers.forEach(clearTimeout); sc.timers = []; };
    sc.done = () => {
      if (sc.finished) return; sc.finished = true; sc.clear();
      try { if (sc.el) sc.el.remove(); } catch (e) {}
      cur = null; setTimeout(pump, 0);
    };
    sc.close = () => {   // 少しフェードして消す
      if (sc.finished) return; if (!sc.el || reduce()) { sc.done(); return; }
      sc.el.classList.add('is-closing'); sc.clear(); sc.at(150, sc.done);
    };
    try { sc.start(); } catch (e) { sc.done(); }
  }
  function enqueue(sc) { Q.push(sc); pump(); return sc; }
  function mountEl(cls, html) {
    const el = doc.createElement('div'); el.className = 'bst ' + cls; el.setAttribute('role', 'presentation'); if (cls.indexOf('pass') >= 0) el.setAttribute('aria-hidden', 'true'); el.innerHTML = html; doc.body.appendChild(el); return el;
  }
  // 正解の演出はタップで即おわり（下の画面のボタンはそのまま押せる）。他の場面は場面ごとの「スキップ」で最後の絵へ
  if (doc) doc.addEventListener('pointerdown', () => { if (cur && cur.pass) cur.done(); else if (cur && cur.skip) cur.skip(); }, true);

  function countTo(el, from, to, start, dur, sc) {
    if (!el) return; if (reduce()) { el.textContent = fmt(to); return; }
    el.textContent = fmt(from);
    sc.at(start, () => { const t0 = performance.now(); (function step() { if (sc.finished) return; const p = Math.min(1, (performance.now() - t0) / dur), q = 1 - Math.pow(1 - p, 3); el.textContent = fmt(Math.round(from + (to - from) * q)); if (p < 1) root.requestAnimationFrame(step); })(); });
  }

  // ============ 1. 正解（1秒以内） ============
  function gaugeRows(g) {
    const s = RPG.save, ga = C.ensureGacha(s), un = C.untilNext(s), L = C.heroLevel(s.advXp), a = s.active, n = a ? a.basic.n : 0;
    const seg = (total, on) => { let h = ''; for (let i = 0; i < total; i++) h += '<i class="' + (i < on ? 'on' : '') + (i === on - 1 && on > 0 ? ' nw' : '') + '"></i>'; return h; };
    const gotT = !!(g && g.byCorrect), lvUp = !!(g && g.adv && g.adv.to > g.adv.from);
    const tOn = gotT ? C.CORRECT_PER_TICKET : ga.cnt, tTx = gotT ? 'ガチャけん ゲット！' : 'ガチャけん あと <b>' + un.ticket + '</b> もん';
    const lOn = lvUp ? 10 : (L.capped ? 10 : Math.max(0, Math.min(10, Math.round(L.into / L.need * 10)))), lTx = lvUp ? 'レベルアップ！' : (un.level == null ? 'レベル さいこう！' : 'レベル あと <b>' + un.level + '</b> もん');
    const cOn = n > 0 && n % C.ADV_UNIT === 0 ? 10 : n % C.ADV_UNIT, cTx = n > 0 && n % C.ADV_UNIT === 0 ? 'たからばこ ゲット！' : 'たからばこ あと <b>' + un.chest + '</b> もん';
    return '<div class="gp panel">' +
      '<div class="row main"><div class="ic"><img class="px" src="' + BOOST + 'ticket.png" style="width:30px" alt=""></div><div class="tx">' + tTx + '</div><div class="bar">' + seg(C.CORRECT_PER_TICKET, tOn) + '</div></div>' +
      '<div class="row lv"><div class="ic dot" style="font-size:15px;color:#7dffb0">Lv</div><div class="tx">' + lTx + '</div><div class="bar">' + seg(10, lOn) + '</div></div>' +
      '<div class="row cs"><div class="ic"><img class="px" src="' + (asset('chest_normal_closed') || 'rpg/assets/chars/chest_normal_closed.png') + '" style="width:28px" alt=""></div><div class="tx">' + cTx + '</div><div class="bar">' + seg(10, cOn) + '</div></div></div>';
  }
  function correct(g, info) {
    if (!doc || !doc.body || !g || !RPG.ok || !RPG.save) return false;
    const rm = reduce(), s = RPG.save, S = info && info.S;
    const expAfter = s.advXp, coinAfter = s.coins, expBefore = Math.max(0, expAfter - g.xp), coinBefore = Math.max(0, coinAfter - g.coin);
    const qn = S && S.queue ? Math.min(S.queue.length, (S.idx || 0) + 1) + '/' + S.queue.length : '';
    const chips = [];
    if (g.tickets) chips.push('<div class="bchip" style="--cd:360ms"><img class="px" src="' + BOOST + 'ticket.png" style="width:28px" alt="">ガチャけん <b>+' + g.tickets + '</b></div>');
    (g.drops || []).slice(0, 2).forEach((d, i) => {
      const cd = (440 + i * 80) + 'ms';
      chips.push(d.kind === 'coin' ? '<div class="bchip" style="--cd:' + cd + '"><img class="px" src="' + BOOST + 'bag.png" style="width:26px" alt="">コインぶくろ <b>+' + fmt(d.n) + '</b></div>'
        : d.kind === 'food' ? '<div class="bchip" style="--cd:' + cd + '"><img class="px" src="' + BOOST + 'meat.png" style="width:26px" alt="">エサ <b>+1</b></div>'
        : '<div class="bchip" style="--cd:' + cd + '"><img class="px" src="' + BOOST + 'ticket.png" style="width:26px;opacity:.7" alt="">けんの かけら' + (d.ticket ? ' <b>5こ！</b>' : '') + '</div>');
    });
    if (g.pet) chips.push('<div class="bchip" style="--cd:500ms"><img class="px" src="' + BOOST + 'egg.png" style="width:24px" alt="">たまごを みつけた！</div>');
    const html = '<div class="bst-scrim"></div><div class="bst-col"><div class="bst-shk">' +
      '<div class="hd"><div class="bpill">' + (qn ? 'もんだい ' + qn : 'せいかい') + '</div>' +
      '<div class="cn g" id="bstPE" style="margin-left:auto"><span class="l">EXP</span><span class="vv" id="bstVE">' + fmt(expBefore) + '</span></div>' +
      '<div class="cn g" id="bstPC" style="--gd:820ms"><img class="px" src="rpg/assets/items/coin.png" style="width:20px" alt=""><span class="vv" id="bstVC">' + fmt(coinBefore) + '</span></div></div>' +
      gaugeRows(g) + '</div>' +
      '<div class="rays conic"></div>' +
      '<div class="sei"><div class="ring"></div>' + ttl('せいかい！', 'gr big') + '</div>' +
      '<div class="nums nE" id="bstNE" style="animation:none">' + ttl('けいけんち EXP', 'sm') + '<br>' + ttl('+<span id="bstCE">0</span>') + '</div>' +
      '<div class="nums nC" id="bstNC" style="animation:none"><img class="px" src="rpg/assets/items/coin.png" style="width:44px" alt="">' + ttl('+<span id="bstCC">0</span>') + '</div>' +
      confetti(rm ? 0 : 26, '50%', 270, 170) +
      (g.mult > 1 ? '<div class="combo"><div class="in">' + FLAME + '<span class="t1">' + g.combo + 'れんぞく！</span>' + ttl('×' + g.mult, '') + '</div></div>' : '') +
      '<div class="bchips">' + chips.join('') + '</div>' +
      '<div class="flash"></div></div>';
    const sc = { pass: true, start() {
      const el = sc.el = mountEl('pass bst-end', html);
      const q = id => el.querySelector('#' + id);
      // 数字が飛んでいく先（上の EXP・コインの札）をはかってから動かす
      const flyTo = (numEl, pillEl) => { const a = numEl.getBoundingClientRect(), b = pillEl.getBoundingClientRect(); numEl.style.setProperty('--tx', Math.round(b.left + b.width / 2 - (a.left + a.width / 2)) + 'px'); numEl.style.setProperty('--ty', Math.round(b.top + b.height / 2 - (a.top + a.height / 2)) + 'px'); };
      flyTo(q('bstNE'), q('bstPE')); flyTo(q('bstNC'), q('bstPC'));
      q('bstNE').style.animation = ''; q('bstNC').style.animation = '';
      if (rm) { q('bstNE').style.animation = 'none'; q('bstNC').style.animation = 'none'; q('bstNE').style.transform = 'none'; q('bstNC').style.transform = 'none'; }
      countTo(q('bstCE'), 0, g.xp, 150, 380, sc); countTo(q('bstCC'), 0, g.coin, 220, 380, sc);
      countTo(q('bstVE'), expBefore, expAfter, 760, 160, sc); countTo(q('bstVC'), coinBefore, coinAfter, 820, 160, sc);
      if (!rm) {
        snd('kira'); sc.at(130, () => snd('doba')); sc.at(300, () => snd('uoo'));
        const fs = doc.getElementById('quiz-feedback-screen');
        if (fs && fs.animate) { try { fs.animate({ transform: ['translate(0,0)', 'translate(3px,-2px)', 'translate(-3px,2px)', 'translate(2px,2px)', 'translate(-2px,-1px)', 'translate(0,0)'] }, { duration: 300, delay: 120 }); } catch (e) {} }
      }
      sc.at(rm ? 800 : 930, sc.done);
    } };
    enqueue(sc);
    return true;
  }

  // ============ 5. レベルアップ（1.5秒で最後の絵。ボタンかタップで閉じる） ============
  function statsBA(g) {
    try {
      const s = RPG.save, jid = g.job && g.job.id || s.job;
      const sv = Object.assign({}, s, { advXp: Math.max(0, s.advXp - g.xp), jobXp: Object.assign({}, s.jobXp) }); sv.jobXp[jid] = Math.max(0, (s.jobXp[jid] || 0) - g.xp);
      const b = M.statsWith(sv, s.equip), a = M.statsWith(s, s.equip);
      return [['こうげき', b.atk, a.atk], ['ぼうぎょ', b.def, a.def], ['HP', b.maxHp, a.maxHp]];
    } catch (e) { return []; }
  }
  function levelUp(g) {
    if (!doc || !doc.body || !RPG.save) return false;
    const s = RPG.save, up = !!(g.adv && g.adv.to > g.adv.from), jid = g.job && g.job.id || s.job;
    const skills = g.job && g.job.to > g.job.from ? D.SKILLS_OF[jid].filter(k => k.lv > g.job.from && k.lv <= g.job.to) : [];
    if (!up && !skills.length) return false;
    const rows = up ? statsBA(g) : [], hp = asset('hero_' + jid + '_win') || asset('hero_warrior_win') || 'rpg/assets/chars/hero_warrior_win.png';
    const k0 = skills[0], sk = k0 ? '<div class="lsk panel" style="top:' + (rows.length ? '590px' : '430px') + '"><i class="tag new">NEW!</i><div><div style="font-size:13px;color:#c9d6ff">あたらしい わざを おぼえた！</div>' + ttl(esc(k0.ruby || k0.name), '', 'font-size:24px') + '<div style="font-size:12px;color:#c9d6ff;margin-top:2px">' + esc(M.skillText ? M.skillText(k0, g.job.to) : '') + '</div></div></div>' : '';
    const html = '<div class="bst-col">' +
      '<div class="lrays conic"></div>' +
      '<div class="lt">' + ttl(up ? 'レベルアップ！' : 'あたらしい わざ！', 'big') + '</div>' +
      (up ? '<div class="lnum"><span class="dot" style="font-size:20px;color:#9fb0ee">Lv</span><span class="o">' + g.adv.from + '</span><span class="tri">▶</span><span class="n">' + g.adv.to + '</span></div>' : '') +
      '<img class="px lhero" src="' + hp + '" alt="">' +
      (rows.length ? '<div class="lst panel"><h4>つよさが あがった！</h4>' + rows.map(r => '<div class="sr"><span>' + r[0] + '</span><span class="a">' + fmt(r[1]) + '</span><span style="color:#ffd54a">▶</span><span class="b">' + fmt(r[2]) + '</span><span class="p">+' + fmt(r[2] - r[1]) + '</span></div>').join('') + '</div>' : '') +
      sk +
      '<div class="lbtn"><button type="button" class="btn" id="bstOK">つぎへ</button></div>' +
      '<div class="flash" style="--fd:80ms"></div>' + confetti(reduce() ? 0 : 22, '50%', 300, 190) + '</div>';
    const sc = { start() {
      const el = sc.el = mountEl('modal', html);
      const ok = el.querySelector('#bstOK'); ok.onclick = () => sc.close();
      snd('level'); sc.at(500, () => snd('uoo'));
      sc.skip = () => { sc.skip = null; el.classList.add('lv-final'); };   // 1回目のタップで最後の絵（すべて表示）
      sc.at(7000, () => sc.close());
    } };
    enqueue(sc);
    return true;
  }

  // ============ 4. ペットとの出会い ============
  function petName(id) { const p = root.RPGLife && root.RPGLife.PETS.find(x => x.id === id); return p ? p.name : id; }
  function petArt(id, xp) { return root.RPGPetArt ? root.RPGPetArt.svg(id, xp, false) : '<span class="pet-portrait pet-egg">🥚</span>'; }
  function pet(id) {
    if (!doc || !doc.body || !id) return false;
    (RPG.boost.shown = RPG.boost.shown || {})[id] = 1;
    const have = (RPG.save && RPG.save.life && RPG.save.life.pets) || {}, ids = (D.PET_IDS || []), n = ids.filter(x => have[x]).length;
    const cells = ids.map(x => have[x]
      ? '<div class="zc ' + (x === id ? 'nw' : '') + '">' + (x === id ? '<i class="nwt">NEW!</i>' : '') + petArt(x, have[x].xp || 10) + '<span class="dot" style="font-size:11px">' + esc(petName(x)) + '</span></div>'
      : '<div class="zc sil">' + petArt(x, 10) + '<span>? ? ?</span></div>').join('');
    const sparks = [[60, 90], [320, 130], [40, 300], [330, 280], [190, 60]].map((p, i) => '<img class="px spk" src="' + BOOST + 'spark.png" style="left:' + p[0] + 'px;top:' + p[1] + 'px;animation-delay:' + (i * 180) + 'ms" alt="">').join('');
    const html = '<div class="bst-col"><div class="pt">' + ttl('あたらしい ペット！') + '</div><div id="bstPA">' +
      '<div class="paura"></div><div class="pegg" id="bstEgg"><img class="px on" src="' + BOOST + 'egg.png" alt=""><img class="px" src="' + BOOST + 'egg_c1.png" alt=""><img class="px" src="' + BOOST + 'egg_c2.png" alt=""><img class="px" src="' + BOOST + 'egg_c3.png" alt=""></div>' +
      '<div class="phint" id="bstHint">もうすぐ うまれるよ…</div></div>' + sparks +
      '<div id="bstPB" hidden><div class="pborn sm">' + petArt(id, 10) + '</div><div class="pname">' + ttl('なかまに なった！') + '<div class="nm"><i class="tag new">NEW!</i>' + esc(petName(id)) + '</div><small>ずかんに とうろくしたよ</small></div></div>' +
      '<div class="zk" id="bstZK" hidden><div class="zh"><span>ペットずかん</span><b>' + n + ' / ' + ids.length + '</b></div><div class="zg">' + cells + '</div><div class="zn">まだ みつけていない ペットは くろい かげ</div></div>' +
      '<div class="lbtn" id="bstPBtn" hidden style="animation:none;bottom:22px"><button type="button" class="btn" id="bstOK">とじる</button></div>' +
      '<div class="flash" id="bstFl" style="display:none"></div></div>';
    const sc = { start() {
      const el = sc.el = mountEl('modal', html), q = x => el.querySelector(x);
      const egg = q('#bstEgg'), imgs = egg.querySelectorAll('img'), hint = q('#bstHint');
      const setImg = i => imgs.forEach((m, k) => m.classList.toggle('on', k === i));
      const reveal = () => {
        sc.clear(); q('#bstPA').hidden = true; q('#bstPB').hidden = false; q('#bstZK').hidden = false; q('#bstPBtn').hidden = false;
        const fl = q('#bstFl'); if (!reduce() && !sc.revealed) { fl.style.display = ''; fl.style.setProperty('--fd', '0ms'); } sc.revealed = true;
        snd('pet'); sc.at(8000, () => sc.close());
      };
      sc.skip = () => { sc.skip = null; reveal(); };
      q('#bstOK').onclick = () => sc.close();
      if (reduce()) { reveal(); return; }
      snd('kira'); egg.classList.add('w1');
      sc.at(500, () => { setImg(1); egg.className = 'pegg w2'; hint.textContent = 'ひびが はいった…'; snd('doba'); });
      sc.at(1000, () => { setImg(2); egg.className = 'pegg w3'; hint.textContent = 'ひかりが あふれる…！'; });
      sc.at(1500, () => { setImg(3); });
      sc.at(1700, () => { sc.skip = null; reveal(); });
    } };
    enqueue(sc);
    return true;
  }

  // ============ 2. ガチャ ============
  function gachaCard(r, i) {
    const t = r.tier || 'N', tag = r.dup ? '<i class="tag dup">ダブり</i>' : '<i class="tag new">NEW!</i>';
    const pw = r.dup ? '<span class="q">かさね +' + r.stack + '<br>パワーアップ！</span>' : '<span class="pw">つよさ ' + (r.delta > 0 ? '↑+' + fmt(r.delta) : fmt(r.pw)) + '</span>';
    return '<div class="gc" style="--tc:' + (TC[t] || TC.N) + ';--cd:' + Math.min(900, 200 + i * 60) + 'ms"><div class="r1">' + rarityTag(t) + tag + '</div><div class="r2">' + itemIcon(r.item) + '<span class="nm">' + esc(r.name) + '</span></div>' + pw +
      (r.over ? '<small>ランクアップ！</small>' : r.equipped ? '<small>そうびしたよ</small>' : '') + (r.pet ? '<small>たまごに であった！</small>' : '') + '</div>';
  }
  function gacha(results, opts) {
    if (!doc || !doc.body || !results || !results.length) return false;
    opts = opts || {};
    const best = results.slice().sort((a, b) => (TI[b.tier] || 0) - (TI[a.tier] || 0) || (b.delta || 0) - (a.delta || 0))[0], bt = best.tier || 'N', bi = TI[bt] || 0, col = TC[bt] || TC.N;
    const left = RPG.save ? C.ensureGacha(RPG.save).tickets : 0;
    const dots = ['N', 'R', 'SR', 'SSR', 'UR'].map(t => '<div class="d' + (t === bt ? ' on' : '') + '" style="--c:' + (t === 'UR' ? 'conic-gradient(#ff5a5a,#ffd24d,#7dff7d,#4de0ff,#8a7dff,#ff5a5a)' : TC[t]) + '"><i></i>' + t + '</div>').join('');
    const rest = results.filter(r => r !== best);
    const html = '<div class="bst-col" style="--tc:' + col + '">' +
      '<div class="gtop"><span>' + ttl('ガチャ') + '</span><div class="tk"><img class="px" src="' + BOOST + 'ticket.png" alt=""><span>× ' + left + '</span></div></div>' +
      '<div id="bstG1">' + (bi >= 2 ? '<div class="grays conic"></div>' : '') + '<div class="gglow"></div>' +
      '<div class="gstage"><div class="gcap" id="bstCap"><div class="cu"></div><div class="cd"></div></div></div>' +
      (bi >= 2 ? confetti(reduce() ? 0 : 26, '50%', 210, 200, 1250) : '') + '<div class="gtier" id="bstTier" hidden>' + ttl(esc(bt) + '！', bi >= 4 ? 'rb big' : bi === 3 ? 'ssr big' : bi === 2 ? 'sr big' : 'r big') + '</div>' +
      '<div class="gcols"><div>ひかりの いろで レアど が わかる！</div><div class="dots">' + dots + '</div></div>' + (bi >= 3 ? '<div class="flash" id="bstFl" style="display:none;--fd:0ms"></div>' : '') + '</div>' +
      '<div class="gres" id="bstG2" hidden><div class="hd2">' + ttl('けっか！ ' + results.length + 'こ ゲット！') + '</div>' +
      '<div class="gscroll"><div class="gtop2" style="--tc:' + col + '"><div class="im">' + itemIcon(best.item) + '</div><div><div>' + rarityTag(bt) + (best.dup ? '<i class="tag dup">ダブり</i>' : '<i class="tag new">NEW!</i>') + '</div><div class="nm">' + esc(best.name) + '</div>' +
      (best.dup ? '<div class="up">かさね +' + best.stack + '</div>' : '<small>つよさ</small><div class="up">' + (best.delta > 0 ? '↑+' + fmt(best.delta) : fmt(best.pw)) + '</div>') + '</div></div>' +
      (rest.length ? '<div class="ggrid">' + rest.map((r, i) => gachaCard(r, i)).join('') + '</div>' : '') + '</div>' +
      '<div class="btns">' + (left > 0 ? '<button type="button" class="btn" id="bstAgain">もういちど ひく <small style="font-family:var(--bf);font-size:14px">ガチャけん ×' + left + '</small></button>' : '') + '<button type="button" class="btn alt" id="bstOK">とじる</button></div></div>' +
      '<div class="tapnote" id="bstNote">タップで スキップ</div></div>';
    const sc = { start() {
      const el = sc.el = mountEl('modal', html), q = x => el.querySelector(x);
      const cap = q('#bstCap');
      const showRes = () => {
        sc.clear(); sc.skip = null; q('#bstG1').hidden = true; q('#bstG2').hidden = false; q('#bstNote').hidden = true; snd(bi >= 2 ? 'reward' : 'kira');
      };
      cap.style.setProperty('--tc', col); cap.querySelector('.cu').style.background = bt === 'UR' ? 'linear-gradient(90deg,#ff5a5a,#ffd24d,#4aff9a,#4aa3ff,#b062ff)' : col;
      sc.skip = showRes;
      q('#bstOK').onclick = () => { sc.close(); results.filter(r => r.pet).forEach(r => pet(r.pet)); };
      const ag = q('#bstAgain'); if (ag) ag.onclick = () => { sc.done(); results.filter(r => r.pet).forEach(r => pet(r.pet)); if (opts.again) opts.again(); };
      if (reduce()) { showRes(); return; }
      snd('decide');
      sc.at(1250, () => { cap.classList.add('open'); q('#bstTier').hidden = false; snd(bi >= 3 ? 'ssr' : bi === 2 ? 'rare' : 'kira'); const fl = q('#bstFl'); if (fl) fl.style.display = ''; });
      sc.at(2500, showRes);
    } };
    enqueue(sc);
    return true;
  }

  // ============ 3. 宝箱 ============
  function chestTile(x, i) {
    const t = x.tier || (x.kind === 'item' ? 'N' : x.kind === 'food' ? 'N' : 'R');
    let ic, pw;
    if (x.kind === 'item') {
      ic = itemIcon(x.id);
      pw = x.dup ? '<span class="q">かさね +' + (x.stack || 1) + '<br>パワーアップ！</span>' : '<span class="pw">つよさ ' + (x.delta > 0 ? '↑+' + fmt(x.delta) : '+0') + '</span>';
    } else if (x.kind === 'coin') { ic = '<img class="px" src="' + BOOST + 'bag.png" alt="">'; pw = '<span class="q">+' + fmt(x.qty) + '</span>'; }
    else if (x.id === 'food') { ic = '<img class="px" src="' + BOOST + 'meat.png" alt="">'; pw = '<span class="q">×' + fmt(x.qty) + '</span>'; }
    else { const p = asset('icon_ore_1') || asset('icon_ore_6'); ic = p ? '<img class="px" src="' + p + '" alt="">' : ''; pw = '<span class="q">×' + fmt(x.qty) + '</span>'; }
    return '<div class="gc big" style="--tc:' + (TC[t] || TC.N) + ';--cd:' + Math.min(900, 150 + i * 90) + 'ms"><div class="r1">' + rarityTag(t) + (x.kind === 'item' ? (x.dup ? '<i class="tag dup">UP!</i>' : '<i class="tag new">NEW!</i>') : '') + '</div><div class="r2">' + ic + '<span class="nm">' + esc(x.name) + '</span></div>' + pw + '</div>';
  }
  function chest(view) {
    if (!doc || !doc.body || !view || !view.items) return false;
    const items = view.items, eq = items.filter(x => x.kind === 'item').slice(0, 3), n = Math.max(1, eq.length);
    const top = items.reduce((m, x) => Math.max(m, TI[x.tier] || 0), 0);
    const cimg = (open, boss) => asset('chest_' + (boss ? 'boss' : 'normal') + '_' + (open ? 'open' : 'closed')) || 'rpg/assets/chars/chest_' + (boss ? 'boss' : 'normal') + '_' + (open ? 'open' : 'closed') + '.png';
    const chests = (eq.length ? eq : [{ tier: 'R' }]).map((x, i) => { const t = x.tier || 'R', boss = (TI[t] || 0) >= 3; return '<div class="cch" id="bstCh' + i + '" style="--tc:' + (TC[t] || TC.R) + '">' + rarityTag(t) + '<img class="px cl" src="' + cimg(false, boss) + '" alt=""><img class="px op" src="' + cimg(true, boss) + '" alt=""></div>'; }).join('');
    const mini = (eq.length ? eq : [{ tier: 'R' }]).map(x => { const boss = (TI[x.tier || 'R'] || 0) >= 3; return '<img class="px" src="' + cimg(true, boss) + '" alt="">'; }).join('');
    const html = '<div class="bst-col"><div id="bstC1"><div class="ct">' + ttl('たからばこ！', 'big') + '<p>たからばこが ' + n + 'こ もらえるよ！</p></div><div class="cchests">' + chests + '</div>' +
      '<div class="tapnote">タップで スキップ</div></div>' +
      '<div class="cres" id="bstC2" hidden><div class="hd2">' + ttl('たからばこ ゲット！') + '</div><div class="cmini">' + mini + '</div>' +
      '<div class="gscroll"><div class="ggrid">' + items.map((x, i) => chestTile(x, i)).join('') + '</div></div>' +
      '<div class="btns"><button type="button" class="btn" id="bstOK">ぜんぶ もらう！</button></div></div>' + confetti(reduce() ? 0 : 30, '50%', 230, 190, 600) + '</div>';
    const sc = { start() {
      const el = sc.el = mountEl('modal', html), q = x => el.querySelector(x);
      const showRes = () => { sc.clear(); sc.skip = null; q('#bstC1').hidden = true; q('#bstC2').hidden = false; snd(top >= 2 ? 'reward' : 'chest'); };
      q('#bstOK').onclick = () => sc.close();
      sc.skip = showRes;
      if (reduce()) { showRes(); return; }
      snd('chest');
      for (let i = 0; i < n; i++) {
        sc.at(250 + i * 350, () => { const c = q('#bstCh' + i); if (c) c.classList.add('shk'); });
        sc.at(650 + i * 350, () => { const c = q('#bstCh' + i); if (c) { c.classList.remove('shk'); c.classList.add('open'); } snd('kira'); });
      }
      sc.at(900 + n * 350 + 450, showRes);
    } };
    enqueue(sc);
    return true;
  }

  // ---------- 外から呼ぶ入口 ----------
  const boost = RPG.boost = {
    shown: {}, correct, levelUp, pet, gacha, chest,
    // rpg-ui.js の RPG.onGain から：正解だけ派手に。そのあとにレベルアップ・ペット。まちがい・わかんないは今までの小さな表示のまま
    onGain(g, info) {
      if (!g || !info) return false;
      if (!info.ok) return false;
      correct(g, info); levelUp(g); if (g.pet) pet(g.pet);
      return true;
    },
    // 結果画面：ボス撃破などで出会ったペット（1問ごとの出会いは正解の直後に済んでいる）
    petsOfResult(res) { (res && res.pets || []).filter(id => !boost.shown[id]).forEach(id => pet(id)); },
    skip() { if (cur) { if (cur.pass) cur.done(); else if (cur.skip) cur.skip(); } },
    busy: () => !!cur || Q.length > 0,
    reset() { Q.length = 0; if (cur) cur.done(); }
  };
  RPG.onGain = (g, info) => boost.onGain(g, info);
})(typeof self !== 'undefined' ? self : this);
