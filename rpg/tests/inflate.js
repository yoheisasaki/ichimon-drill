'use strict';
// node rpg/tests/inflate.js — 報酬インフレ（1問ごとの付与・ガチャ・宝箱・既存セーブの移行）のDOM不要テスト
const fs = require('fs'), path = require('path');
const D = require('../js/rpg-data.js'), W = require('../js/rpg-world.js'), C = require('../js/rpg-core.js'), B = require('../js/rpg-battle.js'), M = require('../js/rpg-meta.js'), A = require('../js/rpg-adventure.js');
const LF = require('../js/rpg-life.js').RPGLife;
let pass = 0, fail = 0; const failures = [];
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; failures.push(name + ' → ' + e.message); } }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'ok でない'); }
const DIR = path.join(__dirname, 'saves'), NAMES = ['day01', 'day14', 'ch1end', 'ch2end', 'maingoal', 'postgame'];
const load = n => JSON.parse(fs.readFileSync(path.join(DIR, n + '.json'), 'utf8'));
// 旧（インフレ前）の値
const OLD_WATK = [8, 14, 22, 32, 44, 58], OLD_ADEF = [6, 10, 15, 21, 28, 36];
const oldStats = (L, job, w, a) => { const m = D.JOBS[job].mod; return { hp: Math.floor((50 + 5 * (L - 1)) * m[0]), atk: Math.floor((10 + 2 * (L - 1)) * m[1]) + w, def: Math.floor((4 + Math.floor((L - 1) / 2)) * m[2]) + a }; };

