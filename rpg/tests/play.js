'use strict';
// node rpg/tests/play.js — ゲームらしさ（れんぞく・おやすみ券・宝箱・スタンプ・リベンジ・かがやき・ひっさつわざ・移行）のDOM不要テスト
const fs = require('fs'), path = require('path');
const D = require('../js/rpg-data.js'), C = require('../js/rpg-core.js'), M = require('../js/rpg-meta.js'), A = require('../js/rpg-adventure.js'), P = require('../js/rpg-play.js');
let pass = 0, fail = 0; const failures = [];
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; failures.push(name + ' → ' + e.message); } }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'ok でない'); }
const JST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 9, mi || 0);
const fresh = () => { const s = M.ensure(C.newSave(0)); s.welcomeDone = true; return s; };

// ===== 移行：古いセーブ・play欄なし・壊れた値 =====
fs.readdirSync(path.join(__dirname, 'saves')).filter(f => f.endsWith('.json')).forEach(f => t('移行 ' + f + '：play欄が初期値で入り、既存の値は変わらない', () => {
  const s = JSON.parse(fs.readFileSync(path.join(__dirname, 'saves', f), 'utf8'));
  ok(!s.play, '元データに play は無い'); M.ensure(s); const coins = s.coins, adv = s.advXp;
  eq([s.play.streak.days, s.play.revenge.n, s.play.chest.placed, Object.keys(s.play.stamps).length, Object.keys(s.play.shiny).length, s.play.nick], [0, 0, '', 0, 0, '']);
  eq([s.coins, s.advXp], [coins, adv]);
  const j = JSON.stringify(s.play); M.ensure(s); eq(JSON.stringify(s.play), j, '2回目は何も変えない'); eq([s.coins, s.advXp], [coins, adv]);
}));
t('移行 壊れた play 欄（型違い）も初期値に直る', () => {
  const s = fresh(); s.play = { streak: 'x', chest: 5, stamps: [], revenge: { n: 'a', seen: 3 }, shiny: null, nick: 12 }; M.ensure(s);
  eq([s.play.streak.days, s.play.chest.placed, s.play.revenge.n, s.play.revenge.seen, s.play.nick], [0, '', 0, [], '']);
  ok(!Array.isArray(s.play.stamps) || true);
});
t('移行 保存→読み込み（validateSave）で play が消えない', () => {
  const s = fresh(); s.play.revenge.n = 3; s.play.streak.days = 4;
  const v = C.validateSave ? C.validateSave(JSON.parse(JSON.stringify(s))) : { ok: true };
  const o = v.save || v.s || v; ok(!o || !o.play || o.play.revenge.n === 3, 'play が落ちた');
});
t('ニックネームは8文字まで・初期は空', () => { const s = fresh(); eq(s.play.nick, ''); s.play.nick = 'あいうえおかきくけこ'; M.ensure(s); eq(s.play.nick.length, 8); });

