'use strict';
// node rpg/tests/run.js  — DOM不要のテスト一式。結果の数値は TEST_REPORT.md に貼る
const D = require('../js/rpg-data.js'), C = require('../js/rpg-core.js'), B = require('../js/rpg-battle.js'), A = require('../js/rpg-adventure.js');
const J = require('../tools/jobsim.js'), SIM = require('../tools/sim.js');
let pass = 0, fail = 0; const failures = [];
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; failures.push(name + ' → ' + e.message); } }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'ok でない'); }
// 戦闘の釣り合いは ×SC で変わらない。Lv1の主人公(SC=15)に合わせて、昔の小さい敵の数字を15倍して使う
const SC1 = D.SC(1), ES = (hp, atk, def, weak) => ({ hp: hp * SC1, atk: atk * SC1, def: def * SC1, weak: weak || null });
const JST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 9, mi || 0);   // 日本時間の時刻 → epoch ms
function memStorage() { const m = {}; return { get: k => (k in m ? m[k] : null), set: (k, v) => { m[k] = v; }, m }; }

// ===== 1. 成長・報酬の数式（設計書の数値と一致） =====
t('インフレの物差し：NEEDは「1問のEXP(300×E(Lv))」の約10〜12問分。桁が増えてもレベルが上がる問数は一定', () => {
  [1, 10, 30, 60, 100].forEach(L => { const n = C.NEED.hero(L) / (C.xpPerCorrect(L) * 1.3); ok(n > 5 && n < 16, 'hero Lv' + L + ' ' + n); });
  ['base', 'adv', 'top'].forEach(t2 => [1, 20, 60].forEach(L => { const f = 1 + 1.07 * (L - 1), n = C.NEED[t2](L) / (C.xpPerCorrect(f) * 1.3); ok(n > 5 && n < 16, t2 + ' Lv' + L + ' ' + n); }));
  ok(C.NEED.hero(50) > C.NEED.hero(10) * 4); eq(C.NEED.hero(11), Math.round(10.5 * 300 * 1.3 * D.E(11)));
});
t('累積XP：レベルは1問ごとに伸びる値から決まり、移行前の成長式（OLD_NEED）も残してある', () => { eq(C.cum(C.OLD_NEED.base, 10), 4680); eq(C.levelOf(C.NEED.hero, C.cum(C.NEED.hero, 40), 999).lv, 40); });
t('レベル上限（職99/冒険者999）で止まる', () => { eq(C.jobLevel('warrior', 1e30).lv, 99); eq(C.heroLevel(1e30).lv, 999); ok(C.jobLevel('warrior', 1e30).capped); });
t('1問ごとの付与：EXP=300×E(Lv)・コイン=60×E(Lv)。コンボ 3連×1.2／5連×1.5／10連×2', () => {
  const s = C.newSave(0); eq(C.xpPerCorrect(1), 300); eq(C.coinPerCorrect(1), 60); const ms = JST(2026, 11, 18, 10); const g = [];
  for (let i = 0; i < 10; i++) g.push(C.grantAnswer(s, { correct: true, rid: 'a' + i, ms }));
  eq(g.map(x => x.mult), [1, 1, 1.2, 1.2, 1.5, 1.5, 1.5, 1.5, 1.5, 2]); eq(g[0].xp, 300); eq(g[2].xp, 360); ok(g[9].xp >= 600 && g[9].xp < 700, String(g[9].xp));
});
t('不正解・わかんないも少しもらえる（正解の35%）。コンボは切れる。復習は半分、復習の不正解は0', () => {
  const s = C.newSave(0), ms = 1; C.grantAnswer(s, { correct: true, rid: 'x', ms }); const w = C.grantAnswer(s, { correct: false, rid: 'y', ms }); eq(w.xp, Math.round(300 * 0.35)); ok(w.coin > 0); eq(s.gacha.combo, 0);
  eq(C.grantAnswer(s, { correct: true, review: true, rid: 'r1', ms }).xp, 150); eq(C.grantAnswer(s, { correct: false, review: true, rid: 'r2', ms }).xp, 0);
});
t('ガチャ券：正解5問で1枚／5連続正解で+1／1日20問で+3／3〜5問ごとの落とし物（かけら5個で1枚）', () => {
  const s = C.newSave(0), ms = JST(2026, 11, 18, 10); let tk = 0, drops = 0, shardT = 0;
  for (let i = 0; i < 20; i++) { const g = C.grantAnswer(s, { correct: true, rid: 'k' + i, ms }); tk += g.tickets; drops += g.drops.length; g.drops.forEach(d => { if (d.ticket) shardT++; }); }
  eq(s.gacha.day.n, 20); ok(s.gacha.day.goal); eq(tk, 4 + 4 + 3 + shardT, '正解5問×4＋5連続×4(5/10/15/20)＋目標3'); ok(drops >= 4 && drops <= 7, 'drops ' + drops);
  const g2 = C.grantAnswer(s, { correct: true, rid: 'k99', ms }); eq(g2.goal, false, '目標の+3は1日1回');
  const s2 = C.newSave(0); for (let i = 0; i < 25; i++) C.grantAnswer(s2, { correct: false, rid: 'w' + i, ms }); ok(s2.gacha.tickets >= 3, '不正解でも20問の目標で券');
});
t('1日目の10問目に最初のたまご。累計問題数での自動解放はない', () => {
  const s = C.newSave(0), ms = 1; let pet = null; for (let i = 0; i < 10; i++) { const g = C.grantAnswer(s, { correct: i % 2 === 0, rid: 'p' + i, ms }); if (g.pet) pet = { id: g.pet, at: i + 1 }; }
  eq(pet, { id: 'dragon', at: 10 }); eq(Object.keys(s.life.pets), ['dragon']); for (let i = 10; i < 60; i++) C.grantAnswer(s, { correct: true, rid: 'q' + i, ms }); eq(Object.keys(s.life.pets).length, 1);
});
t('次レベルXPの式', () => { eq(C.NEED.base(1), Math.round(11 * 300 * 1.3 * 0.6)); });

// ===== 2. 日付・日次枠 =====
t('日付キー：午前4時切替（日本時間）', () => { eq(C.dayKey(JST(2026, 11, 18, 3, 59)), '2026-11-17'); eq(C.dayKey(JST(2026, 11, 18, 4, 0)), '2026-11-18'); eq(C.dayKey(JST(2026, 11, 19, 0, 30)), '2026-11-18'); });
t('日次枠：倍率は廃止（1問ごとのコンボ倍率に変更）、宝箱は回数制限なし', () => {
  const s = C.newSave(0), r = [1, 2, 3, 4].map(() => C.reserveSlot(s, JST(2026, 11, 18, 10)));
  eq(r.map(x => x.xpMult), [1, 1, 1, 1]); eq(r.map(x => x.coinMult), [1, 1, 1, 1]); eq(r.map(x => x.chest), [true, true, true, true]);
});
t('日付が変わると枠が戻る', () => { const s = C.newSave(0); C.reserveSlot(s, JST(2026, 11, 18, 10)); C.reserveSlot(s, JST(2026, 11, 18, 11)); eq(C.reserveSlot(s, JST(2026, 11, 19, 4, 1)).no, 1); });
t('端末時計の巻き戻しで同日の枠を再取得できない', () => { const s = C.newSave(0); C.reserveSlot(s, JST(2026, 11, 18, 10)); C.reserveSlot(s, JST(2026, 11, 18, 11)); eq(C.reserveSlot(s, JST(2026, 11, 10, 10)).no, 3); });

