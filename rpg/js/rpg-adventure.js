'use strict';
// 冒険（10基本回答＋復習）の進行。セーブデータを直接更新する。回答イベントは rid で重複を弾く
(function (root, factory) {
  const isN = typeof module === 'object' && module.exports;
  const m = factory(isN ? require('./rpg-data.js') : root.RPGData, isN ? require('./rpg-core.js') : root.RPGCore, isN ? require('./rpg-battle.js') : root.RPGBattle, isN ? require('./rpg-meta.js') : root.RPGMeta, isN ? require('./rpg-world.js') : root.RPGWorld, isN ? require('./rpg-play.js') : root.RPGPlay);
  if (isN) module.exports = m; else root.RPGAdv = m;
})(typeof self !== 'undefined' ? self : this, function (D, C, B, M, W, P) {
  const UNIT = C.ADV_UNIT, EVENT_KEEP = 80;

  function routeAt(step) { return D.ROUTE[Math.min(step, D.ROUTE.length - 1)]; }
  function currentRoute(save) {
    const q = save.progress.quest && W.QUESTS[save.progress.quest];
    if (q) { const qs = M.questState(save, q.id); return Object.assign({ rematch: false }, q.segs[Math.min(qs.step, q.segs.length - 1)]); }
    const r = routeAt(save.progress.step); return Object.assign({ rematch: save.progress.step >= D.ROUTE.length }, r);
  }
  // 今の敵の残りHP（継続戦）。本編は progress.enemyHp、クエストは quests[id].enemyHp
  function keptHp(save, route) { const h = route.quest ? M.questState(save, route.quest).enemyHp : save.progress.enemyHp; return h && h.id === route.enemy ? h.hp : null; }

  // 戦闘に使う職・装備・技・作戦（冒険の開始時に固定）
  function heroSnapshot(save) {
    const advLv = C.heroLevel(save.advXp).lv, jobs = C.jobLevels(save), job = save.job, jobLv = jobs[job];
    let skills = save.loadout.skills;
    if (!skills || B.validateLoadout(job, jobs, skills, jobs.warrior >= 5 || jobs.mage >= 5 || jobs.priest >= 5 || jobs.thief >= 5).length) skills = B.recommendLoadout(job, jobs);
    return { job, jobLv, advLv, equip: Object.assign({}, save.equip, { enh: { weapon: M.enhLv(save, save.equip.weapon), armor: M.enhLv(save, save.equip.armor), acc: M.enhLv(save, save.equip.acc) }, stk: { weapon: C.stackOf(save, save.equip.weapon), armor: C.stackOf(save, save.equip.armor), acc: C.stackOf(save, save.equip.acc) } }), skills, tactic: save.loadout.tactic };
  }
  function begin(save, ms) {
    if (save.active) return save.active;
    const r = currentRoute(save), snap = heroSnapshot(save), ed = D.ENEMIES[r.enemy];
    const hp = keptHp(save, r);
    const n = (save.stats.adventures || 0) + 1;
    const battle = B.newBattle(Object.assign({ enemyId: r.enemy, enemyStats: r.stats, enemyHp: hp }, snap));
    const pets = (save.life && Array.isArray(save.life.party)) ? save.life.party : [];
    if(pets.includes('dragon')) battle.hero.atk = Math.round(battle.hero.atk * 1.05);
    if(pets.includes('slime')) {battle.hero.maxHp = Math.round(battle.hero.maxHp * 1.05);battle.hero.hp = battle.hero.maxHp;}
    if(pets.includes('penguin')) battle.hero.def = Math.round(battle.hero.def * 1.04);
    if(pets.includes('bird')) battle.enemy.atk = Math.round(battle.enemy.atk * 0.96);
    save.active = {
      id: 'adv' + n + '-' + (ms || 0).toString(36), no: n, started: ms || 0, step: r.quest ? M.questState(save, r.quest).step : save.progress.step, route: { region: r.region, point: r.point, seg: r.seg, boss: r.boss, rematch: r.rematch, quest: r.quest || null, bg: r.bg || null, g: r.g },
      enemyId: r.enemy, hero: snap, slot: null, basic: { n: 0, c: 0 }, reviews: { ok: [], pending: [], used: 0 }, seq: 0, events: {},
      lv0: { adv: C.heroLevel(save.advXp).lv, job: C.jobLevel(save.job, save.jobXp[save.job]).lv }, gain: { xp: 0, coin: 0, tickets: 0, drops: [], pets: [], best: 0 },
      battle
    };
    M.onBegin(save);
    return save.active;
  }
  const remainingBasics = save => save.active ? Math.max(0, UNIT - save.active.basic.n) : UNIT;
  const canSettle = save => !!save.active && save.active.basic.n >= UNIT && save.active.reviews.pending.length === 0;

  // 回答を1つ適用。ev: {rid, kind:'basic'|'review', correct, origin?, qid}
  // 返り値: {events, origin, dup?, ignored?}
  function recordAnswer(save, ev, ms) {
    const a = begin(save, ms);
    if (ev.rid && a.events[ev.rid]) return { dup: true, events: [] };
    if (ev.kind === 'basic') {
      if (a.basic.n >= UNIT) return { ignored: true, events: [] };
      if (!a.slot) a.slot = C.reserveSlot(save, ms);
      a.basic.n++; if (ev.correct) a.basic.c++;
      var origin = a.id + ':b' + a.basic.n;
    } else {
      if (!ev.origin || !ev.origin.startsWith(a.id + ':')) return { ignored: true, events: [] };   // 手動の「もう1回」など：冒険に影響しない
      origin = ev.origin; var reviewDup = !!ev.correct && a.reviews.ok.includes(origin);   // 復習のEXPは origin ごとに1回
      if (ev.correct) { if (!a.reviews.ok.includes(origin)) a.reviews.ok.push(origin); a.reviews.pending = a.reviews.pending.filter(p => p.origin !== origin); }
    }
    const events = B.resolveAnswer(a.battle, { kind: ev.kind, correct: !!ev.correct });
    // 1問ごとの付与（EXP・コイン・コンボ・ガチャ券・落とし物）。冒険の清算では二重に足さない
    const gain = C.grantAnswer(save, { correct: !!ev.correct && !reviewDup, review: ev.kind !== 'basic', rid: ev.rid, job: a.hero.job, ms });
    if (ev.correct && ev.kind === 'basic' && P && events.some(x => x.t === 'hero')) { const sp = P.special(a.battle, gain.combo); if (sp) events.push(sp); }   // ひっさつわざ（れんぞく正解5の倍数）
    const ag = a.gain = a.gain || { xp: 0, coin: 0, tickets: 0, drops: [], pets: [], best: 0 };
    ag.xp += gain.xp; ag.coin += gain.coin; ag.tickets += gain.tickets; ag.drops = ag.drops.concat(gain.drops); ag.best = Math.max(ag.best, gain.combo); if (gain.pet) ag.pets.push(gain.pet);
    if (ev.rid) { a.events[ev.rid] = 1; const k = Object.keys(a.events); if (k.length > EVENT_KEEP) delete a.events[k[0]]; }
    a.seq++;
    return { events, origin, n: a.basic.n, gain };
  }
  // 間違えた基本回答の復習を予約（最大5件／冒険）。許可されれば true
  function queueReview(save, origin, snap) {
    const a = save.active; if (!a || !origin.startsWith(a.id + ':')) return false;
    if (a.reviews.used >= C.REVIEW_MAX) return false;
    a.reviews.used++;
    if (!a.reviews.pending.some(p => p.origin === origin)) a.reviews.pending.push({ origin, snap });
    return true;
  }

  // 清算：一度だけ報酬を残高へ反映
  function settle(save, ms) {
    const a = save.active; if (!a) return save.lastResult || null;
    if (!canSettle(save)) return null;
    if (save.ledger.settled[a.id]) { save.active = null; return save.lastResult; }
    const N = a.basic.n, Cc = a.basic.c, R = a.reviews.ok.length, slot = a.slot;
    // EXP・コイン（学習ぶん）は1問ごとに付与済み。ここは「まとめ」の表示と、討伐・ボスのコイン、宝箱だけ
    const ag = a.gain || { xp: 0, coin: 0, tickets: 0, drops: [], pets: [], best: 0 }, lv0 = a.lv0 || { adv: C.heroLevel(save.advXp).lv, job: C.jobLevel(a.hero.job, save.jobXp[a.hero.job]).lv };
    const xpBase = ag.xp, xp = ag.xp, coinAns = ag.coin, cs = C.coinScale(C.heroLevel(save.advXp).lv);
    const advBefore = { lv: lv0.adv }, jobBefore = { lv: lv0.job };
    const advAfter = C.heroLevel(save.advXp), jobAfter = C.jobLevel(a.hero.job, save.jobXp[a.hero.job]);
    const b = a.battle, outcome = B.outcome(b), ed = D.ENEMIES[a.enemyId], region = D.REGIONS.find(r => r.id === ed.region) || null;
    const q = a.route.quest ? W.QUESTS[a.route.quest] : null, qs = q ? M.questState(save, q.id) : null, bgId = a.route.bg || (region && region.id);
    let coin = 0, coinKill = 0, coinWelcome = 0; const drops = [];
    if (!save.welcomeDone) { save.welcomeDone = true; coinWelcome = C.WELCOME_COIN * 10; coin += coinWelcome; }
    let clearRep = null;
    if (outcome === 'victory') {
      if (q && q.kind !== 'rematch') {
        coinKill = Math.round((ed.boss ? q.coinFirst : 15) * cs); coin += coinKill;
        if (ed.boss) { C.addMat(save, q.mat.id, 1); drops.push({ mat: q.mat.id, name: q.mat.name, n: 1 }); }
        else if (a.hero.job === 'thief' && a.hero.jobLv >= 3 && C.rngFrom(a.id + ':treasure')() < 0.2) { const r = C.maxRank(save); C.addMat(save, C.oreId(r), 10); drops.push({ mat: C.oreId(r), name: C.oreName(r), n: 10, thief: true }); }
      } else {
        const first = ed.boss && !q && !save.progress.bossKills[ed.id];
        coinKill = Math.round((ed.boss ? (first ? region.coin : 30) : 15) * cs); coin += coinKill;
        if (ed.boss) { C.addMat(save, 'bm_' + region.id, 1); drops.push({ mat: 'bm_' + region.id, name: region.mat, n: 1 }); save.progress.bossKills[ed.id] = (save.progress.bossKills[ed.id] || 0) + 1; }
        else if (a.hero.job === 'thief' && a.hero.jobLv >= 3 && C.rngFrom(a.id + ':treasure')() < 0.2) { const r = C.maxRank(save); C.addMat(save, C.oreId(r), 10); drops.push({ mat: C.oreId(r), name: C.oreName(r), n: 10, thief: true }); }
        if (first && C.rngFrom(a.id + ':pet')() < 0.55) { const pid = C.discoverPet(save, 'boss'); if (pid) ag.pets.push(pid); }
      }
    }
    save.coins += coin;   // 学習ぶんは1問ごとに加算済み
    // 同行ペットの探索能力。勝利のたびに建築素材が少しずつ増える。
    if(outcome === 'victory' && save.life && ed.boss){
      save.life.bossShards=save.life.bossShards||{};
      if(!save.life.bossShards[ed.id]){save.life.bossShards[ed.id]=1;save.life.shards=(save.life.shards||0)+1;}
    }
    if(outcome === 'victory' && save.life && save.life.materials){
      const companions = save.life.party || [], materials = save.life.materials;
      if(companions.includes('mole')) materials.stone=(materials.stone||0)+1;
      if(companions.includes('wolf')) materials.wood=(materials.wood||0)+1;
      if(ed.boss && companions.includes('cat')) materials.crystal=(materials.crystal||0)+1;
      if(ed.boss && companions.includes('fox')) materials.crystal=(materials.crystal||0)+1;
    }
    if (outcome === 'victory') M.killEnemy(save, ed.id);
    // 道のり
    const route = D.ROUTE[Math.min(a.step, D.ROUTE.length - 1)];
    const mainBefore = save.progress.step >= D.ROUTE.length;
    if (q) {
      if (outcome === 'victory') {
        qs.enemyHp = null;
        if (q.kind === 'rematch') qs.count = (qs.count || 0) + 1;
        else if (ed.boss) { qs.cleared = true; qs.step = q.segs.length; save.progress.quest = null; clearRep = M.applyQuestClear(save, q); }
        else qs.step = a.step + 1;
      } else qs.enemyHp = { id: a.enemyId, hp: b.enemy.hp };
    } else if (outcome === 'victory') {
      save.progress.enemyHp = null;
      if (a.step < D.ROUTE.length) {
        if (ed.boss) { if (!save.progress.clearedRegions.includes(region.id)) save.progress.clearedRegions.push(region.id); save.progress.step = D.REGION_START[route.region + 1]; }
        else save.progress.step = a.step + 1;
      }
    } else save.progress.enemyHp = { id: a.enemyId, hp: b.enemy.hp };
    const mainClear = !mainBefore && save.progress.step >= D.ROUTE.length;
    // 朝星の宝箱（日次1・2枠）：中身は抽選して保管するだけ。開封は後（残高は開封時）
    let chestId = null;
    if (slot.chest) { chestId = a.id + ':chest'; C.addSealedChest(save, chestId, C.rollChest(save, chestId), { slotKey: slot.key, slotNo: slot.no, got: slot.key }); }
    const result = {
      id: a.id, outcome, enemy: { id: ed.id, name: ed.name, boss: ed.boss, hpLeft: b.enemy.hp, hpMax: b.enemy.maxHp }, region: q && q.kind !== 'rematch' ? q.name : region.name, bg: bgId, quest: q ? { id: q.id, kind: q.kind, name: q.name } : null, clear: clearRep, mainClear, route: a.route,
      N, C: Cc, R, xpBase, xpMult: 1, xp, slot: { no: slot.no, key: slot.key }, coinAnswers: coinAns, coinKill, coinWelcome, coin: coin + coinAns, answerCoin: coinAns, tickets: ag.tickets, bestCombo: ag.best, answerDrops: ag.drops, pets: ag.pets,
      adv: { lvFrom: advBefore.lv, lvTo: advAfter.lv }, job: { id: a.hero.job, lvFrom: jobBefore.lv, lvTo: jobAfter.lv, next: C.nextSkill(a.hero.job, save.jobXp[a.hero.job]) },
      newSkills: D.SKILLS_OF[a.hero.job].filter(s => s.lv > jobBefore.lv && s.lv <= jobAfter.lv).map(s => s.id),
      drops, chestId, hero: { hp: b.hero.hp, maxHp: b.hero.maxHp }, coinsAfter: save.coins, firstClear: outcome === 'victory' && ed.boss && (clearRep ? true : !q && save.progress.bossKills[ed.id] === 1)
    };
    save.ledger.settled[a.id] = { xp, coin: coin + coinAns }; const ks = Object.keys(save.ledger.settled); while (ks.length > 30) delete save.ledger.settled[ks.shift()];
    save.lastResult = result; save.firstDone = true; save.stats.adventures = (save.stats.adventures || 0) + 1; save.active = null;
    return result;
  }
  return { UNIT, keptHp, routeAt, currentRoute, heroSnapshot, begin, remainingBasics, canSettle, recordAnswer, queueReview, settle };
});
