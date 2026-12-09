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

  // ============ 2. ガチャ（段階昇格） ============
  // ①レバーをタップ → どれも同じ「ふつうのカプセル」が落ちる ②ふるえて 白→青(R)→紫(SR)→金(SSR)→虹(UR) と化ける（当選レア度で止まる）
  // ③タップで開ける → レア度の文字 → 装備の絵と名前・NEW!・つよさのカウントアップ。結果は③まで DOM にも出さない（results は閉じた中だけで持つ）。
  const STAGE_SND = ['decide', 'kira', 'rare', 'uoo'];
  const STAGE_RC = ['rgba(255,255,255,0)', 'rgba(74,163,255,.5)', 'rgba(176,98,255,.5)', 'rgba(255,190,40,.55)', 'rgba(255,125,224,.55)'];
  const STAGE_COL = ['#f6f8ff', '#4aa3ff', '#b062ff', '#ffb300', '#ff7de0'];
  function gachaCard(r, i) {
    const t = r.tier || 'N', tag = r.dup ? '<i class="tag dup">ダブり</i>' : '<i class="tag new">NEW!</i>';
    const pw = r.dup ? '<span class="q">かさね +' + r.stack + '<br>パワーアップ！</span>' : '<span class="pw">つよさ ' + (r.delta > 0 ? '↑+' + fmt(r.delta) : fmt(r.pw)) + '</span>';
    return '<div class="gc' + (r.shiny ? ' shiny' : '') + '" style="--tc:' + (TC[t] || TC.N) + ';--cd:' + Math.min(900, 200 + i * 60) + 'ms"><div class="r1">' + rarityTag(t) + tag + '</div><div class="r2">' + itemIcon(r.item) + '<span class="nm">' + esc(r.name) + '</span></div>' + pw +
      (r.shiny ? '<small class="shiny">✨ かがやき版！</small>' : '') + (r.over ? '<small>ランクアップ！</small>' : r.equipped ? '<small>そうびしたよ</small>' : '') + (r.pet ? '<small>たまごに であった！</small>' : '') + '</div>';
  }
  const gSortAsc = list => list.slice().sort((a, b) => (TI[a.tier] || 0) - (TI[b.tier] || 0) || (a.delta || 0) - (b.delta || 0));
  // ガチャマシン（自作のSVG）：透明ドームにいろいろな色のカプセル・ハンドル・取り出し口
  const GMACH = (() => {
    const cols = ['#ff6b6b', '#4aa3ff', '#ffd54a', '#7dff7d', '#b062ff', '#ff9be6', '#5ee0ff', '#ff9a3c'], pos = [[78, 150], [112, 156], [146, 152], [172, 140], [66, 118], [100, 126], [134, 122], [166, 108], [84, 92], [118, 94], [150, 84], [96, 62], [128, 58], [112, 34]];
    const caps = pos.map((p, i) => { const c = cols[i % cols.length], x = p[0], y = p[1], r = 17; return '<g transform="rotate(' + (i * 37 % 90 - 45) + ' ' + x + ' ' + y + ')"><path d="M' + (x - r) + ' ' + y + 'a' + r + ' ' + r + ' 0 0 1 ' + 2 * r + ' 0z" fill="' + c + '"/><path d="M' + (x - r) + ' ' + y + 'a' + r + ' ' + r + ' 0 0 0 ' + 2 * r + ' 0z" fill="#f4efe0"/><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="none" stroke="rgba(0,0,0,.3)" stroke-width="2"/></g>'; }).join('');
    return '<div class="gmach" id="gMach"><svg viewBox="0 0 240 300" width="240" height="300" aria-hidden="true"><defs><clipPath id="gdome"><circle cx="120" cy="100" r="86"/></clipPath></defs>' +
      '<rect x="40" y="276" width="160" height="16" rx="6" fill="#7a1208"/><rect x="52" y="172" width="136" height="108" rx="14" fill="#d8281a" stroke="#7a1208" stroke-width="5"/>' +
      '<g clip-path="url(#gdome)"><rect x="30" y="20" width="180" height="170" fill="#1a2a62" fill-opacity=".55"/>' + caps + '</g>' +
      '<circle cx="120" cy="100" r="88" fill="#bfe6ff" fill-opacity=".18" stroke="#e8f4ff" stroke-width="5"/><path d="M62 70a68 68 0 0 1 40-38" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="7" stroke-linecap="round"/>' +
      '<rect x="92" y="240" width="56" height="30" rx="7" fill="#2a0a06" stroke="#7a1208" stroke-width="3"/>' +
      '<g class="gh" id="gHandle"><circle cx="120" cy="207" r="22" fill="#fff3b0" stroke="#7a4a00" stroke-width="4"/><rect x="113" y="186" width="14" height="42" rx="7" fill="#ff7a5a" stroke="#7a1208" stroke-width="3"/></g></svg></div>';
  })();
  function gachaStart(opts) {
    if (!doc || !doc.body) return false;
    opts = opts || {};
    const n = Math.max(1, Math.floor(opts.n) || 1), log = RPG.boost.gachaLog = RPG.boost.gachaLog || [];
    const tickets = () => RPG.save ? C.ensureGacha(RPG.save).tickets : 0, pityLine = () => { if (!RPG.save) return ''; const k = C.pityLeft(RPG.save); return k > 0 ? 'あと ' + k + ' 回 ひくと、つぎは SSR かくてい！' : 'つぎの 1回は SSR かくてい！'; };
    const html = '<div class="bst-col">' +
      '<div class="gtop"><span>' + ttl('ガチャ') + '</span><div class="tk"><img class="px" src="' + BOOST + 'ticket.png" alt=""><span id="gTix">× ' + tickets() + '</span></div></div>' +
      '<div class="gstage" id="gStage"><div class="grays conic" id="gRays"></div><div class="gglow" id="gGlow"></div>' +
      GMACH + '<div class="gcap" id="gCap"><div class="cu"></div><div class="cd"></div></div><div class="gmany" id="gMany" hidden></div>' +
      '</div><div class="gdark" id="gDark"></div><div id="gFx" style="position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4"></div>' +
      '<div class="gmsg blink" id="gMsg">レバーを タップ！<small>' + esc(pityLine()) + '</small></div>' +
      '<button type="button" class="glever" id="gLever"><i class="kn"></i>' + (n > 1 ? n + 'こ まわす！' : 'まわす！') + '</button>' +
      '<div id="gTop"></div><div id="gCard"></div><div class="gbtns" id="gBtns" hidden></div></div>';
    const sc = { start() {
      const el = sc.el = mountEl('modal', html), q = x => el.querySelector(x);
      const cap = q('#gCap'), fx = q('#gFx'), msg = q('#gMsg'), glow = q('#gGlow'), rays = q('#gRays'), dark = q('#gDark'), btns = q('#gBtns');
      let st = 'lever', results = null, order = [], idx = 0, cur = null, fast = false, ended = false, t0 = 0;
      const setMsg = (t, sub, blink) => { msg.innerHTML = esc(t) + (sub ? '<small>' + esc(sub) + '</small>' : ''); msg.classList.toggle('blink', !!blink); msg.hidden = !t; };
      const finish = () => { if (ended) return; ended = true; if (results && opts.onEnd) { try { opts.onEnd(results); } catch (e) {} } };
      const d0 = sc.done; sc.done = () => { finish(); d0(); };
      const petsAfter = () => (results || []).filter(r => r.pet).forEach(r => pet(r.pet));
      const flashAt = strong => { if (reduce()) return; const f = doc.createElement('div'); f.className = 'flash' + (strong ? '' : ' sm'); f.style.setProperty('--fd', '0ms'); fx.appendChild(f); sc.at(900, () => f.remove()); };
      const puff = k => { if (reduce()) return; const p = doc.createElement('i'); p.className = 'gpuff'; p.style.setProperty('--pc', STAGE_COL[k]); q('#gStage').appendChild(p); sc.at(520, () => p.remove()); };
      const LIGHT = ['#ffffff', '#4aa3ff', '#b062ff', '#ffc62e', '#ff7de0'];
      const setLight = k => {
        let l = q('#gLight'); if (!l) { l = doc.createElement('div'); l.id = 'gLight'; l.className = 'glight'; q('#gStage').insertBefore(l, cap); }
        l.style.setProperty('--lc', LIGHT[k]); l.classList.add('on'); l.classList.toggle('rb', k === 4);
        glow.style.setProperty('--gc', STAGE_COL[k]); glow.classList.add('on'); rays.style.setProperty('--rc', STAGE_RC[k]); rays.classList.add('soft');
      };
      const promote = k => { setLight(k); if (k === 4) dark.classList.remove('on'); puff(k); flashAt(false); snd(STAGE_SND[k - 1] || 'kira'); };
      const toReady = () => {
        sc.clear(); st = 'ready'; cap.classList.add('here'); if (!reduce()) cap.classList.add('rdy');
        setMsg('タップで あける！', '', true); cur.tReady = Math.round(performance.now() - t0);
      };
      // 開ける前：どのレア度でも同じ見た目・同じ動き（色・ふるえ・光で当たりがわからない）
      function playOne(out) {
        const r = order[idx], ti = Math.max(0, TI[r.tier] || 0), rm = reduce();
        cur = { r, ti, tier: r.tier }; if (!out) t0 = performance.now(); st = 'prep'; log.push(cur);
        q('#gMany').hidden = true; glow.classList.remove('on'); rays.classList.remove('on', 'soft'); const l0 = q('#gLight'); if (l0) l0.remove();
        cap.className = 'gcap'; cap.hidden = false; void cap.offsetWidth;
        cap.classList.add(out ? 'out' : 'drop'); if (fast || rm) cap.classList.add('quick');
        setMsg(order.length > 1 ? 'のこり ' + (order.length - idx) + 'こ' : '', '', false);
        sc.at(rm ? 80 : fast ? 290 : 600, toReady);
        sc.skip = () => { if (st === 'prep') { sc.clear(); toReady(); } else if (st === 'ready') openCap(); else if (st === 'open') showAll(); else if (st === 'bulkready') bulkNext(); };
      }
      // 開けたあと：中から光があふれ、白→青→紫→金→虹と上がって、当選レア度で止まる
      function openCap() {
        if (st !== 'ready') return; st = 'open'; const r = cur.r, ti = cur.ti, rm = reduce(), quick = fast && ti <= 1; cur.tOpen = Math.round(performance.now() - t0);
        cap.classList.remove('rdy'); cap.classList.add('open'); setMsg('', '', false);
        const fake = !rm && ti >= 2 && (opts.fake != null ? !!opts.fake : Math.random() < (RPG.boost.fakeRate == null ? 0.2 : RPG.boost.fakeRate)); cur.fake = fake;
        sc.at(0, () => { setLight(0); snd('doba'); flashAt(false); });
        let t = rm ? 0 : quick ? 180 : 320;
        for (let k = 1; k <= ti; k++) {
          const kk = k;
          if (rm) { t += 200; sc.at(t, () => setLight(kk)); continue; }
          t += quick ? 120 : 300 + 100 * (k - 1);
          if (k === ti && fake) t += 400;
          if (k === 4) { sc.at(t, () => { dark.classList.add('on'); snd('doba'); }); t += 550; }
          sc.at(t, () => promote(kk)); t += 80;
        }
        t += rm ? 100 : quick ? 80 : 200;
        sc.at(t, reveal); sc.at(t + (rm ? 0 : 380), showCard); sc.at(t + (rm ? 200 : 1500), showAll);
        sc.skip = () => { if (st === 'open') showAll(); };
      }
      function reveal() {
        if (q('#gTop').firstChild) return; const r = cur.r, ti = cur.ti, rm = reduce(); dark.classList.remove('on'); setLight(ti);
        if (ti >= 2) rays.classList.add('on'); cur.tTier = Math.round(performance.now() - t0);
        snd(ti >= 3 ? 'ssr' : ti === 2 ? 'rare' : 'kira'); if (ti >= 3) flashAt(true);
        if (ti >= 2 && !rm) { const h = confetti(ti === 4 ? 44 : ti === 3 ? 30 : 14, '50%', 330, ti === 4 ? 240 : 190, 120), w = doc.createElement('div'); w.innerHTML = h; while (w.firstChild) fx.appendChild(w.firstChild); }
        q('#gTop').innerHTML = '<div class="gtier" style="position:absolute;left:0;right:0;top:' + (r.shiny ? 4 : 56) + 'px">' + ttl(esc(r.tier) + '！', ti >= 4 ? 'rb big' : ti === 3 ? 'ssr big' : ti === 2 ? 'sr big' : 'r big') + (r.shiny ? '<div class="gshiny">✨ かがやき！ ✨</div>' : '') + '</div>';
        sc.at(rm ? 0 : 150, () => cap.classList.add('gone'));
      }
      function showCard() {
        const r = cur.r, col = TC[r.tier] || TC.N, same = !(r.to > r.from), dup = !!r.dup;
        const pwl = dup ? 'かさね +' + r.stack + (same ? '' : '　つよさ ' + fmt(r.from) + ' <i>▶</i><b id="gPw">' + fmt(r.from) + '</b>') : same ? 'つよさ ' + fmt(r.to) + '（そうびは そのまま）' : 'つよさ ' + fmt(r.from) + ' <i>▶</i><b id="gPw">' + fmt(r.from) + '</b>';
        q('#gCard').innerHTML = '<div class="gcard' + (r.shiny ? ' shiny' : '') + '" style="--tc:' + col + '"><div class="r1">' + rarityTag(r.tier) + (dup ? '<i class="tag dup">かさね</i>' : '<i class="tag new">NEW!</i>') + '</div><div class="im">' + itemIcon(r.item) + '</div><div class="nm">' + esc(r.name) + '</div><div class="pwl">' + pwl + '</div>' +
          (r.shiny ? '<div class="sub shiny">✨ かがやき版！ 色ちがいが ずかんに のったよ</div>' : '') + (r.over ? '<div class="sub">ランクアップ！</div>' : r.equipped ? '<div class="sub">そうびしたよ！</div>' : '') + (r.pityHit ? '<div class="sub">てんじょう ボーナス！</div>' : '') + (r.pet ? '<div class="sub">たまごに であった！</div>' : '') + '</div>';
        const pw = q('#gPw'); if (pw) countTo(pw, r.from, r.to, 250, 800, sc);
      }
      function showAll() {
        if (st === 'result' || st === 'sum') return; sc.clear(); st = 'result';
        if (cur) { reveal(); if (!q('#gCard').firstChild) showCard(); const pw = q('#gPw'); if (pw) pw.textContent = fmt(cur.r.to); cap.classList.add('gone'); cur.tReveal = Math.round(performance.now() - t0); }
        sc.skip = null; const left = tickets(), last = idx >= order.length - 1;
        btns.hidden = false;
        if (order.length > 1 && !last) btns.innerHTML = '<button type="button" class="btn" id="gNext">つぎへ（のこり ' + (order.length - idx - 1) + 'こ）</button>';
        else if (order.length > 1) btns.innerHTML = '<button type="button" class="btn" id="gSum">けっかを みる</button>';
        else btns.innerHTML = (left > 0 ? '<button type="button" class="btn" id="gAgain">もういちど ひく <small style="font-family:var(--bf);font-size:14px">ガチャけん ×' + left + '</small></button>' : '') + '<button type="button" class="btn alt" id="gOK">とじる</button>';
        const b = x => q(x);
        if (b('#gNext')) b('#gNext').onclick = bulkNext; if (b('#gSum')) b('#gSum').onclick = summary;
        if (b('#gOK')) b('#gOK').onclick = () => { sc.close(); petsAfter(); };
        if (b('#gAgain')) b('#gAgain').onclick = () => { sc.done(); petsAfter(); if (opts.again) opts.again(); };
      }
      function bulkNext() {
        if (st === 'bulkready') { idx = 0; } else idx++;
        if (idx >= order.length) { summary(); return; }
        q('#gCard').innerHTML = ''; q('#gTop').innerHTML = ''; btns.hidden = true; fast = idx > 0; playOne();
      }
      function summary() {
        sc.clear(); st = 'sum'; sc.skip = null; const ga = q('.gall'); if (ga) ga.remove(); const best = order[order.length - 1], bt = best.tier || 'N', rest = order.slice(0, -1).reverse(), col = TC[bt] || TC.N, left = tickets();
        const box = doc.createElement('div'); box.className = 'gsum';
        box.innerHTML = '<div class="hd2" style="text-align:center;margin-bottom:8px">' + ttl('けっか！ ' + order.length + 'こ ゲット！') + '</div>' +
          '<div class="gscroll"><div class="gtop2" style="--tc:' + col + '"><div class="im">' + itemIcon(best.item) + '</div><div><div>' + rarityTag(bt) + (best.dup ? '<i class="tag dup">ダブり</i>' : '<i class="tag new">NEW!</i>') + '</div><div class="nm">' + esc(best.name) + '</div>' +
          (best.dup ? '<div class="up">かさね +' + best.stack + '</div>' : '<small>つよさ</small><div class="up">' + (best.delta > 0 ? '↑+' + fmt(best.delta) : fmt(best.pw)) + '</div>') + '</div></div>' +
          (rest.length ? '<div class="ggrid">' + rest.map((r, i) => gachaCard(r, i)).join('') + '</div>' : '') + '</div>' +
          '<div class="btns">' + (left > 0 ? '<button type="button" class="btn" id="gAgain2">もういちど ひく <small style="font-family:var(--bf);font-size:14px">ガチャけん ×' + left + '</small></button>' : '') + '<button type="button" class="btn alt" id="gOK2">とじる</button></div>';
        q('.bst-col').appendChild(box);
        box.querySelector('#gOK2').onclick = () => { sc.close(); petsAfter(); };
        const ag = box.querySelector('#gAgain2'); if (ag) ag.onclick = () => { sc.done(); petsAfter(); if (opts.again) opts.again(); };
        snd(TI[bt] >= 2 ? 'reward' : 'kira');
      }
      function bulkDrop() {
        const shown = Math.min(order.length, 12), mini = []; for (let i = 0; i < shown; i++) mini.push('<i class="gmini" style="--cd:' + (i * 50) + 'ms"><span class="cu"></span><span class="cd"></span></i>');
        const many = q('#gMany'); many.innerHTML = mini.join('') + (order.length > shown ? '<b class="gmore">× ' + order.length + '</b>' : ''); many.hidden = false; cap.hidden = true;
        st = 'bulkready'; snd('decide');
        q('#gTop').innerHTML = '<div class="gcount" id="gCnt"></div>';
        const all = doc.createElement('button'); all.type = 'button'; all.className = 'gall'; all.textContent = 'いっきに あける'; all.onclick = () => { all.remove(); summary(); }; q('.bst-col').appendChild(all);
        setMsg(order.length + 'こ おちてきた！', 'タップで ひとつずつ あける', true);
        sc.skip = () => { if (st === 'bulkready') bulkNext(); };
      }
      q('#gLever').onclick = () => {
        if (st !== 'lever') return;
        let res = null; try { res = opts.pull ? opts.pull() : null; } catch (e) { res = null; }
        if (!res || !res.length) { sc.close(); return; }
        results = res; order = gSortAsc(res); q('#gLever').hidden = true; q('#gTix').textContent = '× ' + tickets(); snd('decide'); t0 = performance.now(); setMsg('', '', false);
        const single = order.length === 1, rm = reduce(), qk = single && !!opts.fastR;
        const mach = q('#gMach'), spinMs = rm ? 0 : qk ? 180 : 650; st = 'machine'; idx = 0; fast = single && !!opts.fastR; cur = { r: order[0], ti: 0, tier: '' };
        if (!rm) { mach.classList.add('shk'); q('#gHandle').classList.add('spin'); if (qk) q('#gHandle').style.animationDuration = '180ms'; }
        const go = () => { mach.classList.remove('shk'); if (single) { mach.classList.add('fade'); playOne(true); } else { mach.hidden = true; bulkDrop(); } };
        sc.skip = () => { if (st !== 'machine') return; sc.clear(); mach.hidden = true; if (single) playOne(false); else bulkDrop(); };
        sc.at(spinMs, go);
      };
      sc.skip = null;
    } };
    enqueue(sc);
    return true;
  }
  // 結果が先にわかっているとき（テスト・撮影）：レバーのタップで、渡した結果を使う
  function gacha(results, opts) { opts = opts || {}; return gachaStart({ n: results.length, pull: () => results, again: opts.again, onEnd: opts.onEnd, fake: opts.fake, fastR: opts.fastR }); }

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
    shown: {}, correct, levelUp, pet, gacha, gachaStart, chest,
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