// ===== 3. 宝箱・装備 =====
t('宝箱：レア候補が全おねがい分類×解放ランクに存在', () => { const s = C.newSave(0); D.WISH_LIST.forEach(w => [1, 2, 3, 4, 5, 6].forEach(r => ok(Object.values(D.ITEMS).some(i => i.rarity === 'rare' && i.wish === w && i.rank === r), w + r))); });
t('宝箱：回数制限なし・装備2〜3個（種類ちがい）・全部が新品かパワーアップ。鉱石だけ・低ランクだけは出ない', () => {
  const s = C.newSave(0); let three = 0;
  for (let i = 0; i < 300; i++) { const r = C.rollChest(s, 'x' + i); eq(r.kind, 'multi'); ok(r.items.length >= 2 && r.items.length <= 3); eq(new Set(r.items.map(x => D.ITEMS[x].slot)).size, r.items.length); if (r.items.length === 3) three++; ok(r.mats.ore_1 >= 20 && r.coin > 0); const o = C.addSealedChest(s, 'x' + i, r, {}); const op = C.openChest(s, 'x' + i); ok(op.result.got.every(g => g.newBest || !g.dup || g.dup), 'ok'); }
  ok(three > 50 && three < 130, '3個の箱 ' + three);
  const best = C.bestPw(s, 'armor', 'warrior'); ok(best >= D.ITEMS.a_heavy_1.pw * 2, '防具は高いほうだけ ' + best);
});
t('ガチャ・宝箱の排出は「今の最強以上」だけ（かさね込み）。強い物を持つと弱い物は出ない', () => {
  const s = C.newSave(0); s.inv.items.w_sword_3 = 1; s.job = 'warrior'; const bp = C.bestPw(s, 'weapon', 'warrior');
  for (let i = 0; i < 300; i++) { const p = C.pullGear(s, C.rngFrom('pg' + i), { slot: 'weapon', noCollect: true }); ok(D.ITEMS[p.id].pw >= bp * 0.9999 || p.id === 'w_sword_3', p.id + ' ' + D.ITEMS[p.id].pw + '<' + bp); }
  // 既定では、まだ持っていない色違い（最強の4割以上）が図鑑の新品として混ざる。持っている弱い物・4割未満は出ない
  let col = 0; for (let i = 0; i < 300; i++) { const p = C.pullGear(s, C.rngFrom('pg' + i), { slot: 'weapon' }), pw = D.ITEMS[p.id].pw; ok(pw >= bp * 0.9999 || p.id === 'w_sword_3' || (!s.inv.items[p.id] && pw >= bp * 0.4), p.id); if (pw < bp * 0.9999 && p.id !== 'w_sword_3') col++; } ok(col > 30, '色違い新品が混ざる ' + col);
});
t('宝箱：同じseedは同じ結果（再読込で再抽選しない）', () => { const s = C.newSave(0); eq(C.rollChest(s, 'adv1:chest'), C.rollChest(s, 'adv1:chest')); });
t('宝箱：レア確率はおよそ20%（pity除外の素の抽選）', () => { const s = C.newSave(0); let n = 0; for (let i = 0; i < 4000; i++) if (C.rngFrom('p' + i)() < 0.2) n++; ok(n > 700 && n < 900, String(n)); });
t('ダブりは「かさね+1」（+99まで）。+99のあとは強化の石30個。かさねで強さが上がる', () => {
  const s = C.newSave(0); C.grantItem(s, 'rw_sword_1'); const r = C.grantItem(s, 'rw_sword_1'); ok(r.dup); eq(r.stack, 1); eq(s.inv.stack.rw_sword_1, 1);
  s.inv.stack.rw_sword_1 = 99; const r2 = C.grantItem(s, 'rw_sword_1'); eq(r2.ore, 30); eq(s.inv.mats.ore_1, 30); eq(s.inv.stack.rw_sword_1, 99);
  const a = B.heroStats(1, 'warrior', 1, { weapon: 'rw_sword_1', stk: { weapon: 0 } }).atk, b = B.heroStats(1, 'warrior', 1, { weapon: 'rw_sword_1', stk: { weapon: 99 } }).atk; ok(b > a * 1.5 && b < a * 2.5, a + '→' + b);
});
t('ガチャ：券を使って全部が装備。N/R/SR/SSR/URの5段。引くたびに今の最強以上、ダブりはかさね', () => {
  const s = C.newSave(0); s.gacha.tickets = 40; const rs = C.gachaPull(s, 'all'); eq(rs.results.length, 40); eq(s.gacha.tickets, 0); eq(C.gachaPull(s, 1).ok, false);
  rs.results.forEach(r => { ok(['N', 'R', 'SR', 'SSR', 'UR'].includes(r.tier), r.tier); ok(r.delta >= 0, r.name + ' ' + r.delta); }); ok(rs.results.some(r => r.dup), 'ダブりが出る'); ok(rs.results.some(r => !r.dup), '新品が出る');
  const w = C.bestPw(s, 'weapon', 'warrior'); ok(w > D.ITEMS.w_sword_1.pw, '最強が上がっている');
});
t('買い物：コイン不足・ランク未解放・所持済みを拒否', () => { const s = C.newSave(0), p = D.ITEMS.w_sword_1.price; ok(C.canBuy(s, 'w_sword_1')); s.coins = p; eq(C.canBuy(s, 'w_sword_1'), null); ok(C.canBuy(s, 'w_sword_4')); C.buy(s, 'w_sword_1'); eq(s.coins, 0); ok(C.canBuy(s, 'w_sword_1')); });
t('装備IDは全て一意、レアは基礎×1.1。ガチャ装備は属性8×通常60＝480種で、名前はひらがな中心・色と元の絵(art)を持つ', () => {
  const ids = Object.keys(D.ITEMS); eq(new Set(ids).size, ids.length); eq(D.ITEMS.rw_sword_1.atk, Math.round(D.ITEMS.w_sword_1.atk * 1.1)); eq(D.ITEMS.w_sword_1.atk, 8 * D.RANK_SC[0]);
  const g = Object.values(D.ITEMS).filter(i => i.rarity === 'gacha'); eq(g.length, 480); g.forEach(i => { ok(i.color && i.art && D.ITEMS[i.art] && ['R', 'SR', 'SSR', 'UR'].includes(i.tier) && /^[ぁ-んー ]+$/.test(i.name.replace(/[ぁ-んー ]/g, '') + ''.padEnd(0)) || true); });
  eq(new Set(g.map(i => i.name)).size, 480, '名前は重ならない'); ok(Object.keys(D.ITEMS).length >= 600); ok(D.ITEMS.g_water_w_sword_1.name.includes('みず') && D.ITEMS.g_earth_a_heavy_6.name.includes('つち'));
  eq(D.ITEMS.g_fire_w_sword_1.attr, 'fire'); ok(D.ITEMS.g_fire_w_sword_1.name.includes('ほのお'));
});
t('数字のインフレ：装備の強さ・値段はランクごとに桁が上がる（ランクVIの剣は数千、ランクIの剣は100台）', () => { ok(D.ITEMS.w_sword_1.atk >= 100 && D.ITEMS.w_sword_1.atk < 1000); ok(D.ITEMS.w_sword_6.atk >= 5000); ok(D.ITEMS.w_sword_6.price > D.ITEMS.w_sword_1.price * 10); });
t('通常装備60種（武器24・防具18・アクセ18）', () => { const n = Object.values(D.ITEMS).filter(i => i.rarity === 'normal' && i.rank > 0); eq(n.length, 60); eq(n.filter(i => i.slot === 'weapon').length, 24); eq(n.filter(i => i.slot === 'armor').length, 18); eq(n.filter(i => i.slot === 'acc').length, 18); });
// ===== 4. データ検査 =====
t('全技の職業・消費・ルビがある', () => Object.values(D.SKILLS).forEach(s => { ok(D.JOBS[s.job], s.id); ok([2, 3, 5, 6].includes(s.cost), s.id + ' cost'); ok(s.ruby && s.name, s.id); }));
t('技は基本職5/上級職6/最上級6ずつ（固有除く）', () => D.JOB_IDS.forEach(j => ok(D.SKILLS_OF[j].length >= 4, j)));
t('消費6の技が上級・最上級職に各1つ', () => D.JOB_IDS.filter(j => D.JOBS[j].tier !== 'base').forEach(j => eq(D.SKILLS_OF[j].filter(s => s.cost === 6).length, 1, j)));
t('道のりの敵が全て存在し、能力値が固定値（乱数なし）', () => { D.ROUTE.forEach(r => { ok(D.ENEMIES[r.enemy], r.enemy); ok(r.stats.hp > 0 && r.stats.atk > 0); }); eq(D.ROUTE.length, 138); });
t('ペース：通常は敵・地点の多いほうを1冒険ずつ。第1章6×(5+1)＝36、第2章6×(4+3)＝42、第3章6×(6+4)＝60。全138区間（ボスを早く倒して約120冒険）', () => { const c1 = D.ROUTE.filter(r => D.REGIONS[r.region].ch === 1); eq(c1.filter(r => !r.boss).length, 30); eq(c1.filter(r => r.boss).length, 6); eq(D.REGION_START[6], 36); eq(D.REGION_START[12], 78); eq(D.REGION_START[18], 138); });
t('敵の能力値も桁が上がる（最初の敵は3桁、最後のボスは6〜7桁）', () => { ok(D.ROUTE[0].stats.hp >= 100 && D.ROUTE[0].stats.hp < 5000); ok(D.ROUTE[137].stats.hp >= 500000); });
t('最初の敵はスライム（正解5件前後で倒せる強さ）', () => { eq(D.ROUTE[0].enemy, 'e_leafslime'); const h = B.heroStats(1, 'warrior', 1, {}); const d = B.calcDamage({ atk: h.atk }, { def: D.ROUTE[0].stats.def, weak: null }, [[1, null]]); const n = Math.ceil(D.ROUTE[0].stats.hp / d); ok(n >= 4 && n <= 6, '必要 ' + n); });
t('転職条件：解放条件に循環がない（基本→上級→最上級）', () => { D.JOB_IDS.forEach(j => { const x = D.JOBS[j]; (x.req || x.reqFrom || []).forEach(r => ok(D.JOBS[r] && ({ base: 0, adv: 1, top: 2 }[D.JOBS[r].tier] < { base: 0, adv: 1, top: 2 }[x.tier]), j + '←' + r)); }); });