NAMES.forEach(n => t('旧セーブ ' + n + '：起動（ensure）で移行、レベル・装備・進み具合・戦闘の数字が下がらない', () => {
  const o = load(n), before = JSON.parse(JSON.stringify(o)), oldHero = C.levelOf(C.OLD_NEED.hero, before.advXp, C.OLD_CAP.hero);
  const oldJob = {}; D.JOB_IDS.forEach(j => { oldJob[j] = C.levelOf(C.OLD_NEED[D.JOBS[j].tier], before.jobXp[j] || 0, C.OLD_CAP.job).lv; });
  ok(!o.inflate); eq(o.v === 1 || o.v === 2, true);
  const s = M.ensure(C.migrateSave(o));
  eq(C.validateSave(s), [], '移行後も検証を通る'); eq(s.v, 2); ok(s.inflate === 1);
  const hero = C.heroLevel(s.advXp); ok(hero.lv >= oldHero.lv, 'Lv ' + hero.lv + '<' + oldHero.lv);
  D.JOB_IDS.forEach(j => ok(C.jobLevel(j, s.jobXp[j]).lv >= oldJob[j], j + ' ' + C.jobLevel(j, s.jobXp[j]).lv + '<' + oldJob[j]));
  ok(s.coins >= before.coins, 'コイン'); Object.keys(before.inv.items).forEach(id => ok(s.inv.items[id], '装備 ' + id + ' が残る'));
  eq(s.equip, before.equip, '装備はそのまま'); eq(s.progress.clearedRegions, before.progress.clearedRegions, '地域クリアは保つ');
  // 進み具合：地域と地域内の割合を保つ（昔の step 0 は今も step 0、昔の完了は今も完了）
  if (before.progress.step === 0) eq(s.progress.step, 0); if (before.progress.step >= 300) eq(s.progress.step, D.ROUTE.length);
  if (before.progress.step > 0 && before.progress.step < 300) { const ri = D.ROUTE[s.progress.step].region, oldStart = D.REGIONS.slice(0, ri).reduce((a, r) => a + r.points.length * 3 + (r.ch === 1 ? 3 : 4), 0); ok(before.progress.step >= oldStart, '同じ地域'); ok(before.progress.step < oldStart + D.REGIONS[ri].points.length * 3 + (D.REGIONS[ri].ch === 1 ? 3 : 4), '同じ地域'); }
  // 戦闘の数字（主人公のHP・攻撃・防御）は昔より大きい
  const jl = C.jobLevels(s), eqp = Object.assign({}, s.equip, { enh: {}, stk: {} }), ns = B.heroStats(hero.lv, s.job, jl[s.job], eqp);
  const wi = D.ITEMS[s.equip.weapon], ai = s.equip.armor && D.ITEMS[s.equip.armor], os = oldStats(oldHero.lv, s.job, wi ? OLD_WATK[Math.max(0, (wi.rank || 1) - 1)] : 3, ai ? OLD_ADEF[ai.rank - 1] : 0);
  ok(ns.maxHp >= os.hp && ns.atk >= os.atk && ns.def >= os.def, JSON.stringify({ ns, os }));
  ok(s.gacha.tickets >= 3, '「今までのぶん」の券'); eq(s.active, null); ['progress', 'inv', 'jobXp', 'daily', 'chest'].forEach(k => ok(s[k] && typeof s[k] === 'object', k));
  const again = JSON.stringify(M.ensure(JSON.parse(JSON.stringify(s)))), now = JSON.stringify(s); eq(again, now, '2回目の ensure は何も変えない（二重付与なし）');
  // そのまま冒険を1回遊べる
  const ms = Date.UTC(2026, 10, 30, 1); A.begin(s, ms); for (let i = 0; i < 10; i++) A.recordAnswer(s, { rid: 'm' + i, kind: 'basic', correct: i % 3 !== 0, qid: 'q' }, ms); const r = A.settle(s, ms); ok(r && r.xp > 0 && r.coin > 0, '移行後の冒険が回る');
}));
t('旧セーブ：ためた点数は 5pt=券1枚 に交換（余りは残す）。旧鉱石は「強化の石」1種に10倍でまとまる', () => {
  const o = load('ch1end'); o.life = { foodPoints: 23, food: 2 }; const s = M.ensure(C.migrateSave(o));
  eq(s.gacha.migrated.pts, 4); eq(s.life.foodPoints, 3); eq(s.inv.mats.ore_1, (106 + 102 + 4) * 10); ok(!s.inv.mats.ore_2 && !s.inv.mats.ore_3);
});
t('母のクラウド同期：save.v は2のまま、必須キー（progress/inv/jobXp/daily/chest）があり、移行後のセーブも rpg-cloud の検証（validateSave+migrateSave）を通る', () => {
  const s = M.ensure(C.newSave(0)); eq(s.v, 2); eq(C.SAVE_VERSION, 2); ['progress', 'inv', 'jobXp', 'daily', 'chest'].forEach(k => ok(s[k] && typeof s[k] === 'object', k));
  const viaCloud = x => C.validateSave(C.migrateSave(JSON.parse(JSON.stringify(x)))); eq(viaCloud(s), []);
  NAMES.forEach(n => { const m = M.ensure(C.migrateSave(load(n))); eq(m.v, 2); eq(viaCloud(m), [], n); eq(M.ensure(JSON.parse(JSON.stringify(m))).inflate, 1); });
  const fromOld = M.ensure(JSON.parse(JSON.stringify(Object.assign(load('day14'), { v: 2 })))); eq(fromOld.v, 2);
});
t('新規セーブ：音は初期オン。ガチャ・かさね・券の欄がある', () => { const s = M.ensure(C.newSave(0)); eq(s.settings.sound, true); eq(s.gacha.tickets, 0); eq(s.inv.stack, {}); eq(s.inflate, 1); });
t('あと◯問：次のレベル・次のガチャ券・次の宝箱・次のボスを返す。0問のときは1以上', () => {
  const s = M.ensure(C.newSave(0)), u = C.untilNext(s); ok(u.level >= 1 && u.ticket >= 1 && u.ticket <= 5 && u.chest === 10 && u.boss > 0 && u.bossEnd >= u.boss, JSON.stringify(u)); ok(u.nearest);
  for (let i = 0; i < 4; i++) C.grantAnswer(s, { correct: true, rid: 'u' + i, ms: 1 }); eq(C.untilNext(s).ticket, 1);
  A.begin(s, 1); A.recordAnswer(s, { rid: 'z1', kind: 'basic', correct: true }, 1); eq(C.untilNext(s).chest, 9);
});
t('レベルが上がる問数は最後まで10〜16問ほど（正答率70%・90%で、序盤・中盤・終盤）', () => {
  [0.7, 0.9].forEach(acc => {
    const s = M.ensure(C.newSave(0)), rng = C.rngFrom('lv' + acc), lvQ = [1]; let q = 0; s.firstDone = true;
    while (q < 1200) { const ok_ = rng() < acc; q++; const g = C.grantAnswer(s, { correct: ok_, rid: 'l' + q, ms: Date.UTC(2026, 10, 18 + Math.floor(q / 20)) }); for (let k = g.adv.from; k < g.adv.to; k++) lvQ.push(q); }
    const ivl = (a, b) => { const n = lvQ.filter(x => x > a && x <= b).length; return n ? (b - a) / n : 999; };
    [[0, 150], [300, 600], [900, 1200]].forEach(([a, b]) => { const v = ivl(a, b); ok(v >= 7 && v <= 17, acc + ' ' + a + '-' + b + ' → ' + v.toFixed(1) + '問'); });
  });
});
t('ペット：累計60問ごとの自動解放はない。最初のたまごのあと、ボス初撃破・ガチャ（SR以上）で出会う。未発見は図鑑に影（所持なし）', () => {
  const s = M.ensure(C.newSave(0)); const l = LF.ensure(s); eq(Object.keys(l.pets), []); eq(l.party, []); LF.sync(s, 500, '2026-11-30', 0); eq(Object.keys(s.life.pets), [], '累計500問でも増えない');
  C.discoverPet(s, 'first'); eq(Object.keys(s.life.pets), ['dragon']); eq(s.life.party, ['dragon']); C.discoverPet(s, 'boss'); eq(Object.keys(s.life.pets), ['dragon', 'wolf']);
  const t2 = M.ensure(C.newSave(0)); t2.gacha.tickets = 400; let found = 0; C.gachaPull(t2, 'all'); found = Object.keys(t2.life && t2.life.pets || {}).length; ok(found >= 1, 'ガチャでたまに出会う ' + found);
  LF.ensure(s); eq(LF.earnFoodPoint(s, 'r1'), false, 'ポイントは廃止');
});
t('宝箱を開けると全部が「新品 or かさね」。強い物を持つほど鉱石だけ・低ランクだけは出ない。自動装備は新しい最強だけ', () => {
  const s = M.ensure(C.newSave(0)); s.progress.clearedRegions = ['meadow', 'waterland', 'sandsea']; eq(C.maxRank(s), 2);
  for (let i = 0; i < 40; i++) { const id = 'c' + i; C.addSealedChest(s, id, C.rollChest(s, id), {}); const r = C.openChest(s, id).result; ok(r.got.length >= 2); r.got.forEach(g => { ok(D.ITEMS[g.item].rank >= 1 && (g.newBest || g.dup || !g.usable || g.delta === 0)); }); }
  ['weapon', 'armor', 'acc'].forEach(sl => { const b = C.bestPw(s, sl, 'warrior'); ok(b >= D.ITEMS[sl === 'weapon' ? 'w_sword_1' : sl === 'armor' ? 'a_heavy_1' : 'x_charm_1'].pw, sl); const eqid = s.equip[sl]; if (eqid) ok(C.effPw(s, eqid) >= b * 0.999 || !D.ITEMS[eqid].pw, sl + ' 最強を装備'); });
});
t('1日目と1週目：20問の1日で、券・ガチャ・宝箱・落とし物がたくさん出る（正答率70%）', () => {
  const s = M.ensure(C.newSave(0)), rng = C.rngFrom('d1'); let tk = 0, dr = 0, ch = 0; s.firstDone = true;
  for (let k = 0; k < 2; k++) { const ms = Date.UTC(2026, 10, 18, 1 + k); A.begin(s, ms); for (let i = 0; i < 10; i++) { const r = A.recordAnswer(s, { rid: 'd' + k + i, kind: 'basic', correct: rng() < 0.7, qid: 'q' }, ms); tk += r.gain.tickets; dr += r.gain.drops.length; } const res = A.settle(s, ms); if (res.chestId) ch++; }
  ok(tk >= 5 && tk <= 10, '券 ' + tk); ok(dr >= 4, '落とし物 ' + dr); eq(ch, 2); const gp = C.gachaPull(s, 'all'); ok(gp.results.length >= 5 && gp.results.length <= 10, 'ガチャ ' + gp.results.length);
});
// ---- 追加：冒険の途中・クラウド再読込・街の入口・色違い新品 ----
// 旧セーブ（v1/v2）に「10問の途中」（旧経済では未清算）を足したもの
const withActive = (n, N, Cc, R, slot) => { const o = load(n); o.active = { id: 'advX-1', no: 9, started: 1, step: o.progress.step, route: {}, enemyId: 'slime', hero: { job: o.job, jobLv: 1, advLv: 1, equip: o.equip }, slot: slot || null, basic: { n: N, c: Cc }, reviews: { ok: new Array(R).fill('o'), pending: [], used: 0 }, seq: N, events: {}, battle: {} }; return o; };
NAMES.forEach(n => t('旧セーブ ' + n + ' ＋冒険の途中：捨てずに清算（答えた分の獲得を確定）してから移行。レベルも所持金も下がらない', () => {
  const base = load(n), o = withActive(n, 6, 4, 1, { no: 2, key: 'k', xpMult: 2, coinMult: 2 });
  const plain = M.ensure(C.migrateSave(JSON.parse(JSON.stringify(base)))), s = M.ensure(C.migrateSave(o));
  eq(C.validateSave(s), [], '検証を通る'); eq(s.active, null);
  const xp = (10 * 6 + 5 * 4 + 5 * 1) * 2, coin = (4 * 6 + 2 * 4) * 2;
  eq(s.gacha.migrated.active, { n: 6, xp, coin }, '清算の記録');
  ok(s.coins >= plain.coins + coin * 10 - 1, 'コインが増える ' + s.coins + ' vs ' + plain.coins);
  ok(s.advXp >= plain.advXp && s.jobXp[s.job] >= plain.jobXp[s.job], 'EXPが増える（捨てていない）');
  ok(C.heroLevel(s.advXp).lv >= C.heroLevel(plain.advXp).lv);
  eq(JSON.stringify(M.ensure(JSON.parse(JSON.stringify(s)))), JSON.stringify(s), '2回目は何も変えない（清算の二重付与なし）');
}));
t('冒険の途中が0問・清算済みの箱IDなら何も足さない。スロット無し（null）は×1で計算', () => {
  const a = M.ensure(C.migrateSave(withActive('day14', 0, 0, 0))), b = M.ensure(C.migrateSave(load('day14'))); eq(a.gacha.migrated.active, null); eq(a.coins, b.coins); eq(a.advXp, b.advXp);
  const o = withActive('day14', 10, 10, 0); o.ledger.settled['advX-1'] = { xp: 1, coin: 1 }; const c = M.ensure(C.migrateSave(o)); eq(c.gacha.migrated.active, null); eq(c.coins, b.coins);
  const d = M.ensure(C.migrateSave(withActive('day14', 3, 3, 0))); eq(d.gacha.migrated.active, { n: 3, xp: 45, coin: 18 });
});
NAMES.forEach(n => t('クラウドの旧セーブを読み直しても、端末が移行済みなら移行ボーナス（券）を二重に配らない：' + n, () => {
  const local = M.ensure(C.migrateSave(load(n))), t0 = local.gacha.tickets; ok(t0 >= 3);
  const remote = load(n); ok(!remote.inflate);
  const s = M.ensure(C.adoptRemote(remote, local)); eq(s.inflate, 1); eq(s.gacha.tickets, 0, '券は足さない'); eq(s.gacha.migrated.bonus, 0); eq(s.gacha.migrated.pts, 0);
  eq(C.validateSave(s), []); eq(s.advXp, local.advXp, 'EXPの換算は端末と同じ'); eq(s.coins, local.coins);
  eq(JSON.stringify(M.ensure(C.adoptRemote(JSON.parse(JSON.stringify(s)), local))), JSON.stringify(s), '何度読んでも同じ');
  const fresh = M.ensure(C.adoptRemote(load(n), null)); ok(fresh.gacha.tickets >= 3, '端末が未移行（初回）なら従来どおり配る');
  const already = Object.assign({}, local); eq(JSON.stringify(C.adoptRemote(already, local)), JSON.stringify(M.ensure(C.migrateSave(JSON.parse(JSON.stringify(already))))), '移行済みのクラウドはそのまま');
}));
t('街の入口：実績はもとの位置に戻り、ガチャは別の入口（9つ目・横いっぱい）として足してある', () => {
  const src = fs.readFileSync(path.join(__dirname, '../js/rpg-screens.js'), 'utf8'), css = fs.readFileSync(path.join(__dirname, '../css/rpg-screens.css'), 'utf8');
  const m = src.match(/const TILES = \[(.*)\];/)[1], ids = [...m.matchAll(/\['(\w+)', '/g)].map(x => x[1]);
  eq(ids, ['shop', 'jobs', 'forge', 'codex', 'equip', 'loadout', 'ach', 'look', 'gacha']); ok(/\.t-gacha\{[^}]*grid-column:1\/-1/.test(css)); ok(/\.t-ach\{/.test(css)); ok(/VIEWS\.ach\s*=/.test(src), '実績の画面がある');
});
t('色違い：属性8種×60＝480種。後半（最強を持っていても）ガチャから未所持の色違いが「新品」で出続け、最強は下がらない', () => {
  eq(Object.values(D.ITEMS).filter(i => i.rarity === 'gacha').length, 480); eq(D.ATTRS.length, 8);
  ['postgame', 'ch2end'].forEach(n => {
    const s = M.ensure(C.migrateSave(load(n))); s.gacha.tickets = 300; const bestBefore = ['weapon', 'armor', 'acc'].map(sl => C.bestPw(s, sl, s.job)), own0 = Object.keys(s.inv.items).length;
    const r = C.gachaPull(s, 'all').results, fresh = r.filter(x => !x.dup).length; ok(fresh >= 30, n + ' 新品 ' + fresh + '/300');
    ['weapon', 'armor', 'acc'].forEach((sl, i) => ok(C.bestPw(s, sl, s.job) >= bestBefore[i], '最強が下がらない'));
    eq(Object.keys(s.inv.items).length, own0 + fresh); Object.keys(s.inv.items).forEach(id => ok(s.codex.items[id], '図鑑に載る'));
    r.filter(x => !x.dup).forEach(x => ok(x.delta >= 0 && (x.newBest || x.delta === 0 || !x.usable)));
  });
  const s = M.ensure(C.migrateSave(load('postgame'))); s.gacha.tickets = 40; const id = C.gachaPull(s, 1).results[0].item, st0 = s.inv.stack[id] || 0; s.inv.items[id] = 1; const g2 = C.gainGear(s, id); eq(g2.dup, true); eq(s.inv.stack[id], st0 + 1, 'ダブりは かさね+1');
});
NAMES.forEach(n => t('ファイル取り込み：移行済みの端末に旧セーブを入れても、券（移行ボーナス）を二重に配らない：' + n, () => {
  const mem = {}, io = { get: k => (k in mem ? mem[k] : null), set: (k, v) => { mem[k] = v; } };
  const local = M.ensure(C.migrateSave(load(n))); ok(local.gacha.tickets >= 3); io.set(C.LS_RPG, JSON.stringify(local)); io.set('ichimon.stats.v1', '{}');
  const old = load(n); ok(!old.inflate);
  const r = C.applyImport(C.buildExport({ stats: {}, sel: null, rpg: old }, 1), io, 2); eq(r.ok, true);
  const s = M.ensure(C.migrateSave(JSON.parse(io.get(C.LS_RPG)))); eq(s.inflate, 1); eq(s.gacha.tickets, 0, '券は足さない'); eq(s.gacha.migrated.bonus, 0); eq(C.validateSave(s), []);
  eq(s.advXp, local.advXp, 'EXPの換算は端末と同じ'); eq(s.coins, local.coins); eq(s.active, null);
}));
t('ファイル取り込み：未移行の端末（保存なし）に旧セーブを入れたら従来どおり移行ボーナスを配る', () => {
  const mem = {}, io = { get: k => (k in mem ? mem[k] : null), set: (k, v) => { mem[k] = v; } }; io.set('ichimon.stats.v1', '{}');
  const r = C.applyImport(C.buildExport({ stats: {}, sel: null, rpg: load('day14') }, 1), io, 2); eq(r.ok, true);
  const s = M.ensure(C.migrateSave(JSON.parse(io.get(C.LS_RPG)))); ok(s.gacha.tickets >= 3, '配る');
});
t('ファイル取り込み：移行済みの旧セーブを入れても二重換算しない', () => {
  const mem = {}, io = { get: k => (k in mem ? mem[k] : null), set: (k, v) => { mem[k] = v; } };
  const local = M.ensure(C.migrateSave(load('day14'))); io.set(C.LS_RPG, JSON.stringify(local)); io.set('ichimon.stats.v1', '{}');
  C.applyImport(C.buildExport({ stats: {}, sel: null, rpg: local }, 1), io, 2);
  const s = JSON.parse(io.get(C.LS_RPG)); eq(s.advXp, local.advXp); eq(s.coins, local.coins); eq(s.gacha.tickets, local.gacha.tickets);
});
console.log(JSON.stringify({ pass, fail, failures }, null, 1));
process.exit(fail ? 1 : 0);