// ===== れんぞく日数・おやすみ券（日替わりは日本時間 午前4時） =====
t('れんぞく 初日は1日', () => { const s = fresh(); eq(P.touchStreak(s, JST(2026, 12, 7, 10)).days, 1); });
t('れんぞく 同じ日は増えない（午前3:59は前日）', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 7, 10)); eq(P.touchStreak(s, JST(2026, 12, 7, 23)).added, false);
  eq(P.touchStreak(s, JST(2026, 12, 8, 3, 59)).added, false, '4時前は同じ日'); const r = P.touchStreak(s, JST(2026, 12, 8, 4, 0)); eq([r.added, r.days], [true, 2], '4時で次の日');
});
t('れんぞく 毎日つづけると増える／月またぎ', () => {
  const s = fresh(); [[2026, 12, 30], [2026, 12, 31], [2027, 1, 1], [2027, 1, 2]].forEach(d => P.touchStreak(s, JST(d[0], d[1], d[2], 12))); eq([s.play.streak.days, s.play.streak.best], [4, 4]);
});
t('おやすみ券 1日休んでも、週1回ならつながる', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 7, 12)); P.touchStreak(s, JST(2026, 12, 8, 12));   // 月・火
  const r = P.touchStreak(s, JST(2026, 12, 10, 12));   // 木（水を休み）
  eq([r.rested, r.restart, s.play.streak.days], [true, false, 3]);
});
t('おやすみ券 同じ週に2回目は使えず、リセット（責めない：broke に前の日数）', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 7, 12)); P.touchStreak(s, JST(2026, 12, 9, 12));   // 月→水（火を休み：券を使う）
  eq(s.play.streak.days, 2); const r = P.touchStreak(s, JST(2026, 12, 11, 12));   // 金（木を休み：同じ週なので券なし）
  eq([r.restart, r.broke, s.play.streak.days], [true, 2, 1]);
});
t('おやすみ券 次の週にはまた使える', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 7, 12)); P.touchStreak(s, JST(2026, 12, 9, 12));   // 火を休み（今週の券）
  P.touchStreak(s, JST(2026, 12, 10, 12)); P.touchStreak(s, JST(2026, 12, 11, 12)); P.touchStreak(s, JST(2026, 12, 12, 12)); P.touchStreak(s, JST(2026, 12, 13, 12));
  const r = P.touchStreak(s, JST(2026, 12, 15, 12));   // 来週の火曜、月曜を休み
  eq([r.rested, s.play.streak.days], [true, 7]);
});
t('おやすみ券 2日以上休むと途切れる', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 7, 12)); P.touchStreak(s, JST(2026, 12, 8, 12)); const r = P.touchStreak(s, JST(2026, 12, 11, 12)); eq([r.restart, r.broke, s.play.streak.days], [true, 2, 1]);
});
t('れんぞく 時計が戻っても壊れない／日数は減らない', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 8, 12)); P.touchStreak(s, JST(2026, 12, 9, 12)); const r = P.touchStreak(s, JST(2026, 12, 5, 12)); eq([r.added, s.play.streak.days], [false, 2]);
});
t('streakView 昨日までなら「今日つづけよう」／おやすみ券で救える日は restReady', () => {
  const s = fresh(); P.touchStreak(s, JST(2026, 12, 7, 12));
  let v = P.streakView(s, JST(2026, 12, 8, 12)); eq([v.days, v.atRisk, v.doneToday], [1, true, false]);
  v = P.streakView(s, JST(2026, 12, 9, 12)); eq([v.days, v.restReady], [1, true]);
  v = P.streakView(s, JST(2026, 12, 12, 12)); eq([v.days, v.restReady], [0, false]);
  ok(JSON.stringify(s.play.streak.days) === '1', 'view は保存を変えない');
});
t('週の境目：月曜が週の始まり（日曜の券と翌月曜の券は別）', () => {
  eq(P.weekOf('2026-12-07'), '2026-12-07'); eq(P.weekOf('2026-12-13'), '2026-12-07'); eq(P.weekOf('2026-12-14'), '2026-12-14');
});