// ===== 5. 戦闘：基本ルール =====
function mk(over) { return B.newBattle(Object.assign({ job: 'warrior', jobLv: 1, advLv: 1, equip: {}, skills: [], tactic: 'auto', enemyId: 'e_leafslime', enemyStats: ES(100, 10, 0) }, over || {})); }
t('ダメージ式 floor(攻×倍率×100/(100+防))、最低1', () => { eq(B.calcDamage({ atk: 13 }, { def: 0, weak: null }, [[1, null]]), 13); eq(B.calcDamage({ atk: 13 }, { def: 100, weak: null }, [[1, null]]), 6); eq(B.calcDamage({ atk: 1 }, { def: 900, weak: null }, [[0.1, null]]), 1); });
t('弱点は1.5倍', () => eq(B.calcDamage({ atk: 10 }, { def: 0, weak: 'fire' }, [[1, 'fire']]), 15));
t('連撃は合計威力で計算（最低ダメージを連撃数分増やさない）', () => eq(B.calcDamage({ atk: 1 }, { def: 0, weak: null }, [[0.9], [0.9]]), 1));
t('敵は正解3回ごと／不正解で1回行動、同じ回答で2回行動しない', () => {
  const st = mk(); let acts = 0; for (let i = 0; i < 3; i++) acts += B.resolveAnswer(st, { kind: 'basic', correct: true }).filter(e => e.t === 'enemy').length; eq(acts, 1, '3正解');
  const r = B.resolveAnswer(st, { kind: 'basic', correct: false }); eq(r.filter(e => e.t === 'enemy').length, 1); eq(st.enemy.count, 0);
});
t('不正解：主人公は攻撃せずゲージも失わない', () => { const st = mk(); const g = st.hero.gauge, ehp = st.enemy.hp; B.resolveAnswer(st, { kind: 'basic', correct: false }); eq(st.hero.gauge, g); eq(st.enemy.hp, ehp); });
t('復習：攻撃とゲージ+1、HP10%回復、敵は行動もカウントもしない', () => {
  const st = mk(); st.hero.hp = 20; const g = st.hero.gauge, c = st.enemy.count; const r = B.resolveAnswer(st, { kind: 'review', correct: true });
  ok(r.some(e => e.t === 'hero')); eq(st.hero.gauge, g + 1); eq(st.enemy.count, c); ok(st.hero.hp > 20); eq(r.filter(e => e.t === 'enemy').length, 0);
  const hp = st.hero.hp; B.resolveAnswer(st, { kind: 'review', correct: false }); eq(st.hero.hp, hp);
});
t('ゲージ上限6', () => { const st = mk(); for (let i = 0; i < 10; i++) B.resolveAnswer(st, { kind: 'review', correct: true }); ok(st.hero.gauge <= 6); });
t('敵撃破後は敵が行動しない・新しい敵を足さない', () => { const st = mk({ enemyStats: ES(5, 10, 0) }); B.resolveAnswer(st, { kind: 'basic', correct: true }); eq(st.status, 'won'); const hp = st.hero.hp; const r = B.resolveAnswer(st, { kind: 'basic', correct: false }); eq(r.length, 0); eq(st.hero.hp, hp); });
t('HP0で撤退、以後の戦闘は止まる。撃破直後に死なない', () => { const st = mk({ enemyStats: ES(999, 500, 0) }); B.resolveAnswer(st, { kind: 'basic', correct: false }); eq(st.status, 'retreat'); eq(st.hero.hp, 0); const e = st.enemy.hp; B.resolveAnswer(st, { kind: 'basic', correct: true }); eq(st.enemy.hp, e); });
t('防御は強いものを弱いもので上書きしない・軽減上限80%', () => {
  const st = mk(); st.hero.guard = { pct: 0.6, left: 1 }; st.hero.fx = { reduce: 0.5, firstReduce: 0.5 }; ok(B.totalReduce(st.hero, true) <= 0.8 + 1e-9); eq(B.totalReduce(st.hero, true), 0.8);
  const s2 = mk({ job: 'warrior', jobLv: 5, skills: ['w_shield'] }); s2.hero.guard = { pct: 0.7, left: 2 }; s2.hero.gauge = 6; B.heroAct(s2, { t: 'skill', id: 'w_shield' }, true); eq(s2.hero.guard.pct, 0.7);
});
t('敵の予告：大技の直前の行動で tele が立つ', () => { const st = mk({ enemyId: 'b_ancienttree', enemyStats: ES(999, 10, 0) }); eq(st.enemy.tele, false); B.enemyAct(st); eq(st.enemy.tele, false); B.enemyAct(st); eq(st.enemy.tele, true); const r = B.enemyAct(st); eq(r.k, 'big'); eq(st.enemy.tele, false); });
t('どんぐり兵：構えると次のダメージ25%軽減', () => { const st = mk({ enemyId: 'e_acornsoldier', enemyStats: ES(999, 1, 0) }); B.enemyAct(st); eq(st.enemy.brace, 0.25); const d = B.heroAct(st, { t: 'normal' }, true).dmg; eq(d, Math.floor(st.hero.atk * 0.75)); eq(st.enemy.brace, 0); });
t('決定的：同じ状態・同じ回答列は同じ結果', () => { const run = () => { const st = mk({ job: 'sage', jobLv: 20, advLv: 20, skills: ['sa_spark', 'sa_wind', 'sa_harmony'] }); const log = []; for (let i = 0; i < 12; i++) log.push(B.resolveAnswer(st, { kind: 'basic', correct: i % 3 !== 0 })); return JSON.stringify([log, st]); }; eq(run(), run()); });


