'use strict';
// 「ゲームらしさ」の追加ロジック（DOM非依存）。セーブの save.play に集める。
// れんぞく日数・おやすみ券・あしたの宝箱・スタンプ帳・リベンジ・かがやき・ひっさつわざ
(function (root, factory) {
  const isN = typeof module === 'object' && module.exports;
  const m = factory(isN ? require('./rpg-core.js') : root.RPGCore);
  if (isN) module.exports = m; else root.RPGPlay = m;
})(typeof self !== 'undefined' ? self : this, function (C) {
  const SPECIAL_EVERY = 5, SPECIAL_FRAC = 0.15;   // ひっさつわざ：5れんぞくごとに、敵の最大HPの15%の追加ダメージ
  const STAMP_AT = [0.3, 0.6, 0.9];               // スタンプ1〜3：その単元の正解（別々の問題）の割合
  const SEEN_KEEP = 300;

  // 古いセーブ・空のセーブに足りない欄を補う（既存の値は変えない）
  function ensure(s) {
    const p = s.play = (s.play && typeof s.play === 'object') ? s.play : {};
    p.v = 1;
    const st = p.streak = (p.streak && typeof p.streak === 'object') ? p.streak : {};
    st.days = +st.days || 0; st.best = +st.best || 0; st.last = typeof st.last === 'string' ? st.last : ''; st.restWeek = typeof st.restWeek === 'string' ? st.restWeek : ''; st.restedDay = typeof st.restedDay === 'string' ? st.restedDay : ''; st.broke = +st.broke || 0;
    const ch = p.chest = (p.chest && typeof p.chest === 'object') ? p.chest : {};
    ch.placed = typeof ch.placed === 'string' ? ch.placed : ''; ch.last = typeof ch.last === 'string' ? ch.last : ''; ch.opened = +ch.opened || 0;
    p.stamps = (p.stamps && typeof p.stamps === 'object') ? p.stamps : {};
    const rv = p.revenge = (p.revenge && typeof p.revenge === 'object') ? p.revenge : {};
    rv.n = +rv.n || 0; rv.seen = Array.isArray(rv.seen) ? rv.seen : [];
    p.shiny = (p.shiny && typeof p.shiny === 'object') ? p.shiny : {};
    p.nick = typeof p.nick === 'string' ? p.nick.slice(0, 8) : '';
    p.seenRid = Array.isArray(p.seenRid) ? p.seenRid : [];
    return s;
  }

  // ---------- 日付（キーは rpg-core の dayKey：日本時間 午前4時で日替わり） ----------
  const dayNum = k => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400e3) : NaN; };
  const keyOf = n => new Date(n * 86400e3).toISOString().slice(0, 10);
  const weekOf = k => { const n = dayNum(k); return keyOf(n - ((n + 3) % 7)); };   // その週の月曜（1970-01-01は木曜）
  const today = (s, ms) => C.todayKey(s, ms);

  // ---------- れんぞく日数 ----------
  // 1日に1問でも答えれば +1日。1日だけお休みしても、週に1回までは「おやすみ券」が自動で使われてつながる
  function restFree(s, missedKey) { const w = weekOf(missedKey); return ensure(s).play.streak.restWeek !== w; }
  function touchStreak(s, ms) {
    const st = ensure(s).play.streak, k = today(s, ms), r = { days: st.days, added: false, rested: false, broke: 0, restart: false };
    if (st.last === k || (st.last && dayNum(k) < dayNum(st.last))) return r;
    const gap = st.last ? dayNum(k) - dayNum(st.last) : NaN;
    if (!st.last) { st.days = 1; }
    else if (gap === 1) { st.days++; }
    else if (gap === 2 && restFree(s, keyOf(dayNum(st.last) + 1))) { const m = keyOf(dayNum(st.last) + 1); st.restWeek = weekOf(m); st.restedDay = m; st.days++; r.rested = true; }
    else { st.broke = st.days; r.broke = st.days; st.days = 1; r.restart = true; }
    st.last = k; st.best = Math.max(st.best, st.days); r.days = st.days; r.added = true;
    return r;
  }
  // 表示用（セーブは変えない）：今日まだ答えていないとき、昨日までの日数がつながっているか
  function streakView(s, ms) {
    const st = ensure(s).play.streak, k = today(s, ms), gap = st.last ? dayNum(k) - dayNum(st.last) : NaN;
    const v = { days: 0, doneToday: false, restReady: false, atRisk: false, broke: st.broke, restUsedWeek: st.restWeek === weekOf(k) };
    if (!st.last) return v;
    if (gap <= 0) { v.days = st.days; v.doneToday = true; }
    else if (gap === 1) { v.days = st.days; v.atRisk = true; }
    else if (gap === 2 && restFree(s, keyOf(dayNum(st.last) + 1))) { v.days = st.days; v.atRisk = true; v.restReady = true; }
    v.restAvail = !v.restUsedWeek;
    return v;
  }

  // ---------- あしたの朝ひらく宝箱 ----------
  // 1日20問（rpg-core の DAILY_GOAL）に届いた日に置く。日付が変わったあと開けられる。中身は既存の落とし物の範囲（コイン袋・エサ・券のかけら）
  function placeChestAt(s, k) {
    const ch = ensure(s).play.chest;
    if (ch.placed || ch.last === k) return false;   // 置いたままの箱があるとき・同じ日に開け終わったあとは置かない
    ch.placed = ch.last = k; return true;
  }
  const placeChest = (s, ms) => placeChestAt(s, today(s, ms));
  // 日次ゴール（20問）に届いていれば、その日の箱を置く（回答のあと・ホームを開いたときに呼ぶ。何度呼んでも1日1個）
  function syncChest(s) { const g = C.ensureGacha(s); return !!(g.day && g.day.goal && g.day.key && placeChestAt(s, g.day.key)); }
  function chestState(s, ms) {
    const ch = ensure(s).play.chest; if (!ch.placed) return 'none';
    return dayNum(today(s, ms)) > dayNum(ch.placed) ? 'ready' : 'waiting';
  }
  function openMorningChest(s, ms) {
    if (chestState(s, ms) !== 'ready') return null;
    const L = C.heroLevel(s.advXp).lv, g = C.ensureGacha(s), coin = C.coinPerCorrect(L) * 6 * 2;
    s.coins += coin; s.life = s.life || {}; s.life.food = (+s.life.food || 0) + 1;
    g.shards++; let ticket = 0; if (g.shards >= 5) { g.shards -= C.SHARDS_PER_TICKET; g.tickets++; ticket = 1; }
    const ch = s.play.chest; ch.placed = ''; ch.opened++;
    return { coin, food: 1, shard: 1, ticket };
  }

  // ---------- スタンプ帳 ----------
  const unitKey = q => (q.subject || '') + '|' + (q.unit || '');
  // questions: 問題の配列。stats: { 問題ID: {c: 正解回数 ...} }。戻り：[{key, subject, unit, total, done, tier(0-4: 4=金)}]
  function unitStats(questions, stats) {
    const m = new Map(); stats = stats || {};
    (questions || []).forEach(q => {
      const k = unitKey(q); let u = m.get(k); if (!u) { u = { key: k, subject: q.subject || '', unit: q.unit || '', total: 0, done: 0 }; m.set(k, u); }
      u.total++; if (stats[q.id] && stats[q.id].c > 0) u.done++;
    });
    const out = [...m.values()]; out.forEach(u => { u.tier = tierOf(u.done, u.total); }); return out;
  }
  function tierOf(done, total) {
    if (!total) return 0; if (done >= total) return 4;
    const r = done / total; return STAMP_AT.filter(t => r >= t).length;
  }
  // 到達した段階を保存（下がらない）。戻り：新しく増えた単元 [{key, subject, unit, from, to}]
  function syncStamps(s, questions, stats) {
    const p = ensure(s).play, ups = [];
    unitStats(questions, stats).forEach(u => {
      const was = p.stamps[u.key] || 0;
      if (u.tier > was) { p.stamps[u.key] = u.tier; ups.push({ key: u.key, subject: u.subject, unit: u.unit, from: was, to: u.tier }); }
    });
    return ups;
  }
  const stampTier = (s, key) => ensure(s).play.stamps[key] || 0;

  // ---------- リベンジ（前に間違えた問題を、こんどは正解） ----------
  function revenge(s, rid, ok, prevWrong) {
    const rv = ensure(s).play.revenge;
    if (!ok || !prevWrong || !rid || rv.seen.includes(rid)) return false;
    rv.n++; rv.seen.push(rid); if (rv.seen.length > SEEN_KEEP) rv.seen.splice(0, rv.seen.length - SEEN_KEEP);
    return true;
  }

  // ---------- かがやき版（強い装備が上限で、SSR・URを引いても強くならないとき） ----------
  // 記録そのものは rpg-core の gachaPull が行う（save.play.shiny[装備ID] = 回数）。排出率は変えない。
  const shinyIds = s => Object.keys(ensure(s).play.shiny);

  // ---------- ひっさつわざ ----------
  // れんぞく正解が5の倍数のとき、敵の最大HPの一部を追加で削る（battle の中身は触らない）。戻り：出来事 or null
  function special(battle, combo) {
    if (!battle || battle.status !== 'fight' || !(combo > 0) || combo % SPECIAL_EVERY !== 0) return null;
    const e = battle.enemy, dmg = Math.max(1, Math.min(e.hp, Math.ceil(e.maxHp * SPECIAL_FRAC)));
    e.hp = Math.max(0, e.hp - dmg);
    const ev = { t: 'special', dmg, combo };
    if (e.hp <= 0) { battle.status = 'won'; ev.kill = true; }
    return ev;
  }

  return { SPECIAL_EVERY, SPECIAL_FRAC, STAMP_AT, ensure, dayNum, keyOf, weekOf, touchStreak, streakView, placeChest, syncChest, chestState, openMorningChest, unitKey, unitStats, tierOf, syncStamps, stampTier, revenge, shinyIds, special };
});