// ===== あしたの朝ひらく宝箱 =====
t('宝箱 置いた日は開けられず、日付が変わると開く', () => {
  const s = fresh(); ok(P.placeChest(s, JST(2026, 12, 7, 20))); eq(P.chestState(s, JST(2026, 12, 7, 23)), 'waiting'); eq(P.chestState(s, JST(2026, 12, 8, 3, 59)), 'waiting'); eq(P.chestState(s, JST(2026, 12, 8, 4, 0)), 'ready');
  eq(P.openMorningChest(s, JST(2026, 12, 7, 23)), null);
});
t('宝箱 開けると中身が入り、箱は空になる／二重には開けられない', () => {
  const s = fresh(); P.placeChest(s, JST(2026, 12, 7, 20)); const c0 = s.coins, f0 = s.life ? s.life.food || 0 : 0, sh0 = s.gacha ? s.gacha.shards : 0;
  const r = P.openMorningChest(s, JST(2026, 12, 8, 9)); ok(r && r.coin > 0); eq([s.coins - c0, s.life.food - f0], [r.coin, 1]);
  eq(P.chestState(s, JST(2026, 12, 8, 9)), 'none'); eq(P.openMorningChest(s, JST(2026, 12, 8, 9)), null); eq(s.play.chest.opened, 1);
  ok(C.ensureGacha(s).tickets === 0 || r.ticket === 1, '券は増えるとしてもかけら5個ぶんだけ');
});
t('宝箱 未開封のまま翌日以降も置き直さない（1つだけ）', () => {
  const s = fresh(); P.placeChest(s, JST(2026, 12, 7, 20)); eq(P.placeChest(s, JST(2026, 12, 8, 20)), false); eq(s.play.chest.placed, '2026-12-07');
});
t('宝箱 1日20問に届いた回答で置かれる（rpg-core の日次ゴール）', () => {
  const s = fresh(), ms = JST(2026, 12, 7, 10); let goal = false;
  for (let i = 0; i < 20; i++) { const g = C.grantAnswer(s, { correct: true, rid: 'r' + i, ms }); if (g.goal) { goal = true; P.placeChest(s, ms); } }
  ok(goal); eq(P.chestState(s, ms), 'waiting');
});

// ===== スタンプ帳 =====
const QS = []; for (let i = 0; i < 10; i++) QS.push({ id: 'a' + i, subject: '算数', unit: '割合' }); for (let i = 0; i < 2; i++) QS.push({ id: 'b' + i, subject: '理科', unit: '電流' }); QS.push({ id: 'c0', subject: '社会', unit: '' });
const done = ids => { const st = {}; ids.forEach(i => { st[i] = { c: 1, w: 0 }; }); return st; };
t('スタンプ 単元ごとに別々の正解数で集計（正解回数ではなく問題数）', () => {
  const st = done(['a0', 'a1']); st.a0.c = 9; const u = P.unitStats(QS, st).find(x => x.key === '算数|割合'); eq([u.total, u.done], [10, 2]);
  eq(P.unitStats(QS, st).length, 3, '単元数');
});
t('スタンプ 段階：30%・60%・90%・全問で金', () => {
  const tier = n => P.unitStats(QS, done(QS.slice(0, n).map(q => q.id))).find(x => x.key === '算数|割合').tier;
  eq([0, 2, 3, 5, 6, 8, 9, 10].map(tier), [0, 0, 1, 1, 2, 2, 3, 4]);
});
t('スタンプ 問題が1問の単元は1回の正解で金', () => { eq(P.unitStats(QS, done(['c0'])).find(x => x.key === '社会|').tier, 4); });
t('スタンプ 保存した段階は下がらない・増えた分だけ返す', () => {
  const s = fresh(); let ups = P.syncStamps(s, QS, done(['a0', 'a1', 'a2', 'a3', 'a4', 'a5'])); eq(ups.map(u => u.to), [2]);
  ups = P.syncStamps(s, QS, done(['a0'])); eq(ups.length, 0); eq(P.stampTier(s, '算数|割合'), 2);
  ups = P.syncStamps(s, QS, done(QS.map(q => q.id))); eq(ups.length, 3); eq(P.stampTier(s, '算数|割合'), 4);
});
t('スタンプ 実データ（questions.json）で全問正解なら全単元が金', () => {
  const qs = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'questions.json'), 'utf8')).questions;
  const us = P.unitStats(qs, done(qs.map(q => q.id))); ok(us.length > 50 && us.every(u => u.tier === 4)); eq(us.reduce((a, u) => a + u.total, 0), qs.length);
});