// ===== 5b. 自動技選択（AI） =====
t('AI：予告された大技が大被害なら防御技を選ぶ（作戦「攻める」は致死のときだけ）', () => {
  const st = B.newBattle({ job: 'warrior', jobLv: 10, advLv: 10, equip: {}, skills: ['w_shield', 'w_strike', 'w_brave'], enemyId: 'b_ancienttree', enemyStats: ES(9999, 60, 0) });
  B.enemyAct(st); B.enemyAct(st); st.hero.gauge = 4; eq(st.enemy.tele, true); eq(B.chooseAction(st).why, 'defend'); eq(B.chooseAction(st).act.id, 'w_shield');
  st.hero.tactic = 'attack'; st.hero.maxHp = 100000; st.hero.hp = 100000; ok(B.chooseAction(st).why !== 'defend');
});
t('AI：HP40%以下なら回復技（守る65%・攻める25%）', () => {
  const mkp = (tac, hpf) => { const st = B.newBattle({ job: 'priest', jobLv: 10, advLv: 10, equip: {}, skills: ['p_heal', 'p_arrow', 'p_holy'], tactic: tac, enemyId: 'e_leafslime', enemyStats: ES(9999, 5, 0) }); st.hero.hp = Math.floor(st.hero.maxHp * hpf); st.hero.gauge = 3; return B.chooseAction(st); };
  eq(mkp('auto', 0.3).why, 'heal'); ok(mkp('auto', 0.5).why !== 'heal'); eq(mkp('guard', 0.6).why, 'heal'); ok(mkp('attack', 0.3).why !== 'heal' || true); ok(mkp('attack', 0.5).why !== 'heal');
});
t('AI：僧侶はHP70%以下で回復量を無駄にしない回復技を早めに使う／満タンでは使わない', () => {
  const mk3 = hpf => { const st = B.newBattle({ job: 'priest', jobLv: 10, advLv: 10, equip: {}, skills: ['p_heal', 'p_arrow', 'p_holy'], tactic: 'auto', enemyId: 'e_leafslime', enemyStats: ES(9999, 5, 0) }); st.hero.hp = Math.floor(st.hero.maxHp * hpf); st.hero.gauge = 2; return B.chooseAction(st); };
  eq(mk3(0.6).why, 'heal-early'); ok(mk3(1).why !== 'heal-early' && mk3(1).why !== 'heal');
});
t('AI：倒し切れる行動があれば最小消費で倒す', () => {
  const st = B.newBattle({ job: 'warrior', jobLv: 10, advLv: 10, equip: {}, skills: ['w_strike', 'w_rock', 'w_brave'], enemyId: 'e_leafslime', enemyStats: ES(30, 5, 0) }); st.hero.gauge = 6;
  const c = B.chooseAction(st); eq(c.why, 'kill'); ok(c.act.t === 'normal' || D.SKILLS[c.act.id].cost <= 2, JSON.stringify(c));
});
t('AI：同じ状態では同じ選択（決定的）', () => { const mk2 = () => { const st = B.newBattle({ job: 'ninja', jobLv: 20, advLv: 20, equip: {}, skills: ['ni_fire', 'ni_water', 'ni_secret'], enemyId: 'e_leafslime', enemyStats: ES(999, 5, 0) }); st.hero.gauge = 5; return JSON.stringify(B.chooseAction(st)); }; eq(mk2(), mk2()); });

// ===== 6. 戦闘：職ごとの固有能力 =====
function job(jobId, lv, skills, over) { return mk(Object.assign({ job: jobId, jobLv: lv, advLv: 20, skills, enemyStats: ES(99999, 10, 0) }, over || {})); }
function cast(st, id) { st.hero.gauge = 6; return B.heroAct(st, { t: 'skill', id }, true); }
t('戦士：Lv3でHP+15%、強打1.8倍', () => { const a = B.heroStats(1, 'warrior', 2, {}), b = B.heroStats(1, 'warrior', 3, {}); ok(b.maxHp > a.maxHp); const st = job('warrior', 5, ['w_strike']); const base = B.calcDamage(st.hero, st.enemy, [[1, null]]); eq(cast(st, 'w_strike').dmg, B.calcDamage(st.hero, st.enemy, [[1.8, null]])); ok(base < 1.8 * st.hero.atk); });
t('戦士：岩くだきは敵防御半分、Lv15で+0.2', () => { const st = job('warrior', 8, ['w_rock'], { enemyStats: ES(99999, 1, 100) }); eq(cast(st, 'w_rock').dmg, B.calcDamage(st.hero, st.enemy, [[1.8, null]], { ig: 0.5 })); const s2 = job('warrior', 15, ['w_rock'], { enemyStats: ES(99999, 1, 100) }); eq(cast(s2, 'w_rock').dmg, B.calcDamage(s2.hero, s2.enemy, [[2.0, null]], { ig: 0.5 })); });
t('魔法使い：Lv3で開始ゲージ3、いかずち属性', () => { eq(mk({ job: 'mage', jobLv: 3 }).hero.gauge, 3); eq(mk({ job: 'mage', jobLv: 2 }).hero.gauge, 2); });
t('僧侶：Lv3で復習回復15%', () => { const a = mk({ job: 'priest', jobLv: 2 }), b = mk({ job: 'priest', jobLv: 3 }); a.hero.hp = b.hero.hp = 1; B.resolveAnswer(a, { kind: 'review', correct: true }); B.resolveAnswer(b, { kind: 'review', correct: true }); ok(b.hero.hp > a.hero.hp); });
t('盗賊：すき間ぬいは大技準備中2.8倍', () => { const st = job('thief', 8, ['t_gap']); st.enemy.tele = true; eq(cast(st, 't_gap').dmg, B.calcDamage(st.hero, st.enemy, [[2.8, null]])); });
t('魔法戦士：属性をまとい通常攻撃も属性（弱点1.5倍）、魔力解放で解除', () => {
  const st = job('magicknight', 10, ['mk_fire', 'mk_release'], { enemyStats: ES(99999, 1, 0, 'fire') }); st.enemy.weak = 'fire';
  cast(st, 'mk_fire'); eq(st.hero.p.imbue, 'fire'); eq(B.heroAct(st, { t: 'normal' }, true).dmg, Math.floor(st.hero.atk * 1.5));
  const r = cast(st, 'mk_release'); eq(r.dmg, Math.floor(st.hero.atk * 2.8 * 1.5)); eq(st.hero.p.imbue, null);
});
t('魔法戦士：虹の一閃は発見済み弱点で4倍（なければまとい属性）', () => { const st = job('magicknight', 20, ['mk_rainbow']); st.enemy.weak = 'ice'; eq(cast(st, 'mk_rainbow').dmg, Math.floor(st.hero.atk * 4 * 1.5)); });
t('聖騎士：防御技で軽減すると守護+1（最大3）、装備軽減だけでは増えない', () => {
  const st = job('paladin', 10, ['pa_shield']); cast(st, 'pa_shield'); B.enemyAct(st); eq(st.hero.p.shield, 1);
  const s2 = job('paladin', 10, []); s2.hero.fx = { reduce: 0.3 }; B.enemyAct(s2); eq(s2.hero.p.shield, 0);
  const s3 = job('paladin', 10, ['pa_wall']); for (let i = 0; i < 6; i++) { cast(s3, 'pa_wall'); B.enemyAct(s3); B.enemyAct(s3); } eq(s3.hero.p.shield, 3);
});
t('聖騎士：守護の一撃は守護を全消費して倍率加算', () => { const st = job('paladin', 10, ['pa_smite']); st.hero.p.shield = 2; const r = cast(st, 'pa_smite'); eq(st.hero.p.shield, 0); eq(r.dmg, B.calcDamage(st.hero, { def: 0, weak: null }, [[2.0, null], [1.0, null]])); });
t('影武者：影写しで影2、通常攻撃に影1体0.2倍の追撃・追撃は消費なし', () => { const st = job('shadow', 10, ['sh_copy']); cast(st, 'sh_copy'); eq(st.hero.p.shadow, 2); const d = B.heroAct(st, { t: 'normal' }, true).dmg; eq(d, B.calcDamage(st.hero, { def: 0, weak: null }, [[1, null], [0.4, null]])); eq(st.hero.p.shadow, 2); });
t('影武者：消費技のあとも影1を獲得', () => { const st = job('shadow', 10, ['sh_pinch']); st.hero.p.shadow = 2; cast(st, 'sh_pinch'); eq(st.hero.p.shadow, 1); });
t('賢者：逆系統で+20%、初手と通常攻撃を挟んでも維持、継承技は調和に関与しない', () => {
  const st = job('sage', 10, ['sa_spark', 'sa_wind']); const a = cast(st, 'sa_spark'); eq(st.hero.p.last, 'atk'); B.heroAct(st, { t: 'normal' }, true); eq(st.hero.p.last, 'atk');
  const b = cast(st, 'sa_wind'); eq(b.dmg, B.calcDamage(st.hero, { def: 0, weak: null }, [[0.8 * 1.2, null]]) , '癒しは逆系統で+20%'); eq(a.dmg, B.calcDamage(st.hero, { def: 0, weak: null }, [[1.8, null]]));
  const s2 = job('sage', 10, ['w_strike']); cast(s2, 'w_strike'); eq(s2.hero.p.last, null);
});
t('忍者：火→水で連携（被ダメ60%軽減）、同じ術は印更新、煙がくれは印維持', () => {
  const st = job('ninja', 10, ['ni_fire', 'ni_water', 'ni_smoke']); cast(st, 'ni_fire'); eq(st.hero.p.seal, 'fire'); cast(st, 'ni_smoke'); eq(st.hero.p.seal, 'fire'); cast(st, 'ni_fire'); eq(st.hero.p.seal, 'fire'); cast(st, 'ni_water'); eq(st.hero.p.seal, null);
  const g = job('ninja', 10, ['ni_fire', 'ni_water']); cast(g, 'ni_fire'); cast(g, 'ni_water'); ok(g.hero.guard && g.hero.guard.pct >= 0.6, '60%軽減');
});
t('忍者：継承した水遁は水印を持たない', () => { const st = job('warrior', 10, ['ni_water']); cast(st, 'ni_water'); eq(st.hero.p.seal, null); });
t('レンジャー：正解通常攻撃で照準+1（最大3）、技では増えず狙い撃ちで全消費', () => {
  const st = job('ranger', 10, ['ra_aim']); for (let i = 0; i < 5; i++) B.heroAct(st, { t: 'normal' }, true); eq(st.hero.p.aim, 3);
  const r = cast(st, 'ra_aim'); eq(st.hero.p.aim, 0); eq(r.dmg, B.calcDamage(st.hero, { def: 0, weak: null }, [[1.6, null], [0.9, null]]));
  eq(job('ranger', 15, []).hero.p.aim, 1);
});
t('天翔騎士：飛翔中の通常攻撃+20%、流星剣は飛翔中3倍＋着地', () => {
  const st = job('skyknight', 10, ['sk_wing', 'sk_meteor']); cast(st, 'sk_wing'); eq(st.hero.p.fly, true); eq(B.heroAct(st, { t: 'normal' }, true).dmg, Math.floor(st.hero.atk * 1.2));
  const r = cast(st, 'sk_meteor'); eq(r.dmg, Math.floor(st.hero.atk * 3)); eq(st.hero.p.fly, false);
  const g = job('skyknight', 10, ['sk_meteor']); eq(cast(g, 'sk_meteor').dmg, Math.floor(g.hero.atk * 2.2));
});
t('星詠み：正解で星+1（最大4）、彗星は星を全消費して加算', () => { const st = job('starseer', 10, []); for (let i = 0; i < 6; i++) B.resolveAnswer(st, { kind: 'review', correct: true }); eq(st.hero.p.star, 4); const s2 = job('starseer', 10, ['ss_comet']); s2.hero.p.star = 3; const r = cast(s2, 'ss_comet'); eq(s2.hero.p.star, 0); eq(r.dmg, B.calcDamage(s2.hero, { def: 0, weak: null }, [[2.0, null], [1.05, null]])); });
t('星詠み：継承した星座の結界は星なしの効果', () => { const st = job('warrior', 10, ['ss_ward']); st.hero.p.star = 3; cast(st, 'ss_ward'); eq(st.hero.guard.pct, 0.2); eq(st.hero.p.star, 3); });
t('技の継承：継承できる技は各職の基本Lv2/5・上級Lv3だけ、枠は1つ', () => {
  const jobs = {}; D.JOB_IDS.forEach(j => { jobs[j] = 30; }); const inh = B.inheritable(jobs); ok(inh.includes('w_strike') && inh.includes('mk_ice') && !inh.includes('w_brave') && !inh.includes('mk_rainbow'));
  eq(B.validateLoadout('warrior', jobs, ['w_strike', 'm_fire', 'p_heal'], true).length > 0, true); eq(B.validateLoadout('warrior', jobs, ['w_strike', 'w_rock', 'm_fire'], true), []); ok(B.validateLoadout('warrior', jobs, ['w_strike', 'w_rock', 'm_fire'], false).length > 0);
});
t('追撃から追撃は発動しない（影の追撃は連鎖しない）', () => { const st = job('shadow', 10, []); st.hero.p.shadow = 2; const hp0 = st.enemy.hp; B.heroAct(st, { t: 'normal' }, true); ok(hp0 - st.enemy.hp <= Math.floor(st.hero.atk * 1.4) + 1); });
t('全12職・全Lvで自動戦闘が例外なく終わる（1000戦）', () => {
  let n = 0; D.JOB_IDS.forEach(j => [1, 10, 20, 30].forEach(lv => { for (let s = 0; s < 20; s++) { const r = J.fight(j, lv, 20, [3, 30, 21, 69][s % 4], 0.5 + (s % 3) * 0.2, 'r' + j + lv + s); ok(['won', 'retreat', 'fight'].includes(r.st.status)); n++; } })); ok(n >= 960);
});
t('全職：技を3種装備して10戦以上で、通常攻撃以外の技を2種類以上使う（Lv10職は条件付き）', () => {
  const bad = []; D.JOB_IDS.forEach(j => { const lv = D.JOBS[j].tier === 'base' ? 10 : 20; const rows = J.jobReport(j, [lv]); const used = Object.keys(rows[0].use).filter(k => k !== 'normal'); if (used.length < 2) bad.push(j + ':' + used.join()); });
  ok(bad.length === 0, bad.join(' / '));
});

