/** Verificações da v1.7: semente, arena idêntica, salvar/continuar, dificuldade e narrativa. */
const assert = require('node:assert/strict');
const { ArenaEngine, DIFFICULTIES, seedFromText, dailyCode, normalizeArenaCode } = require('./load-engine.cjs')();
const dist = { forca: 10, agilidade: 10, inteligencia: 10, sobrevivencia: 10, carisma: 10 };
const conf = extra => ({ name: 'Teste', gender: 'M', age: 25, uf: 'PR', distribution: dist, readingMode: 'minimal', ...extra });
// Escolhas determinísticas: o "jogador" do teste não usa Math.random.
const choose = (a, d) => (d.id * 7 + a.tick) % d.options.length;
function run(a, maxSteps = 9000) {
  for (let n = 0; n < maxSteps && a.phase !== 'finished'; n++) {
    if (a.currentEvent) { a.acknowledgeEvent(); continue; }
    if (a.decision) { a.resolve(choose(a, a.decision)); continue; }
    a.advance();
  }
  return a;
}
const fingerprint = a => JSON.stringify({ feed: a.feed.map(e => e.title + e.brief), winner: a.living[0]?.id, tick: a.tick });

// 1. Mesma semente + mesmas escolhas = mesma partida, do começo ao fim.
const x = new ArenaEngine(); x.start(conf({ seedCode: 'abc-123' })); run(x);
const y = new ArenaEngine(); y.start(conf({ seedCode: 'ABC-123' })); run(y);
assert.equal(x.seedCode, 'ABC-123');
assert.equal(fingerprint(x), fingerprint(y), 'partidas com a mesma semente divergiram');
const z = new ArenaEngine(); z.start(conf({ seedCode: 'OUTRA' })); run(z);
assert.notEqual(fingerprint(x), fingerprint(z), 'sementes diferentes geraram a mesma partida');

// 2. A arena (adversários, personalidades, atributos) é igual para jogadores de estados diferentes.
const snap = e => Object.fromEntries(e.fighters.filter(f => f.id !== 'jogador' && !['PR', 'BA'].includes(f.state.uf)).map(f => [f.id, f.name + f.personality + JSON.stringify(f.stats) + f.age]));
const fromPR = new ArenaEngine(); fromPR.start(conf({ seedCode: 'DIA-20261210', uf: 'PR', gender: 'M' }));
const fromBA = new ArenaEngine(); fromBA.start(conf({ seedCode: 'DIA-20261210', uf: 'BA', gender: 'F' }));
assert.deepEqual(snap(fromPR), snap(fromBA), 'o desafio do dia deveria ter os mesmos adversários');
assert.equal(fromPR.fighters.length, 54);
assert.equal(fromPR.partner.state.uf, 'PR');
assert.notEqual(fromPR.partner.gender, fromPR.player.gender);

// 3. Salvar no meio e continuar produz exatamente o mesmo final.
const full = new ArenaEngine(); full.start(conf({ seedCode: 'SALVE' }));
const half = new ArenaEngine(); half.start(conf({ seedCode: 'SALVE' }));
run(half, 120);
assert.notEqual(half.phase, 'finished');
const saved = JSON.parse(JSON.stringify(half.snapshot()));
const resumed = ArenaEngine.restore(saved);
assert(resumed, 'restauração falhou');
assert.equal(resumed.acknowledged instanceof Set, true);
run(full); run(resumed);
assert.equal(fingerprint(resumed), fingerprint(full), 'a partida restaurada divergiu da original');
assert.equal(ArenaEngine.restore({ saveVersion: 999 }), null);
assert.equal(ArenaEngine.restore(null), null);

// 4. Dificuldade: regras coerentes e desafio do dia sempre no Normal.
assert(DIFFICULTIES.facil.combatBase > DIFFICULTIES.normal.combatBase && DIFFICULTIES.normal.combatBase > DIFFICULTIES.brutal.combatBase);
const daily = new ArenaEngine(); daily.start(conf({ seedCode: dailyCode(), daily: true, difficulty: 'brutal' }));
assert.equal(daily.difficulty, 'normal');
let wins = { facil: 0, brutal: 0 };
for (const d of ['facil', 'brutal']) for (let i = 0; i < 80; i++) { const a = new ArenaEngine(); a.start(conf({ seedCode: `B${i}`, difficulty: d })); run(a); if (a.playerVictorious) wins[d]++; }
assert(wins.facil > wins.brutal + 20, `Fácil deveria vencer bem mais que Brutal: ${JSON.stringify(wins)}`);

// 5. Códigos e datas.
assert.equal(normalizeArenaCode(' ab c-1!2 '), 'ABC-12');
assert.equal(seedFromText('abc'), seedFromText(' ABC '));
assert.match(dailyCode(new Date('2026-12-10T12:00:00Z')), /^DIA-20261210$/);
assert.equal(dailyCode(new Date('2026-12-11T02:00:00Z')), 'DIA-20261210', 'o dia vira no horário de Brasília');

// 6. Narrativa variada: eliminações deixam de repetir a mesma frase.
const causes = new Set();
for (let i = 0; i < 5; i++) { const a = new ArenaEngine(); a.start(conf({ seedCode: `N${i}` })); run(a); a.fighters.forEach(f => f.cause && causes.add(f.cause.replace(/[A-ZÀ-Ú][\wà-ú]+/g, 'X'))); }
assert(causes.size >= 15, `pouca variedade nas eliminações: ${causes.size}`);

console.log(JSON.stringify({ ok: true, vitorias80: wins, causasDistintas: causes.size, tests: ['semente reproduz partida', 'mesma arena para todos', 'salvar e continuar', 'dificuldade', 'códigos', 'narrativa'] }, null, 2));
