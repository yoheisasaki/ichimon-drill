'use strict';
// 成長・コイン・日次枠・抽選・保存/復元（DOM非依存。保存先は差し替え可能）
(function (root, factory) {
  const m = factory(typeof module === 'object' && module.exports ? require('./rpg-data.js') : root.RPGData);
  if (typeof module === 'object' && module.exports) module.exports = m; else root.RPGCore = m;
})(typeof self !== 'undefined' ? self : this, function (D) {
  const LS_RPG = 'ichimon.rpg.v1', LS_BACKUP = 'ichimon.rpg.backup.v1';
  const SAVE_VERSION = 2, WELCOME_COIN = 160, ADV_UNIT = 10, REVIEW_MAX = 5;

  // ---------- 経験値・レベル ----------
  // インフレ：1問ぶんのEXPは 300×E(Lv)。NEED は「そのレベルのEXP/問 × 問数」で作るので、桁が増えてもレベルが上がる間隔（問数）は一定
  // 主人公は約10問、職業は 基本13・上級14・最上級15 問で1レベル（職業は主人公より遅れるので、主人公換算の f(Lv) で桁を合わせる）
  const XQ = 300, AVGX = 1.3, QPL = { hero: 10.5, base: 11, adv: 11.5, top: 12 };
  const jf = L => 1 + 1.07 * (L - 1);
  const ramp = L => Math.min(1, 0.6 + 0.04 * (L - 1));   // 序盤は少し早く上がる（Lv1は約6割の問数、Lv11から全速）
  const needOf = (q, f) => L => Math.round(q * XQ * AVGX * D.E(f(L)) * ramp(L));
  const NEED = { hero: needOf(QPL.hero, L => L), base: needOf(QPL.base, jf), adv: needOf(QPL.adv, jf), top: needOf(QPL.top, jf) };
  const CAP = { job: 99, hero: 999 };
  // 旧セーブ（インフレ前）の成長式。移行にだけ使う
  const OLD_NEED = { base: L => 200 + 80 * (L - 1), adv: L => 400 + 120 * (L - 1), top: L => 600 + 180 * (L - 1), hero: L => 300 + 100 * (L - 1) };
  const OLD_CAP = { job: 30, hero: 60 };
  function cum(fn, L) { let s = 0; for (let k = 1; k < L; k++) s += fn(k); return s; }       // Lv L に必要な累積XP
  function levelOf(fn, xp, cap) {
    let L = 1, rest = Math.max(0, xp);
    while (L < cap && rest >= fn(L)) { rest -= fn(L); L++; }
    return { lv: L, into: L >= cap ? 0 : rest, need: L >= cap ? 0 : fn(L), capped: L >= cap };
  }
  const jobLevel = (job, xp) => levelOf(NEED[D.JOBS[job].tier], xp, CAP.job);
  const heroLevel = xp => levelOf(NEED.hero, xp, CAP.hero);
  function jobLevels(save) { const o = {}; D.JOB_IDS.forEach(j => { o[j] = jobLevel(j, save.jobXp[j] || 0).lv; }); return o; }
  // 次に覚える技までの残りXP（表示用）
  function nextSkill(job, xp) {
    const lv = jobLevel(job, xp).lv, nx = D.SKILLS_OF[job].filter(s => s.lv > lv).sort((a, b) => a.lv - b.lv)[0];
    if (!nx) return null;
    return { skill: nx, remain: cum(NEED[D.JOBS[job].tier], nx.lv) - xp };
  }

  // ---------- 日付（日本時間・午前4時切替） ----------
  function dayKey(ms) { return new Date(ms + 9 * 3600e3 - 4 * 3600e3).toISOString().slice(0, 10); }
  const xpMultOf = n => 1, coinMultOf = n => 1;   // 日次の倍率は廃止（1問ごとのコンボ倍率に変えた）
  // 今日のキー。端末時計が巻き戻っていても、これまでに見た最新の日より前にはしない
  function todayKey(save, ms) { const k = dayKey(ms); return save.daily.maxKey && k < save.daily.maxKey ? save.daily.maxKey : k; }
  function reserveSlot(save, ms) {
    const key = todayKey(save, ms), used = (save.daily.used[key] || 0) + 1;
    save.daily.used[key] = used; if (!save.daily.maxKey || key > save.daily.maxKey) save.daily.maxKey = key;
    const keys = Object.keys(save.daily.used).sort(); while (keys.length > 14) delete save.daily.used[keys.shift()];
    return { key, no: used, xpMult: 1, coinMult: 1, chest: true };
  }

  // ---------- 報酬 ----------
  // 1問ごとの付与（rpg-adventure.recordAnswer から呼ぶ）。EXP=300×E(Lv)、コイン=60×E(Lv)。コンボ 3連×1.2・5連×1.5・10連×2。
  // 不正解・わかんないも少しもらえる（35%・30%）。復習は半分。
  const comboMult = n => n >= 10 ? 2 : n >= 5 ? 1.5 : n >= 3 ? 1.2 : 1;
  const COIN_Q = 60, WRONG_XP = 0.35, WRONG_COIN = 0.3, DAILY_GOAL = 20, DAILY_TICKETS = 3, CORRECT_PER_TICKET = 5, SHARDS_PER_TICKET = 5;
  const xpPerCorrect = L => Math.round(XQ * D.E(L)), coinPerCorrect = L => Math.round(COIN_Q * D.E(L));
  const coinScale = L => 8 * D.E(L);   // 討伐・ボス・初回クリアのコイン（昔の値に掛ける）
  function ensureGacha(save) {
    const g = save.gacha = save.gacha || {};
    g.tickets = Math.max(0, Math.floor(+g.tickets || 0)); g.shards = Math.max(0, Math.floor(+g.shards || 0)); g.cnt = Math.max(0, Math.floor(+g.cnt || 0));
    g.combo = Math.max(0, Math.floor(+g.combo || 0)); g.bestCombo = Math.max(g.combo, Math.floor(+g.bestCombo || 0)); g.total = Math.max(0, Math.floor(+g.total || 0));
    g.pity = Math.max(0, Math.floor(+g.pity || 0)); g.pulls = Math.max(0, Math.floor(+g.pulls || 0)); g.dropIn = Math.max(1, Math.floor(+g.dropIn || 4));
    g.day = g.day && typeof g.day === 'object' ? g.day : { key: '', n: 0, goal: false };
    return g;
  }
  function grantAnswer(save, o) {
    const g = ensureGacha(save), L = heroLevel(save.advXp).lv, rng = rngFrom('gain:' + (o.rid || g.total) + ':' + g.total);
    const ok = !!o.correct, out = { correct: ok, review: !!o.review, xp: 0, coin: 0, combo: g.combo, mult: 1, tickets: 0, drops: [], pet: null, goal: false };
    if (o.review) {
      if (ok) { out.xp = Math.round(xpPerCorrect(L) * 0.5); out.coin = Math.round(coinPerCorrect(L) * 0.5); }
    } else {
      g.total++;
      if (ok) { g.combo++; g.bestCombo = Math.max(g.bestCombo, g.combo); out.mult = comboMult(g.combo); out.xp = Math.round(xpPerCorrect(L) * out.mult); out.coin = Math.round(coinPerCorrect(L) * out.mult); }
      else { g.combo = 0; out.xp = Math.round(xpPerCorrect(L) * WRONG_XP); out.coin = Math.round(coinPerCorrect(L) * WRONG_COIN); }
      out.combo = g.combo;
      if (ok) { g.cnt++; if (g.cnt >= CORRECT_PER_TICKET) { g.cnt = 0; g.tickets++; out.tickets++; out.byCorrect = true; } if (g.combo % 5 === 0) { g.tickets++; out.tickets++; out.byCombo = g.combo; } }
      const key = todayKey(save, o.ms || 0); if (g.day.key !== key) g.day = { key, n: 0, goal: false };
      g.day.n++; out.dayN = g.day.n;
      if (g.day.n >= DAILY_GOAL && !g.day.goal) { g.day.goal = true; g.tickets += DAILY_TICKETS; out.tickets += DAILY_TICKETS; out.goal = true; }
      // 3〜5問ごとの落とし物：コイン袋・エサ・ガチャ券のかけら
      if (--g.dropIn <= 0) {
        g.dropIn = 3 + Math.floor(rng() * 3); const x = rng();
        if (x < 0.35) { const c = coinPerCorrect(L) * 6; out.coin += c; out.drops.push({ kind: 'coin', n: c }); }
        else if (x < 0.6) { save.life = save.life || {}; save.life.food = (+save.life.food || 0) + 1; out.drops.push({ kind: 'food', n: 1 }); }
        else { g.shards++; let t = 0; if (g.shards >= SHARDS_PER_TICKET) { g.shards -= SHARDS_PER_TICKET; g.tickets++; out.tickets++; t = 1; } out.drops.push({ kind: 'shard', n: 1, ticket: t }); }
      }
    }
    const jobId = o.job || save.job, advB = heroLevel(save.advXp), jobB = jobLevel(jobId, save.jobXp[jobId] || 0);
    if (!advB.capped) save.advXp += out.xp;
    if (!jobB.capped) save.jobXp[jobId] = (save.jobXp[jobId] || 0) + out.xp;
    save.coins += out.coin;
    const advA = heroLevel(save.advXp), jobA = jobLevel(jobId, save.jobXp[jobId] || 0);
    out.adv = { from: advB.lv, to: advA.lv }; out.job = { id: jobId, from: jobB.lv, to: jobA.lv };
    if (!o.review && !(save.life && save.life.pets && Object.keys(save.life.pets).length) && g.total >= 10) out.pet = discoverPet(save, 'first');
    return out;
  }
  // ペットとの出会い：まだ会っていない子を、出会う順に1匹（たまご）。最初のたまごは1日目の10問目
  function discoverPet(save, why) {
    save.life = save.life || {}; const l = save.life; l.pets = l.pets || {};
    const id = D.PET_IDS.find(x => !l.pets[x]); if (!id) return null;
    l.pets[id] = { xp: 0 }; l.newPet = id; l.petLog = (l.petLog || []).concat([{ id, why }]).slice(-20);
    if (!Array.isArray(l.party)) l.party = [];
    if (!l.party.length) l.party = [id];
    return id;
  }
  // 「あと◯問」（表示用）。1問の平均EXP＝EXP/問×1.15 の目安から出す。boss＝次のボス戦が始まるまで、bossEnd＝その地域を抜けるまで
  function untilNext(save) {
    const g = ensureGacha(save), L = heroLevel(save.advXp), per = Math.max(1, xpPerCorrect(L.lv) * 1.15);
    const a = save.active, n = a ? a.basic.n : 0, o = {};
    o.level = L.capped ? null : Math.max(1, Math.ceil((L.need - L.into) / per));
    o.ticket = CORRECT_PER_TICKET - g.cnt;
    o.chest = ADV_UNIT - (n % ADV_UNIT);
    const step = save.progress.step; o.boss = null; o.bossEnd = null;
    if (step < D.ROUTE.length) { const ri = D.ROUTE[step].region, bs = D.REGION_START[ri] + D.NORMAL_OF[ri]; o.boss = Math.max(0, bs - step) * ADV_UNIT - n; if (o.boss < 0) o.boss = 0; o.bossEnd = (D.REGION_START[ri + 1] - step) * ADV_UNIT - n; }
    o.nearest = [['ticket', o.ticket], ['chest', o.chest], ['level', o.level]].filter(x => x[1] != null).sort((x, y) => x[1] - y[1])[0];
    return o;
  }

  // 報酬画面の合計表示。開封前＝学習＋討伐（res.coin）、開封後＝箱の増分を足す
  function rewardTotals(res, chest) {
    const base = res.coin, opened = !!(chest && chest.status === 'opened'), cc = opened && chest.result && chest.result.coin ? chest.result.coin : 0;
    return { base, chestCoin: cc, total: base + cc, opened, text: opened ? '学習・討伐' + base + '＋宝箱' + cc + '＝合計' + (base + cc) : '合計 +' + base };
  }

  // ---------- 乱数（再現できる） ----------
  function hashStr(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function rngFrom(seed) { let a = hashStr(String(seed)) || 1; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ---------- 装備ランク解放・素材 ----------
  // I開始 / II 砂海クリア後 / III 第1章完了 / IV 逆さ遺跡クリア後 / V 第2章完了 / VI 天測の塔クリア後
  function maxRank(save) {
    const c = save.progress.clearedRegions, all = ch => D.REGIONS.filter(x => x.ch === ch).every(x => c.includes(x.id)); let r = 1;
    if (c.includes('sandsea')) r = 2;
    if (all(1)) r = 3;
    if (r === 3 && c.includes('invertedruins')) r = 4;
    if (r === 4 && all(2)) r = 5;
    if (r === 5 && c.includes('skytower')) r = 6;
    return r;
  }
  // 鉱石は「強化の石」1種類にまとめた（ランクを問わない。数は10倍の物差し）
  const oreId = r => 'ore_1', oreName = r => '強化の石';
  function addMat(save, id, n) { if (/^ore_\d$/.test(id)) id = 'ore_1'; save.inv.mats[id] = (save.inv.mats[id] || 0) + n; }
  // ダブりは「かさね+1」（+99まで）。+99のあとは強化の石30個
  function grantItem(save, id) {
    save.inv.stack = save.inv.stack || {};
    if (save.inv.items[id]) {
      const st = save.inv.stack[id] || 0;
      if (st < D.STACK_MAX) { save.inv.stack[id] = st + 1; return { dup: true, item: id, stack: st + 1 }; }
      addMat(save, oreId(1), 30); return { dup: true, ore: 30, item: id, stack: st };
    }
    save.inv.items[id] = 1; if (save.codex) save.codex.items[id] = 1; return { dup: false, item: id, stack: 0 };
  }

  // ---------- ガチャ・宝箱の装備（「今の最強以上」だけ出る。がっかりなし） ----------
  const TIER_IDX = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 }, TIER_W = { N: 50, R: 30, SR: 14, SSR: 5, UR: 1 };
  const GEAR_LIST = Object.keys(D.ITEMS).map(i => D.ITEMS[i]).filter(i => ['normal', 'rare', 'gacha'].includes(i.rarity) && i.rank >= 1 && i.id !== 'x_study_cloak');
  const usable = (it, job) => it.slot !== 'weapon' || it.cat === 'any' || D.JOBS[job].weapons.includes(it.cat);
  const stackOf = (save, id) => (save.inv.stack && save.inv.stack[id]) || 0;
  const effPw = (save, id) => D.ITEMS[id].pw * (1 + D.STACK_STEP * stackOf(save, id));
  function bestPw(save, slot, job) {
    let b = 0; Object.keys(save.inv.items).forEach(id => { const it = D.ITEMS[id]; if (it && it.slot === slot && (it.pw || 0) > 0 && usable(it, job)) b = Math.max(b, effPw(save, id)); }); return b;
  }
  // 「今の最強」の比べは かさねを抜いた基本の強さで行う（かさねで強い物を持っても、新しい上位の装備が出なくならない）
  function bestBase(save, slot, job) {
    let b = 0; Object.keys(save.inv.items).forEach(id => { const it = D.ITEMS[id]; if (it && it.slot === slot && usable(it, job)) b = Math.max(b, it.pw || 0); }); return b;
  }
  const COLLECT_RATE = 0.5, COLLECT_MIN = 0.4;
  function pickW(rng, list) { let t = 0; list.forEach(x => { t += x[1]; }); let r = rng() * t; for (const x of list) { r -= x[1]; if (r < 0) return x[0]; } return list[0][0]; }
  // 1個えらぶ。o: {slot, minTier(0-4)}。今持っている最強（かさね込み）以上だけ。ランクは maxRank まで、たまに +1（SR以上）
  function pullGear(save, rng, o) {
    o = o || {}; const job = save.job, slot = o.slot || pickW(rng, [['weapon', 40], ['armor', 35], ['acc', 25]]);
    const rk = maxRank(save), best = bestBase(save, slot, job), over = rk < 6 && rng() < 0.04;
    const all = GEAR_LIST.filter(i => i.slot === slot && usable(i, job));
    let pool = all.filter(i => i.rank <= rk && i.pw >= best * 0.9999), overHit = false;
    if (over) { const p2 = all.filter(i => i.rank === rk + 1 && TIER_IDX[i.tier] >= 2 && i.pw >= best * 0.9999); if (p2.length) { pool = p2; overHit = true; } }
    if (o.minTier) { const p3 = pool.filter(i => TIER_IDX[i.tier] >= o.minTier); if (p3.length) pool = p3; }
    if (!pool.length) {   // 今の最強がガチャの上限より上（ランク+1や固有装備）なら、その最強をかさねる。弱い物は出さない
      pool = Object.keys(save.inv.items).map(id => D.ITEMS[id]).filter(i => i && i.slot === slot && (i.pw || 0) > 0 && usable(i, job) && i.pw >= best * 0.9999);
      if (!pool.length) pool = all.filter(i => i.rank <= rk).sort((a, b) => b.pw - a.pw).slice(0, 3);
    }
    // 後半も新品が出るように：まだ持っていない「色違い」（強さが最強の4割以上）を図鑑の新品として混ぜる（最強そのものは上がらない）
    if (!o.noCollect && !overHit && rng() < COLLECT_RATE) {
      const fresh = all.filter(i => i.rank <= rk && !save.inv.items[i.id] && i.pw >= best * COLLECT_MIN && i.pw < best * 0.9999 && (!o.minTier || TIER_IDX[i.tier] >= o.minTier));
      if (fresh.length) pool = fresh;
    }
    const wt = i => TIER_W[i.tier] * (save.inv.items[i.id] ? 1 : 3);   // まだ持っていない装備は3倍出やすい
    let t = 0; pool.forEach(i => { t += wt(i); }); let r = rng() * t, it = pool[pool.length - 1];
    for (const i of pool) { r -= wt(i); if (r < 0) { it = i; break; } }
    return { id: it.id, tier: it.tier, slot, over: overHit, best };
  }
  // 付与して、つよさの上がり幅を返す。新しい最強なら（冒険の途中でなければ）そのまま装備する
  function gainGear(save, id) {
    const it = D.ITEMS[id], before = bestPw(save, it.slot, save.job), can = usable(it, save.job), g = grantItem(save, id), after = effPw(save, id);
    const newBest = can && after > before + 1e-9; let equipped = false;
    if (newBest && !save.active && save.equip[it.slot] !== id) { save.equip[it.slot] = id; equipped = true; }
    return Object.assign(g, { name: it.name, tier: it.tier, slot: it.slot, delta: Math.max(0, Math.round(after - before)), pw: Math.round(after), from: Math.round(before), to: Math.round(can ? Math.max(before, after) : before), newBest, equipped, usable: can });
  }
  // ---------- ガチャの排出（固定確率・強さは「今の最強」の倍率で決める。宝箱は上の pullGear のまま） ----------
  // R 62・SR 27・SSR 9・UR 2（％）。強さの帯は今の最強（かさね込み）の倍率。SSR・UR は必ず今の最強より強い。
  const GACHA_W = [['R', 62], ['SR', 27], ['SSR', 9], ['UR', 2]], GACHA_BAND = { R: [0.85, 1.0], SR: [1.05, 1.15], SSR: [1.3, 1.5], UR: [1.8, 2.2] }, PITY_AT = 30, NEW_PICK = 0.9;
  const GACHA_LIST = GEAR_LIST.filter(i => i.rarity === 'gacha');
  const pityLeft = save => Math.max(0, PITY_AT - ensureGacha(save).pity);   // 0 ＝ 次の1回は SSR 確定
  // tier：出すレア度（省略なら固定確率）。強さが帯に入る物を選び、帯に無ければ「帯の下限以上でいちばん近い物」、それも無ければ（SSR・UR）上のランク
  function pullGacha(save, rng, o) {
    o = o || {}; const job = save.job, slot = o.slot || pickW(rng, [['weapon', 40], ['armor', 35], ['acc', 25]]), tier = o.tier || pickW(rng, GACHA_W);
    const rk = maxRank(save), best = bestPw(save, slot, job), ti = TIER_IDX[tier], must = ti >= 3, lo = GACHA_BAND[tier][0], hi = GACHA_BAND[tier][1];
    const slotAll = GACHA_LIST.filter(i => i.slot === slot && usable(i, job)), all = slotAll.filter(i => i.tier === tier);
    const floor = Math.min.apply(null, slotAll.filter(i => i.rank <= rk && i.tier === 'R').map(i => i.pw)), ref = Math.max(best, floor);
    const beats = i => !must || i.pw > best + 1e-9;
    const choose = c => {
      const band = c.filter(i => i.pw >= ref * lo - 1e-9 && i.pw <= ref * hi + 1e-9 && beats(i)); if (band.length) return band;
      const above = c.filter(i => i.pw >= ref * lo - 1e-9 && beats(i)).sort((a, b) => a.pw - b.pw);
      if (above.length) return above.filter(i => i.pw <= above[0].pw * 1.12);
      const weak = must ? c.filter(beats).sort((a, b) => b.pw - a.pw) : [];   // 帯に届かなくても、最強を超える物のうち一番強い物
      return weak.filter(i => i.pw >= weak[0].pw * 0.9);
    };
    let pool = choose(all.filter(i => i.rank <= rk)), over = false;
    for (let r2 = rk + 1; !pool.length && must && r2 <= 6; r2++) { pool = choose(all.filter(i => i.rank <= r2)); over = pool.length > 0; }   // 今の最強がランクの上限より上でも、SSR・UR は必ず最強を超える（上のランクから）
    if (!pool.length) pool = must ? all.filter(i => i.rank <= rk).sort((a, b) => b.pw - a.pw).slice(0, 3) : all.filter(i => i.rank <= rk).sort((a, b) => Math.abs(a.pw - ref) - Math.abs(b.pw - ref)).slice(0, 4);
    const fresh = pool.filter(i => !save.inv.items[i.id]);
    if (fresh.length && (must || rng() < NEW_PICK)) pool = fresh;
    const it = pool[Math.floor(rng() * pool.length)] || pool[0];
    return { id: it.id, tier: it.tier, slot, over, best };
  }
  // ガチャを引く。n は回数か 'all'。券が足りなければ引ける分だけ。o.tiers：レア度を順に固定する（テスト・撮影用。画面は渡さない）
  function gachaPull(save, n, o) {
    o = o || {}; const g = ensureGacha(save), cnt = n === 'all' ? g.tickets : Math.min(Math.max(0, Math.floor(n) || 0), g.tickets), results = [];
    for (let i = 0; i < cnt; i++) {
      const rng = rngFrom('gacha:' + (save.created || 0) + ':' + g.pulls); g.tickets--; g.pulls++;
      const slot = pickW(rng, [['weapon', 40], ['armor', 35], ['acc', 25]]), rolled = pickW(rng, GACHA_W), fix = o.tiers && o.tiers[i];
      const forced = !fix && g.pity >= PITY_AT && TIER_IDX[rolled] < 3, tier = fix || (forced ? 'SSR' : rolled);
      const p = pullGacha(save, rng, { slot, tier }), r = gainGear(save, p.id), ti = TIER_IDX[p.tier];
      if (g.pulls % 5 === 0) { save.life = save.life || {}; save.life.food = (+save.life.food || 0) + 1; r.food = 1; }   // 5回ごとにペットのエサ
      if (ti >= 3 && !r.newBest) { const sh = ((save.play = save.play || {}).shiny = save.play.shiny || {}); r.shiny = true; r.shinyFirst = !sh[p.id]; sh[p.id] = (sh[p.id] || 0) + 1; }   // 上限で強くならない SSR・UR は「かがやき版」（見た目の色違い・図鑑に記録）
      r.over = p.over; r.no = g.pulls; r.pityHit = forced; g.pity = ti >= 3 ? 0 : g.pity + 1;
      if (ti >= 2 && rng() < 0.05) r.pet = discoverPet(save, 'gacha');
      results.push(r);
    }
    return { ok: results.length > 0, results, ticketsLeft: g.tickets, err: results.length ? null : '券がありません' };
  }

  // ---------- 宝箱（開封前に結果を確定して保存） ----------
  // 10問ごと・回数制限なし・装備2〜3個（種類はちがう）。ぜんぶ「新品 or パワーアップ」。強化の石とコインも付く
  function rollChest(save, seed) {
    const rng = rngFrom(seed), rank = maxRank(save), L = heroLevel(save.advXp).lv;
    const slots = ['weapon', 'armor', 'acc']; for (let i = 2; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = slots[i]; slots[i] = slots[j]; slots[j] = t; }
    const n = rng() < 0.3 ? 3 : 2, items = slots.slice(0, n).map(s => pullGear(save, rng, { slot: s }).id);
    return { kind: 'multi', rank, wish: save.wish, pityBefore: save.chest.pity, items, mats: { [oreId(rank)]: 10 * (2 + Math.floor(rng() * 3)) }, coin: coinPerCorrect(L) * 10, food: 1 + Math.floor(rng() * 2) };
  }
  // 旧：抽選と同時に付与していた（テスト・移行用に残す）。新しい流れは addSealedChest / openChest
  function applyChest(save, r) {
    const out = { kind: r.kind, rank: r.rank };
    if (r.kind === 'rare') { save.chest.pity = 0; Object.assign(out, grantItem(save, r.item)); }
    else { save.chest.pity = r.pityBefore + 1; }
    if (r.coin) { save.coins += r.coin; out.coin = r.coin; }
    if (r.mats) { Object.keys(r.mats).forEach(k => addMat(save, k, r.mats[k])); out.mats = r.mats; }
    return out;
  }
  // 朝星の宝箱：清算時に中身を抽選して sealed で保管（残高は変えない）。pity は箱IDごとに一度だけ進める
  function addSealedChest(save, id, roll, meta) {
    save.chests = save.chests || [];
    const ex = save.chests.find(c => c.id === id); if (ex) return ex;
    const c = Object.assign({ id, status: 'sealed', roll, result: null }, meta || {});
    save.chests.push(c);
    if (roll.kind !== 'multi') save.chest.pity = roll.kind === 'rare' ? 0 : roll.pityBefore + 1;
    return c;
  }
  function chestById(save, id) { return (save.chests || []).find(c => c.id === id) || null; }
  function sealedChests(save) { return (save.chests || []).filter(c => c.status === 'sealed'); }
  // 付与と opened を一度に確定する（メモリ上。保存は呼び出し側）。opened は何もしない
  function openChest(save, id) {
    const c = chestById(save, id); if (!c) return { ok: false, err: '宝箱が見つからない' };
    if (c.status === 'opened') return { ok: true, already: true, chest: c, result: c.result };
    const r = c.roll, out = { kind: r.kind, rank: r.rank };
    if (r.kind === 'rare') Object.assign(out, grantItem(save, r.item));
    if (r.kind === 'multi') { out.got = r.items.map(id => gainGear(save, id)); if (r.food) { save.life = save.life || {}; save.life.food = (+save.life.food || 0) + r.food; out.food = r.food; } }
    if (r.coin) { save.coins += r.coin; out.coin = r.coin; }
    if (r.mats) { Object.keys(r.mats).forEach(k => addMat(save, k, r.mats[k])); out.mats = r.mats; }
    c.status = 'opened'; c.result = out;
    return { ok: true, already: false, chest: c, result: out };
  }
  const replaceContents = (dst, src) => { Object.keys(dst).forEach(k => { delete dst[k]; }); Object.assign(dst, src); };
  // 開封して保存まで。保存に失敗したら元に戻す（付与なし・sealed のまま）。別タブが先に進んでいたら読み直し、開封済みなら付与せず結果だけ返す
  function openChestPersist(save, store, id, ms) {
    const snap = JSON.stringify(save), r = openChest(save, id);
    if (!r.ok || r.already) return r;
    const w = store.save(save);
    if (w.ok) return r;
    replaceContents(save, JSON.parse(snap));
    if (w.err === 'stale') {
      const l = store.load(ms);
      if (l.ok && !l.fresh) { replaceContents(save, l.save); const c = chestById(save, id); if (c && c.status === 'opened') return { ok: true, already: true, chest: c, result: c.result, reloaded: true }; }
    }
    return { ok: false, err: w.err };
  }
  // 旧セーブ移行：旧処理は抽選と同時に残高へ付与していた。残っているのは直近の結果の箱だけ。付与済みなので受取済み(opened,legacy)にし、再加算しない
  function migrateChests(save) {
    save.chests = Array.isArray(save.chests) ? save.chests : [];
    const lr = save.lastResult;
    if (lr && lr.chest && lr.id && !lr.chestId) {
      const id = lr.id + ':chest';
      if (!chestById(save, id)) save.chests.push({ id, status: 'opened', legacy: true, roll: null, result: lr.chest });
      lr.chestId = id;
    }
    return save;
  }

  // ---------- 買い物・装備 ----------
  function canBuy(save, id) {
    const it = D.ITEMS[id]; if (!it || it.rarity !== 'normal' || !it.rank) return '買えない';
    if (it.rank > maxRank(save)) return 'まだ売っていない';
    if (save.inv.items[id]) return '持っている';
    if (save.coins < it.price) return 'コインが足りない';
    return null;
  }
  function buy(save, id) { const e = canBuy(save, id); if (e) return { ok: false, err: e }; save.coins -= D.ITEMS[id].price; save.inv.items[id] = 1; return { ok: true }; }
  function equip(save, slot, id) {
    if (id && (!save.inv.items[id] || D.ITEMS[id].slot !== slot)) return false;
    save.equip[slot] = id || null; return true;
  }
  function bestOwned(save, slot, job) {   // 自動装着の目安（性能が一番高いもの）
    const wt = D.JOBS[job].weapons;
    const own = Object.keys(save.inv.items).map(i => D.ITEMS[i]).filter(i => i.slot === slot && (slot !== 'weapon' || i.cat === 'any' || wt.includes(i.cat)));
    own.sort((a, b) => ((b.atk || b.def || 0) - (a.atk || a.def || 0)));
    return own[0] ? own[0].id : null;
  }

  // ---------- 転職 ----------
  function canChangeJob(save, job) {
    const j = D.JOBS[job]; if (!j) return '不明な職業';
    if (save.active) return '冒険の途中は変えられない';
    if (!save.firstDone) return '最初の冒険のあとに変えられる';
    const lv = jobLevels(save);
    if (j.tier === 'adv') { return j.req.every(r => lv[r] >= 10) ? null : '基本職2つがLv10になると解放'; }
    if (j.tier === 'top') {
      if (j.reqFrom.filter(r => lv[r] >= 20).length < 2) return '上級職2つがLv20になると解放';
      if (!save.trials || !save.trials[j.trial]) return '試練をクリアすると解放';
    }
    return null;
  }

  // ---------- セーブデータ ----------
  function newSave(ms) {
    const jobXp = {}; D.JOB_IDS.forEach(j => { jobXp[j] = 0; });
    return {
      v: SAVE_VERSION, rev: 0, created: ms || 0, name: '', look: { outfit: null },
      advXp: 0, job: D.FIRST_JOB, jobXp, coins: 0, welcomeDone: false, firstDone: false,
      inflate: 1, gacha: { tickets: 0, shards: 0, cnt: 0, combo: 0, bestCombo: 0, total: 0, pity: 0, pulls: 0, dropIn: 4, day: { key: '', n: 0, goal: false } },
      inv: { items: { w_start: 1 }, mats: {}, enhance: {}, fresh: {}, stack: {} }, equip: { weapon: 'w_start', armor: null, acc: null },
      loadout: { skills: null, tactic: 'auto' }, wish: 'sword',
      progress: { step: 0, enemyHp: null, clearedRegions: [], bossKills: {} },
      daily: { maxKey: '', used: {} }, chest: { pity: 0 }, chests: [],
      codex: { enemies: {}, items: {} }, goal: null, seen: {}, active: null, lastResult: null, ledger: { settled: {} }, trials: {}, stats: { adventures: 0 }, settings: { sound: true, vibrate: false }
    };
  }
  // ---------- 既存セーブをインフレ後の物差しへ（レベル・装備の順位・進み具合は保ち、数字だけ大きくする。下がらない） ----------
  const OLD_STEPS = D.REGIONS.map(r => r.points.length * 3 + (r.ch === 1 ? 3 : 4));
  function convXp(oldFn, oldCap, newFn, newCap, xp) {
    const o = levelOf(oldFn, xp || 0, oldCap); if (o.capped) return cum(newFn, Math.min(newCap, o.lv));
    return cum(newFn, o.lv) + Math.floor(newFn(o.lv) * o.into / o.need);
  }
  // 冒険の途中（旧セーブの active）：旧経済では10問の清算まで何ももらえないので、途中までの獲得（答えた分）を旧い物差しのまま先に確定してから換算する
  function settleOldActive(s) {
    const a = s.active; if (!a || !a.basic) return null;
    const N = a.basic.n || 0, Cc = a.basic.c || 0, R = a.reviews && a.reviews.ok ? a.reviews.ok.length : 0, sl = a.slot || {};
    if (a.id && s.ledger && s.ledger.settled && s.ledger.settled[a.id]) return null;
    const xp = (10 * N + 5 * Cc + 5 * R) * (sl.xpMult || 1), coin = (4 * N + 2 * Cc) * (sl.coinMult || 1);
    if (!(xp || coin)) return null;
    if (!levelOf(OLD_NEED.hero, s.advXp || 0, OLD_CAP.hero).capped) s.advXp = (s.advXp || 0) + xp;
    const j = a.hero && a.hero.job; if (j && s.jobXp && s.jobXp[j] != null && !levelOf(OLD_NEED[D.JOBS[j].tier], s.jobXp[j], OLD_CAP.job).capped) s.jobXp[j] += xp;
    s.coins = (s.coins || 0) + coin;
    return { n: N, xp, coin };
  }
  function migrateInflate(s, opt) {
    if (s.inflate) return s;
    const noBonus = !!(opt && opt.noBonus);
    const adv0 = s.stats && s.stats.adventures || 0, act = settleOldActive(s);
    s.advXp = convXp(OLD_NEED.hero, OLD_CAP.hero, NEED.hero, CAP.hero, s.advXp);
    D.JOB_IDS.forEach(j => { const t = NEED[D.JOBS[j].tier]; s.jobXp[j] = convXp(OLD_NEED[D.JOBS[j].tier], OLD_CAP.job, t, CAP.job, s.jobXp[j]); });
    // 道のり：地域と、地域の中の進み具合の割合を保つ
    const p = s.progress; let st = p.step || 0, acc = 0, oldTotal = OLD_STEPS.reduce((a, b) => a + b, 0);
    if (st >= oldTotal) p.step = D.ROUTE.length;
    else { for (let ri = 0; ri < OLD_STEPS.length; ri++) { if (st < acc + OLD_STEPS[ri]) { const nt = D.STEPS_OF[ri]; p.step = D.REGION_START[ri] + Math.min(nt - 1, Math.floor((st - acc) * nt / OLD_STEPS[ri])); break; } acc += OLD_STEPS[ri]; } }
    p.enemyHp = null; s.active = null;
    s.coins = Math.floor((s.coins || 0) * 10);
    s.inv.stack = s.inv.stack || {}; const mats = s.inv.mats; let ore = 0;
    Object.keys(mats).forEach(k => { if (/^ore_\d$/.test(k)) { ore += mats[k]; delete mats[k]; } }); if (ore) mats.ore_1 = ore * 10;
    s.settings = s.settings || {}; if (s.settings.sound == null) s.settings.sound = true;
    const g = ensureGacha(s); let pts = 0;
    if (s.life && +s.life.foodPoints > 0) { pts = Math.floor(s.life.foodPoints / 5); s.life.foodPoints = s.life.foodPoints % 5; }
    const bonus = noBonus ? 0 : 3 + Math.min(27, adv0), ptsT = noBonus ? 0 : pts;
    g.tickets += ptsT + bonus; g.migrated = { pts: ptsT, bonus, active: act, noBonus: noBonus || undefined };   // migrated ＝ 移行済みの印（券を配った記録）
    s.inflate = 1; return s;
  }
  // v1 → v2：外見選択の廃止（顔・髪型・肌・髪色を捨てる。衣装 outfit・職・装備・進行はそのまま）
  // クラウドから読んだセーブを取り込む。端末がすでに移行済み（券を配り済み）なら、旧セーブの移行では券を配らない（二重に付けない）
  function adoptRemote(remote, local) {
    const s = migrateSave(JSON.parse(JSON.stringify(remote)));
    if (!s.inflate && s.progress && s.jobXp && s.stats) migrateInflate(s, { noBonus: !!(local && local.inflate) });
    return s;
  }
  function migrateSave(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
    if (o.v === 1) o.v = SAVE_VERSION;
    if (o.v === SAVE_VERSION && o.look && typeof o.look === 'object') { const ou = o.look.outfit; o.look = { outfit: ou || null }; }
    return o;
  }
  function validateSave(o) {
    const err = [], isObj = x => x && typeof x === 'object' && !Array.isArray(x);
    if (!isObj(o)) return ['保存データが壊れている'];
    if (o.v !== SAVE_VERSION && o.v !== 1) err.push('バージョンが違う');   // v1 は migrateSave で v2 にしてから使う
    ['advXp', 'coins', 'rev'].forEach(k => { if (!Number.isFinite(o[k]) || o[k] < 0) err.push(k + 'が不正'); });
    if (!D.JOBS[o.job]) err.push('職業が不正');
    ['inv', 'equip', 'progress', 'daily', 'chest', 'ledger', 'jobXp', 'loadout'].forEach(k => { if (!isObj(o[k])) err.push(k + 'が不正'); });
    if (isObj(o.jobXp)) D.JOB_IDS.forEach(j => { if (!Number.isFinite(o.jobXp[j]) || o.jobXp[j] < 0) err.push('jobXp.' + j); });
    if (isObj(o.inv) && isObj(o.inv.items)) Object.keys(o.inv.items).forEach(i => { if (!D.ITEMS[i]) err.push('不明な装備 ' + i); });
    if (isObj(o.equip)) ['weapon', 'armor', 'acc'].forEach(s => { const i = o.equip[s]; if (i && !D.ITEMS[i]) err.push('不明な装備 ' + i); });
    if (isObj(o.progress) && !(Number.isInteger(o.progress.step) && o.progress.step >= 0)) err.push('progress.step');
    if (o.active != null && !(isObj(o.active) && o.active.id && o.active.battle)) err.push('冒険の途中データが不正');
    return err;
  }

  // ---------- 保存（revision による排他。失敗は成功扱いにしない） ----------
  // storage: {get(k), set(k,v)}（例外を投げうる）。メモリだけに逃がして成功扱いにはしない
  function makeStore(storage) {
    const readRaw = () => { try { return { ok: true, v: storage.get(LS_RPG) }; } catch (e) { return { ok: false, err: 'read' }; } };
    return {
      // {ok, save, fresh, err}
      load(ms) {
        const r = readRaw(); if (!r.ok) return { ok: false, err: 'storage', save: newSave(ms), fresh: true };
        if (!r.v) return { ok: true, save: newSave(ms), fresh: true };
        try { const o = migrateSave(JSON.parse(r.v)), e = validateSave(o); if (e.length) return { ok: false, err: 'corrupt', detail: e, save: newSave(ms), fresh: true }; return { ok: true, save: o, fresh: false }; }
        catch (e) { return { ok: false, err: 'corrupt', detail: ['JSONが読めない'], save: newSave(ms), fresh: true }; }
      },
      // 読み込み時の rev と保存先の rev が違えば、別のタブが先に進んでいる → 上書きしない
      save(save) {
        const r = readRaw(); if (!r.ok) return { ok: false, err: 'storage' };
        let curRev = -1; if (r.v) { try { curRev = JSON.parse(r.v).rev; } catch (e) { curRev = -2; } }
        if (curRev !== -1 && curRev !== save.rev) return { ok: false, err: 'stale' };
        const next = Object.assign({}, save, { rev: save.rev + 1 }), txt = JSON.stringify(next);
        try { storage.set(LS_RPG, txt); if (storage.get(LS_RPG) !== txt) return { ok: false, err: 'storage' }; } catch (e) { return { ok: false, err: 'storage' }; }
        save.rev = next.rev; return { ok: true };
      }
    };
  }

  // ---------- 書き出し・読み込み ----------
  // 対象：学習stats・選択設定・ゲーム進捗。送信キュー・端末IDは端末固有なので含めない
  function buildExport(parts, ms) {
    return JSON.stringify({ kind: 'ichimon-save', v: 1, at: ms, stats: parts.stats || {}, sel: parts.sel || null, rpg: parts.rpg || null });
  }
  function parseImport(text) {
    let o; try { o = JSON.parse(text); } catch (e) { return { ok: false, err: ['JSONが読めない'] }; }
    if (!o || o.kind !== 'ichimon-save' || o.v !== 1) return { ok: false, err: ['このアプリのセーブではない'] };
    if (!o.stats || typeof o.stats !== 'object' || Array.isArray(o.stats)) return { ok: false, err: ['学習記録が不正'] };
    for (const k of Object.keys(o.stats)) { const x = o.stats[k]; if (!x || typeof x !== 'object' || !Number.isFinite(x.w) || !Number.isFinite(x.c) || !Number.isFinite(x.s)) return { ok: false, err: ['学習記録が不正: ' + k] }; }
    if (o.rpg) { migrateSave(o.rpg); const e = validateSave(o.rpg); if (e.length) return { ok: false, err: e }; }
    return { ok: true, data: o };
  }
  // 現在の状態をバックアップしてから反映。検証に失敗したときは何も変えない。送信キューは触らない
  function applyImport(text, io, ms) {
    const p = parseImport(text); if (!p.ok) return p;
    const backup = buildExport({ stats: JSON.parse(io.get('ichimon.stats.v1') || '{}'), sel: JSON.parse(io.get('ichimon.sel.v1') || 'null'), rpg: JSON.parse(io.get(LS_RPG) || 'null') }, ms);
    try {
      io.set(LS_BACKUP, backup);
      io.set('ichimon.stats.v1', JSON.stringify(p.data.stats));
      if (p.data.sel) io.set('ichimon.sel.v1', JSON.stringify(p.data.sel));
      if (p.data.rpg) {
        const cur = io.get(LS_RPG); let rev = 0, curObj = null; try { curObj = cur ? JSON.parse(cur) : null; rev = curObj ? curObj.rev : 0; } catch (e) {}
        // 移行済みの端末に旧セーブを入れるとき：ここで換算し、券の移行ボーナスは配らない（クラウド読込 adoptRemote と同じ）
        const inc = curObj && curObj.inflate && !p.data.rpg.inflate ? adoptRemote(p.data.rpg, curObj) : p.data.rpg;
        io.set(LS_RPG, JSON.stringify(Object.assign({}, inc, { rev: rev + 1, active: null })));
      }
    } catch (e) { return { ok: false, err: ['保存に失敗した'] }; }
    return { ok: true, backup };
  }

  // ---------- 表示用の組み立て（DOM非依存。計算は既存の成長式 levelOf / nextSkill を使う） ----------
  // 宝箱の中身 → 表示項目。主役は「装備 > 素材 > コイン」の順で1品目、残りは extras（黙って省略しない）
  function chestView(r, job) {
    if (!r) return null;
    const items = [], mk = (kind, id, name, qty, use) => ({ kind, id, name, qty, use });
    let dupOf = null, fit = null;
    if (r.kind === 'multi') {
      (r.got || []).forEach(x => { const it = D.ITEMS[x.item]; items.push(Object.assign(mk('item', x.item, it.name, 1, x.dup ? 'かさね+' + x.stack + '！パワーアップ' : '新しい装備を手に入れた！'), { dup: !!x.dup, stack: x.stack, tier: it.tier, delta: x.delta, newBest: x.newBest })); });
      const j0 = job && D.JOBS[job], f0 = (r.got || [])[0], it0 = f0 && D.ITEMS[f0.item];
      fit = it0 && !(it0.slot === 'weapon' && j0 && it0.cat !== 'any' && !j0.weapons.includes(it0.cat)) ? { ok: true } : { ok: false, job: j0 ? j0.name : '' };
      Object.keys(r.mats || {}).forEach(k => items.push(mk('mat', k, oreName(1), r.mats[k], '装備を強くする強化の石')));
      if (r.food) items.push(mk('mat', 'food', 'ペットのエサ', r.food, 'ペットを育てる'));
      if (r.coin) items.push(mk('coin', 'coin', 'コイン', r.coin, '街での買い物に使える'));
      const ord = { item: 0, mat: 1, coin: 2 }; items.sort((a, b) => ord[a.kind] - ord[b.kind]);
      return { items, primary: items[0] || null, extras: items.slice(1), dupOf: null, fit, coin: r.coin || 0 };
    }
    if (r.kind === 'rare' && r.item) {
      const it = D.ITEMS[r.item];
      if (r.dup) { dupOf = { id: r.item, name: it.name }; items.push(mk('item', r.item, it.name, 1, 'かさね+' + (r.stack || 1) + '！パワーアップ')); items[0].dup = true; dupOf = null; }
      else {
        items.push(mk('item', r.item, it.name, 1, '新しい装備を手に入れた！'));
        const j = job && D.JOBS[job];
        fit = !(it.slot === 'weapon' && j && it.cat !== 'any' && !j.weapons.includes(it.cat)) ? { ok: true } : { ok: false, job: j.name };
      }
    }
    if (r.kind !== 'rare' || !r.dup) Object.keys(r.mats || {}).forEach(k => items.push(mk('mat', k, oreName(+k.slice(4)), r.mats[k], '装備を強くする素材')));
    else Object.keys(r.mats || {}).forEach(k => { if (k !== items[0].id) items.push(mk('mat', k, oreName(+k.slice(4)), r.mats[k], '装備を強くする素材')); });
    if (r.coin) items.push(mk('coin', 'coin', 'コイン', r.coin, '街での買い物に使える'));
    const order = { item: 0, mat: 1, coin: 2 }; items.sort((a, b) => order[a.kind] - order[b.kind]);
    return { items, primary: items[0] || null, extras: items.slice(1), dupOf, fit, coin: r.coin || 0 };
  }
  // 成長ゲージ：現在の職業の「次のレベルまで」。levelOf の into/need をそのまま使う（丸めない）
  function growthView(job, xp, o) {
    o = o || {};
    const jl = jobLevel(job, xp), nx = nextSkill(job, xp);
    const v = { job, lv: jl.lv, lvFrom: o.lvFrom == null ? jl.lv : o.lvFrom, capped: jl.capped, into: jl.into, need: jl.need,
      remain: jl.capped ? 0 : jl.need - jl.into, ratio: jl.capped ? null : jl.into / jl.need, nextLv: jl.capped ? null : jl.lv + 1,
      sub: jl.capped ? null : nx ? { type: 'next', lv: nx.skill.lv, skill: nx.skill.id } : { type: 'all' } };
    v.up = v.lv > v.lvFrom; v.advUp = o.advFrom != null && o.advTo != null && o.advTo > o.advFrom ? { from: o.advFrom, to: o.advTo } : null;
    return v;
  }
  return { migrateInflate, adoptRemote, ensureGacha, grantAnswer, discoverPet, untilNext, comboMult, xpPerCorrect, coinPerCorrect, coinScale, pullGear, pullGacha, pityLeft, PITY_AT, GACHA_W, GACHA_BAND, gainGear, gachaPull, bestPw, effPw, stackOf, XQ, QPL, OLD_NEED, OLD_CAP, DAILY_GOAL, DAILY_TICKETS, CORRECT_PER_TICKET, TIER_IDX, LS_RPG, LS_BACKUP, SAVE_VERSION, migrateSave, WELCOME_COIN, ADV_UNIT, REVIEW_MAX, NEED, CAP, cum, levelOf, jobLevel, heroLevel, jobLevels, nextSkill, dayKey, xpMultOf, coinMultOf, todayKey, reserveSlot, hashStr, rngFrom, maxRank, oreId, oreName, addMat, grantItem, rewardTotals, chestView, growthView, rollChest, applyChest, addSealedChest, chestById, sealedChests, openChest, openChestPersist, migrateChests, canBuy, buy, equip, bestOwned, canChangeJob, newSave, validateSave, makeStore, buildExport, parseImport, applyImport };
});