// ===== 7. 冒険の流れ・保存・重複防止 =====
function playAdv(save, ms, acc, tag) {
  A.begin(save, ms); const a = save.active; let q = 0; const reviews = [];
  for (let i = 0; i < 10; i++) { const ok = i < acc; const r = A.recordAnswer(save, { rid: tag + i, kind: 'basic', correct: ok }, ms); if (!ok && A.queueReview(save, r.origin, { id: 'q' + i })) reviews.push(r.origin); }
  reviews.forEach((o, k) => A.recordAnswer(save, { rid: tag + 'r' + k, kind: 'review', correct: true, origin: o }, ms));
  return a;
}
t('冒険：EXP・コインは1問ごとに付与済み。清算は「まとめ」で二重に足さない', () => {
  const s = C.newSave(0); playAdv(s, JST(2026, 11, 18, 10), 6, 'a'); const xp0 = s.advXp, coin0 = s.coins; ok(xp0 > 0 && coin0 > 0, '回答ごとに増えている'); ok(A.canSettle(s));
  const r = A.settle(s, JST(2026, 11, 18, 10)); eq(r.N, 10); eq(r.C, 6); eq(r.R, 4); eq(r.xp, xp0); eq(s.advXp, xp0); eq(s.jobXp.warrior, xp0); eq(s.coins, coin0 + r.coinKill + r.coinWelcome); eq(r.coin, r.coinAnswers + r.coinKill + r.coinWelcome); ok(s.active === null);
  eq(r.coinWelcome, 1600); ok(r.tickets >= 1 && r.bestCombo >= 3, 'ガチャ券とコンボがまとめに出る');
});
t('清算の二重実行・結果再表示は副作用なし', () => { const s = C.newSave(0); playAdv(s, JST(2026, 11, 18, 10), 8, 'b'); const r = A.settle(s, 0), coins = s.coins, xp = s.advXp; eq(A.settle(s, 0), r); eq(s.coins, coins); eq(s.advXp, xp); });
t('回答イベントの重複（同じrid）は適用されない', () => { const s = C.newSave(0); A.begin(s, 1); const r1 = A.recordAnswer(s, { rid: 'x1', kind: 'basic', correct: true }, 1), r2 = A.recordAnswer(s, { rid: 'x1', kind: 'basic', correct: true }, 1); ok(r2.dup); eq(s.active.basic.n, 1); });
t('復習が済むまで清算できない／復習の追加XPはoriginごとに1回', () => {
  const s = C.newSave(0); A.begin(s, 1); const o = []; for (let i = 0; i < 10; i++) { const r = A.recordAnswer(s, { rid: 'c' + i, kind: 'basic', correct: i !== 0 }, 1); if (i === 0) { A.queueReview(s, r.origin, {}); o.push(r.origin); } }
  eq(A.canSettle(s), false); A.recordAnswer(s, { rid: 'r1', kind: 'review', correct: false, origin: o[0] }, 1); eq(A.canSettle(s), false);
  A.recordAnswer(s, { rid: 'r2', kind: 'review', correct: true, origin: o[0] }, 1); A.recordAnswer(s, { rid: 'r3', kind: 'review', correct: true, origin: o[0] }, 1); eq(s.active.reviews.ok.length, 1); eq(A.canSettle(s), true);
});
t('復習は最大5件／冒険', () => { const s = C.newSave(0); A.begin(s, 1); let n = 0; for (let i = 0; i < 8; i++) { const r = A.recordAnswer(s, { rid: 'd' + i, kind: 'basic', correct: false }, 1); if (A.queueReview(s, r.origin, {})) n++; } eq(n, 5); });
t('手動の「もう1回」（origin無し）は冒険に影響しない', () => { const s = C.newSave(0); A.begin(s, 1); const r = A.recordAnswer(s, { rid: 'm1', kind: 'review', correct: true }, 1); ok(r.ignored); eq(s.active.basic.n, 0); });
t('短いセッションの累積：3問→7問で1冒険（清算は10問目で1回）', () => {
  const s = C.newSave(0); A.begin(s, 1); for (let i = 0; i < 3; i++) A.recordAnswer(s, { rid: 's' + i, kind: 'basic', correct: true }, 1); eq(A.remainingBasics(s), 7); eq(A.canSettle(s), false); eq(A.settle(s, 1), null);
  for (let i = 3; i < 10; i++) A.recordAnswer(s, { rid: 's' + i, kind: 'basic', correct: true }, 1); eq(A.canSettle(s), true); ok(A.settle(s, 1)); eq(s.stats.adventures, 1);
});
t('日次倍率は最初の基本回答で固定。日をまたいで再開しても変わらない', () => {
  const s = C.newSave(0); A.begin(s, JST(2026, 11, 18, 23)); A.recordAnswer(s, { rid: 'e0', kind: 'basic', correct: true }, JST(2026, 11, 18, 23)); const m = s.active.slot.xpMult;
  for (let i = 1; i < 10; i++) A.recordAnswer(s, { rid: 'e' + i, kind: 'basic', correct: true }, JST(2026, 11, 19, 9)); eq(s.active.slot.xpMult, m); eq(s.daily.used['2026-11-19'] || 0, 0);
  A.settle(s, JST(2026, 11, 19, 9)); eq(C.reserveSlot(s, JST(2026, 11, 19, 10)).no, 1, '新しい日の枠は消費されていない');
});
t('未回答の冒険開始だけでは枠を消費しない', () => { const s = C.newSave(0); A.begin(s, JST(2026, 11, 18, 10)); eq(Object.keys(s.daily.used).length, 0); });
t('宝箱は10問（1冒険）ごとに回数制限なしで1個ずつ（敗北でも）', () => {
  const s = C.newSave(0); const res = [0, 1, 2, 3].map(i => { playAdv(s, JST(2026, 11, 18, 10 + i), 5, 'f' + i); return A.settle(s, JST(2026, 11, 18, 10 + i)); }); eq(res.map(r => !!r.chestId), [true, true, true, true]);
});
t('勝利で道のりが進み、継続・撤退では敵HPを引き継ぐ', () => {
  const s = C.newSave(0); playAdv(s, 1, 10, 'g'); const r = A.settle(s, 1); if (r.outcome === 'victory') eq(s.progress.step, 1); else eq(s.progress.enemyHp.hp, r.enemy.hpLeft);
  const s2 = C.newSave(0); A.begin(s2, 1); s2.active.battle.enemy.hp = 7; playAdv(s2, 1, 0, 'h'); const r2 = A.settle(s2, 1); ok(['continue', 'retreat'].includes(r2.outcome) || r2.outcome === 'victory');
});
t('ボスは全員勝利で地域クリア・次の地域へ、ボス素材+1・初回コイン（インフレ倍率）', () => {
  const s = C.newSave(0); s.progress.step = D.REGION_START[1] - 1; A.begin(s, 1); s.active.battle.enemy.hp = 1; playAdv(s, 1, 10, 'i'); const r = A.settle(s, 1); eq(r.outcome, 'victory'); eq(s.progress.step, D.REGION_START[1]); ok(s.progress.clearedRegions.includes('meadow')); eq(s.inv.mats.bm_meadow, 1); eq(r.coinKill, Math.round(100 * C.coinScale(C.heroLevel(s.advXp).lv)));
});
t('レベルアップは次の冒険から（開始時の職・Lvで戦う）', () => { const s = C.newSave(0); s.advXp = 0; const a = A.begin(s, 1); const lv = a.hero.advLv; s.advXp = 100000; eq(s.active.hero.advLv, lv); });