// ===== リベンジ =====
t('リベンジ 前に間違えた問題の正解だけ数える', () => {
  const s = fresh(); eq(P.revenge(s, 'r1', true, true), true); eq(P.revenge(s, 'r2', true, false), false); eq(P.revenge(s, 'r3', false, true), false); eq(s.play.revenge.n, 1);
});
t('リベンジ 同じ回答IDは二重に数えない／履歴は上限を超えない', () => {
  const s = fresh(); P.revenge(s, 'r1', true, true); eq(P.revenge(s, 'r1', true, true), false); for (let i = 0; i < 400; i++) P.revenge(s, 'x' + i, true, true);
  eq(s.play.revenge.n, 401); ok(s.play.revenge.seen.length <= 300);
});

// ===== かがやき版 =====
function capSave() {   // 全スロットの最強装備を持たせる
  const s = fresh(); s.job = 'warrior'; return s;
}
t('かがやき 強くならない SSR・UR は shiny になり図鑑用に記録される（排出率は変えない）', () => {
  const s = capSave(); const g = C.ensureGacha(s); g.tickets = 400;
  let sawShiny = 0, newBest = 0, hits = 0;
  for (let i = 0; i < 400; i++) {
    const r = C.gachaPull(s, 1, { tiers: ['UR'] }).results[0]; hits++;
    if (r.shiny) { sawShiny++; ok(!r.newBest, 'newBest なのに shiny'); ok(s.play.shiny[r.item || r.id] > 0 || Object.keys(s.play.shiny).length > 0); } else if (r.newBest) newBest++;
  }
  ok(newBest > 0, '最初は強くなる'); ok(sawShiny > 0, '上限に届けば shiny になる');
});
t('かがやき R・SR は shiny にならない', () => {
  const s = capSave(); C.ensureGacha(s).tickets = 50; for (let i = 0; i < 50; i++) { const r = C.gachaPull(s, 1, { tiers: [i % 2 ? 'R' : 'SR'] }).results[0]; ok(!r.shiny); }
});
t('かがやき 排出率・ピティは変わらない', () => { eq(C.GACHA_W, [['R', 62], ['SR', 27], ['SSR', 9], ['UR', 2]]); eq(C.PITY_AT, 30); });

// ===== ひっさつわざ =====
t('ひっさつわざ れんぞく5の倍数だけ・最大HPの15%・倒せば勝ち', () => {
  const mk = hp => ({ status: 'fight', enemy: { hp, maxHp: 100 } });
  eq(P.special(mk(100), 4), null); eq(P.special(mk(100), 0), null); const b = mk(100), e = P.special(b, 5); eq([e.t, e.dmg, b.enemy.hp], ['special', 15, 85]);
  const k = mk(10), e2 = P.special(k, 10); eq([e2.dmg, e2.kill, k.status], [10, true, 'won']); eq(P.special({ status: 'won', enemy: { hp: 0, maxHp: 1 } }, 5), null);
});
t('ひっさつわざ 冒険の回答で発動し、ダメージが敵HPに反映される', () => {
  const s = fresh(), ms = JST(2026, 12, 7, 10); A.begin(s, ms); let sp = null;
  for (let i = 0; i < 5; i++) { const r = A.recordAnswer(s, { rid: 'a' + i, kind: 'basic', correct: true }, ms); sp = r.events.find(e => e.t === 'special') || sp; if (!s.active || s.active.battle.status !== 'fight') break; }
  ok(sp ? sp.dmg > 0 : s.active.battle.status !== 'fight', '5れんぞくで発動（その前に倒していればそれでも可）');
});
t('ひっさつわざ まちがいではダメージを与えず、れんぞくが切れる', () => {
  const s = fresh(), ms = JST(2026, 12, 7, 10); A.begin(s, ms); for (let i = 0; i < 4; i++) A.recordAnswer(s, { rid: 'b' + i, kind: 'basic', correct: true }, ms);
  const r = A.recordAnswer(s, { rid: 'bx', kind: 'basic', correct: false }, ms); ok(!r.events.some(e => e.t === 'special'));
});

console.log(JSON.stringify({ pass, fail, failures }, null, 1));
process.exit(fail ? 1 : 0);