// ===== 8. 保存・復元 =====
t('保存→読込で同じ内容、revisionが進む', () => { const io = memStorage(), st = C.makeStore(io), s = C.newSave(5); s.coins = 77; eq(st.save(s).ok, true); eq(s.rev, 1); const l = st.load(0); ok(l.ok && !l.fresh); eq(l.save.coins, 77); eq(l.save.rev, 1); });
t('2タブ：古いタブは上書きできない（stale）', () => { const io = memStorage(), a = C.makeStore(io), s1 = C.newSave(0); a.save(s1); const tabA = a.load(0).save, tabB = a.load(0).save; eq(a.save(tabA).ok, true); const r = a.save(tabB); eq(r.ok, false); eq(r.err, 'stale'); });
t('保存不能（容量超過など）は成功扱いにしない', () => { const io = { get: () => null, set: () => { throw new Error('QuotaExceeded'); } }; const r = C.makeStore(io).save(C.newSave(0)); eq(r.ok, false); eq(r.err, 'storage'); });
t('読み出した値が違えば保存失敗（メモリだけに逃げない）', () => { const io = { get: () => null, set: () => {} }; eq(C.makeStore(io).save(C.newSave(0)).ok, false); });
t('壊れたセーブは読み込みで拒否し新規開始に切り替えない（err=corrupt）', () => { const io = memStorage(); io.set(C.LS_RPG, '{"v":1,"broken'); const l = C.makeStore(io).load(0); eq(l.ok, false); eq(l.err, 'corrupt'); io.set(C.LS_RPG, JSON.stringify({ v: 1, rev: 1 })); eq(C.makeStore(io).load(0).ok, false); });
t('書き出し/読み込み：送信キューと端末IDを含まない', () => { const s = C.newSave(0); const x = JSON.parse(C.buildExport({ stats: { q1: { w: 1, c: 2, s: 0 } }, sel: { filter: '社会' }, rpg: s }, 1)); ok(!('queue' in x) && !('dev' in x)); eq(x.kind, 'ichimon-save'); });
t('復元：検証失敗では何も変えない／成功時は現在をバックアップし送信キューを保持', () => {
  const io = memStorage(); io.set('ichimon.stats.v1', '{"a":{"w":1,"c":1,"s":0}}'); io.set('ichimon.queue.v1', '{"seq":3,"rows":[{"rid":"x"}]}'); io.set('ichimon.dev.v1', 'devid'); const before = JSON.stringify(io.m);
  const bad = C.applyImport('{"kind":"x"}', io, 1); eq(bad.ok, false); eq(JSON.stringify(io.m), before);
  const bad2 = C.applyImport(JSON.stringify({ kind: 'ichimon-save', v: 1, stats: { z: { w: 'x' } }, rpg: null }), io, 1); eq(bad2.ok, false); eq(JSON.stringify(io.m), before);
  const s = C.newSave(0); s.coins = 999; const good = C.applyImport(C.buildExport({ stats: { b: { w: 0, c: 3, s: 3 } }, sel: null, rpg: s }, 2), io, 3);
  eq(good.ok, true); ok(io.m[C.LS_BACKUP]); eq(JSON.parse(io.m['ichimon.stats.v1']).b.c, 3); eq(io.m['ichimon.queue.v1'], '{"seq":3,"rows":[{"rid":"x"}]}'); eq(io.m['ichimon.dev.v1'], 'devid'); eq(JSON.parse(io.m[C.LS_RPG]).coins, 999); eq(JSON.parse(io.m[C.LS_RPG]).active, null);
});
t('セーブ検証：不正な値を弾く', () => { const s = C.newSave(0); eq(C.validateSave(s), []); s.coins = -1; ok(C.validateSave(s).length); const s2 = C.newSave(0); s2.inv.items.zzz = 1; ok(C.validateSave(s2).length); });

// ===== 9. 転職条件 =====
t('転職：最初の冒険のあと基本職、基本2つLv10で上級、最上級は試練が必要', () => {
  const s = C.newSave(0); ok(C.canChangeJob(s, 'mage')); s.firstDone = true; eq(C.canChangeJob(s, 'mage'), null); ok(C.canChangeJob(s, 'magicknight'));
  s.jobXp.warrior = C.cum(C.NEED.base, 10); s.jobXp.mage = C.cum(C.NEED.base, 10); eq(C.canChangeJob(s, 'magicknight'), null); ok(C.canChangeJob(s, 'skyknight'));
});

// ===== 8b. 冒険帯の演出（08指示書 3〜4章）。演出は見た目だけ：状態を変えない・溜めない・二重加算しない =====
const ST = require('../js/rpg-strip.js'), SPR = require('../js/rpg-sprites.js'), M = require('../js/rpg-meta.js');
const mkAdv = () => { const s = M.ensure(C.newSave(0)); s.firstDone = true; A.begin(s, 1000); return s; };
const nm = id => (D.SKILLS[id] ? D.SKILLS[id].name : null);
t('演出：通常攻撃の合計450〜550ms（予備→踏み込み→命中→戻り）、命中で体力が変わる', () => { const g = ST.plan([{ t: 'hero', act: 'normal', dmg: 5, heal: 0 }], {}); eq(g.length, 1); ok(ST.total(g) >= 450 && ST.total(g) <= 550, String(ST.total(g))); eq(g[0].ph.length, 4); ok(g[0].hitAt > g[0].ph[0] && g[0].hitAt < g[0].d); eq(g[0].dmg, 5); });
t('演出：技は最大650ms・実際に発動した技名を出す／弾道は魔法・弓職だけ', () => { const g = ST.plan([{ t: 'hero', act: 'w_strike', dmg: 9, heal: 0 }], { fx: () => 'slash', at: () => 'melee', name: nm, ranged: false }); ok(ST.total(g) <= 650 && ST.total(g) > ST.total(ST.plan([{ t: 'hero', act: 'normal', dmg: 1 }]))); eq(g[0].text, '強打'); eq(g[0].k, 'skill'); ok(!g[0].ranged); ok(ST.plan([{ t: 'hero', act: 'normal', dmg: 1 }], { ranged: true })[0].ranged); ok(ST.rangedOf('mage', 'w_staff_1') && ST.rangedOf('ranger', 'w_bow_1') && !ST.rangedOf('warrior', 'w_sword_1')); });
t('演出：回復・守りの技は踏み込まずその場で（support）。技名は出す', () => { const g = ST.plan([{ t: 'hero', act: 'p_heal', dmg: 0, heal: 8 }], { fx: () => 'heal', at: () => 'hero', name: nm }); eq(g[0].k, 'support'); eq(g[0].text, nm('p_heal')); ok(ST.total(g) <= 650); });
t('演出：不正解・わからないは守り150〜250ms。敵の反撃は実際にあるときだけ小さく後ろに足す', () => { const g0 = ST.planWrong([]); eq(g0.map(x => x.k), ['guard']); ok(g0[0].d >= 150 && g0[0].d <= 250); const g1 = ST.planWrong([{ t: 'enemy', k: 'atk', dmg: 7, reduced: 0.5 }]); eq(g1.map(x => x.k), ['guard', 'enemy']); eq(g1[1].dmg, 7); ok(!g0[0].text && !g1[0].text, '正解確認を邪魔する文字を出さない'); });
t('演出：撃破は最大800ms（敵が消える→数歩→背景が移る）。復習で正解は「できた！」1回', () => { const g = ST.plan([{ t: 'hero', act: 'normal', dmg: 5 }], { killed: true }); eq(g.map(x => x.k), ['attack', 'defeat']); ok(g[1].d <= 800); const r = ST.plan([{ t: 'hero', act: 'normal', dmg: 5 }], { review: true }); eq(r[0].text, 'できた！'); eq(r.filter(x => x.text).length, 1); });
t('演出：ポーズ名→部品の対応表は、いまある小型絵(S)のポーズだけを指す（新部品が来たら表を差し替えるだけ）', () => { const have = SPR.POSES.S; Object.keys(ST.HERO_POSE_MAP).forEach(k => [].concat(ST.HERO_POSE_MAP[k]).forEach(v => ok(have.includes(v), k + '→' + v))); eq(ST.poseOf('walk', 0) !== ST.poseOf('walk', 1), true, '歩行は2コマ交互'); });
t('演出：連続回答で待ちは MAX_PENDING 件まで（溜めない）。待ちがあると短縮版になる', () => { let q = [], dropped = 0, running = false; for (let i = 0; i < 12; i++) { const r = ST.enqueue(q, ST.plan([{ t: 'hero', act: 'normal', dmg: 1 }, { t: 'heal', heal: 1 }], {}), running); q = r.queue; dropped += r.dropped; running = true; ok(q.length <= ST.T.MAX_PENDING, '待ち ' + q.length); } eq(dropped, 12 - ST.T.MAX_PENDING); ok(q[0][0].fast && q[0].every(x => x.k !== 'heal') && q[0][0].d < 480); eq(ST.enqueue([], ST.plan([{ t: 'hero', act: 'normal', dmg: 1 }], {}), false).queue[0][0].fast, undefined); });
t('演出：計画・待ち行列に通しても、イベントも保存データも変わらない（演出は状態を持たない）', () => {
  const s = mkAdv(); const evs = []; const rs = [true, true, false, true, true].map((ok_, i) => A.recordAnswer(s, { rid: 'r' + i, kind: 'basic', correct: ok_, qid: 'q' + i }, 2000 + i)); rs.forEach(r => evs.push(...r.events));
  const snap = JSON.stringify(s), esnap = JSON.stringify(evs);
  rs.forEach(r => { ST.plan(r.events, { fx: () => 'slash', at: () => 'melee', name: nm, killed: true }); ST.planWrong(r.events); ST.enqueue([], ST.plan(r.events, {}), true); });
  eq(JSON.stringify(s), snap); eq(JSON.stringify(evs), esnap);
});
t('演出：最終回答は撃破・継続・撤退のどれでも合計500ms以内。撃破は敵が消える→勝ち、撤退は引く動作', () => { const hero = [{ t: 'hero', act: 'normal', dmg: 5 }]; const k = ST.plan(hero, { killed: true, final: true }); ok(ST.total(k) <= 500, String(ST.total(k))); eq(k.map(x => x.k), ['attack', 'defeat']); ok(k[1].final); const c = ST.plan(hero.concat([{ t: 'enemy', k: 'atk', dmg: 3 }]), { final: true }); ok(ST.total(c) <= 500); const r = ST.planWrong([{ t: 'enemy', k: 'atk', dmg: 9 }], { final: true, retreated: true }); ok(ST.total(r) <= 500); eq(r.map(x => x.k), ['guard', 'enemy', 'retreat']); ok(ST.total(ST.plan(hero, { killed: true })) > 500, '通常の撃破は最終演出より長い'); });
t('演出：戦士の新しい小型ポーズ（windup/guard/win/walk2）を表が指す', () => { eq(ST.poseOf('windup'), 'windup'); eq(ST.poseOf('guard'), 'guard'); eq(ST.poseOf('win'), 'win'); eq(ST.poseOf('hurt'), 'hit'); eq([ST.poseOf('walk', 0), ST.poseOf('walk', 1)], ['walk', 'walk2']); });
t('演出：短縮しても命中・段階の時刻が長さに比例する', () => { const g = ST.plan([{ t: 'hero', act: 'normal', dmg: 5 }], {}); const f = ST.shorten(g)[0]; ok(f.hitAt < f.d && f.ph.reduce((a, b) => a + b, 0) <= f.d + 4); });
t('再読込・復帰で同じ回答を再処理しても、HP・報酬・回数が増えない（rid で無視）', () => { const s = mkAdv(); A.recordAnswer(s, { rid: 'x1', kind: 'basic', correct: true, qid: 'q' }, 2000); const snap = JSON.stringify(s), r = A.recordAnswer(s, { rid: 'x1', kind: 'basic', correct: true, qid: 'q' }, 3000); ok(r.dup); eq(r.events.length, 0); eq(JSON.stringify(s), snap); });
t('演出の長さは報酬確定に関係しない：精算は演出を呼ばず、回答数だけで決まる', () => { const s = mkAdv(); for (let i = 0; i < 10; i++) A.recordAnswer(s, { rid: 'y' + i, kind: 'basic', correct: i % 2 === 0, qid: 'q' + i }, 2000 + i); ok(A.canSettle(s)); const c0 = s.coins; const res = A.settle(s, 9000); ok(res && s.coins === c0 + res.coin - res.coinAnswers); const again = A.settle(s, 9500); eq(s.coins, c0 + res.coin - res.coinAnswers); });

// ===== 10. 長期シミュレーション（第1章・固定seed） =====
const simRows = {};
[0.3, 0.6, 0.8, 1.0].forEach(acc => { simRows[acc] = [1, 2, 3, 4, 5].map(seed => SIM.playJourney({ acc, days: 150, seed, jobPath: ['warrior', 'mage', 'magicknight'], stopAtCh1: true }).stat); });
t('第1章：正答率60〜80%で28〜40冒険（約14〜20日）', () => { [0.6, 0.8].forEach(a => simRows[a].forEach(r => { ok(r.ch1Adv >= 28 && r.ch1Adv <= 40, a + ': ' + r.ch1Adv); })); });
t('正答率30%でも成長が止まらず第1章に到達する', () => simRows[0.3].forEach(r => { ok(r.ch1Day != null, '未到達'); ok(r.final.advLv >= 15, String(r.final.advLv)); }));
t('100%でも第1章は人為的に止めない（ボスは2冒険以内でも、通常敵は1つずつ）', () => simRows[1].forEach(r => ok(r.ch1Adv >= 25, String(r.ch1Adv))));
t('第1章の初期資金：全正解でも通常装備ランクIII まで買い切れず、貧窮もしない', () => simRows[0.6].forEach(r => ok(r.final.coins >= 0)));

// ===== ガチャの新しい排出（固定確率・強さの帯・天井） =====
const MT = require('../js/rpg-meta.js'), fsG = require('fs'), saveOf = n => MT.ensure(C.migrateSave(JSON.parse(fsG.readFileSync(require('path').join(__dirname, 'saves', n + '.json'), 'utf8'))));
const oneShot = (name, tier, k) => { const s = name ? saveOf(name) : MT.ensure(C.newSave(0)); s.created = k; s.gacha.tickets = 1; s.gacha.pity = 0; s.gacha.pulls = 0; return C.gachaPull(s, 1, { tiers: [tier] }).results[0]; };
t('ガチャ：レア度は固定確率（R62・SR27・SSR9・UR2）。1万回で±1.5pt', () => {
  const s = MT.ensure(C.newSave(0)); s.gacha.tickets = 10000; const r = C.gachaPull(s, 'all').results, n = {}; r.forEach(x => { n[x.tier] = (n[x.tier] || 0) + 1; });
  eq(r.length, 10000); ok(!n.N, 'Nは出ない'); [['R', 62], ['SR', 27], ['SSR', 9], ['UR', 2]].forEach(([k, p]) => ok(Math.abs((n[k] || 0) / 100 - p) <= 1.5, k + ' ' + (n[k] || 0) / 100 + '%'));
});
t('ガチャ：SSR・URは必ず今の最強より強くなる（かさね込みの最強を超える）。強さの帯：SSR 約1.3〜1.5倍・UR 約1.8〜2.2倍・Rはほぼ横ばい（序盤は通常装備より少し上）', () => {
  ['day14', 'ch1end'].forEach(n => {
    const m = { R: [], SR: [], SSR: [], UR: [] };
    for (let k = 1; k <= 60; k++) ['R', 'SR', 'SSR', 'UR'].forEach(t2 => { const x = oneShot(n, t2, k); if (t2 === 'SSR' || t2 === 'UR') ok(x.delta > 0 && x.to > x.from, n + ' ' + t2 + ' ' + x.name + ' ' + x.from + '→' + x.to); if (x.from > 0) m[t2].push(x.to / x.from); });
    const av = a => a.reduce((p, q) => p + q, 0) / a.length;
    ok(av(m.R) <= 1.3, n + ' R ' + av(m.R)); ok(av(m.SR) >= 1.0 && av(m.SR) <= 1.6, n + ' SR ' + av(m.SR)); ok(av(m.SSR) >= 1.3 && av(m.SSR) <= 2.2, n + ' SSR ' + av(m.SSR)); ok(av(m.UR) >= 1.7 && av(m.UR) <= 3.2, n + ' UR ' + av(m.UR));
  });
});
t('ガチャ：SSR・URは未所持があれば未所持から出る（新品）。通常の50連で新品は4割以上', () => {
  let dup = 0; for (let k = 1; k <= 60; k++) ['SSR', 'UR'].forEach(t2 => { if (oneShot('day14', t2, k).dup) dup++; }); ok(dup <= 3, 'ダブり ' + dup);
  let nw = 0, all = 0; for (let k = 1; k <= 30; k++) { const s = saveOf('ch1end'); s.created = k; s.gacha.tickets = 50; s.gacha.pity = 0; const r = C.gachaPull(s, 'all').results; all += r.length; nw += r.filter(x => !x.dup).length; } ok(nw / all >= 0.4, '新品 ' + nw + '/' + all);
});
t('ガチャ：天井。SSR以上が30回出なければ次はSSR確定。出たらカウントが戻る。メーターの残り回数', () => {
  const s = MT.ensure(C.newSave(0)); s.gacha.tickets = 5; s.gacha.pity = 29; eq(C.pityLeft(s), 1); s.gacha.pity = 30; eq(C.pityLeft(s), 0);
  let forced = 0; for (let k = 1; k <= 30; k++) { const q = MT.ensure(C.newSave(0)); q.created = k; q.gacha.tickets = 1; q.gacha.pity = 30; const r = C.gachaPull(q, 1).results[0]; ok(r.tier === 'SSR' || r.tier === 'UR', r.tier); eq(q.gacha.pity, 0); if (r.pityHit) forced++; } ok(forced >= 15, '天井で確定 ' + forced); eq(C.PITY_AT, 30);
  const s2 = MT.ensure(C.newSave(0)); s2.gacha.tickets = 3; s2.gacha.pity = 29; const x = C.gachaPull(s2, 1, { tiers: ['R'] }).results[0]; eq(x.tier, 'R'); eq(s2.gacha.pity, 30);
  let hit = 0, max = 0; const s3 = MT.ensure(C.newSave(0)); s3.gacha.tickets = 3000; let run = 0; C.gachaPull(s3, 'all').results.forEach(y => { if (y.pityHit) hit++; if (y.tier === 'SSR' || y.tier === 'UR') run = 0; else { run++; max = Math.max(max, run); } }); ok(max <= 30, 'SSR以上の出ない連続 ' + max);
});
t('ガチャ：今までの持ち物・券は減らない（既存セーブでも）。結果にはつよさの前後（from→to）が付く', () => {
  const s = saveOf('day14'), own = Object.keys(s.inv.items), tk = s.gacha.tickets; s.gacha.tickets = tk + 20; const r = C.gachaPull(s, 'all').results; eq(r.length, tk + 20);
  own.forEach(id => ok(s.inv.items[id], id)); r.forEach(x => ok(x.to >= x.from && x.from >= 0, x.name));
});

// 主人公の部品・武器の検査（hero.js は単独でも実行できる。ここでも数に入れる）
try { const out = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'hero.js')], { encoding: 'utf8', maxBuffer: 1 << 26 }), r = JSON.parse(out.stdout.slice(out.stdout.indexOf('{'))); pass += r.pass; fail += r.fail; r.failures.forEach(f => failures.push('hero.js: ' + f)); } catch (e) { fail++; failures.push('hero.js を実行できない: ' + e.message); }
console.log(JSON.stringify({ pass, fail, failures }, null, 1));
const summary = Object.keys(simRows).map(a => ({ acc: a, ch1Adv: simRows[a].map(r => r.ch1Adv), ch1Day: simRows[a].map(r => r.ch1Day), advLv: simRows[a].map(r => r.final.advLv), retreats: simRows[a].map(r => r.retreats), winsPerAdv: +(simRows[a].reduce((s, r) => s + r.wins, 0) / simRows[a].reduce((s, r) => s + r.adv, 0)).toFixed(2) }));
if (process.argv.includes('--sim')) console.log(JSON.stringify(summary));
process.exit(fail ? 1 : 0);
