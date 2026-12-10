/** Mede o equilíbrio: taxa de vitória e colocação por dificuldade e estratégia. npm run balance */
const { ArenaEngine } = require('./load-engine.cjs')();
const N = Number(process.argv[2] || 200);
const dist = { forca: 10, agilidade: 10, inteligencia: 10, sobrevivencia: 10, carisma: 10 };
const strategies = {
  primeira: (a, d) => 0,
  aleatoria: (a, d) => Math.floor(Math.random() * d.options.length),
  atacar: (a, d) => (['combat', 'final'].includes(d.type) ? 0 : Math.floor(Math.random() * d.options.length)),
  cautela: (a, d) => (['combat', 'final'].includes(d.type) ? 1 : Math.floor(Math.random() * d.options.length)),
  fugir: (a, d) => (d.type === 'combat' ? 2 : d.type === 'final' ? 1 : Math.floor(Math.random() * d.options.length)),
  equipamento: (a, d) => (['combat', 'final'].includes(d.type) ? 3 : Math.floor(Math.random() * d.options.length)),
  esperta: (a, d) => {
    const p = a.player;
    if (d.type === 'combat') return p.health < 45 ? 2 : p.inventory.some(i => ['Faca', 'Bastão'].includes(i)) ? 3 : 1;
    if (d.type === 'final') return p.inventory.some(i => ['Faca', 'Bastão', 'Corda', 'Mochila'].includes(i)) ? 3 : 1;
    if (d.type === 'defense') return 1;
    if (['travel', 'hazard', 'supplies', 'camp', 'biome'].includes(d.type) && p.energy < 50) return d.type === 'camp' ? 0 : 2;
    return 0;
  },
};
function play(difficulty, choose) {
  const a = new ArenaEngine();
  a.start({ name: 'Bot', gender: 'M', age: 25, uf: 'PR', distribution: dist, difficulty, readingMode: 'minimal' });
  for (let n = 0; n < 9000 && a.phase !== 'finished'; n++) {
    if (a.currentEvent) { a.acknowledgeEvent(); continue; }
    if (a.decision) { a.resolve(choose(a, a.decision)); continue; }
    a.advance();
  }
  return a;
}
const only = process.argv[3];
const out = {};
for (const difficulty of ['facil', 'normal', 'brutal']) {
  if (only && only !== difficulty) continue;
  out[difficulty] = {};
  for (const [name, choose] of Object.entries(strategies)) {
    let wins = 0, place = 0, early = 0, finalDuels = 0;
    for (let i = 0; i < N; i++) {
      const a = play(difficulty, choose);
      const pos = a.resultStats.position;
      if (a.playerVictorious) wins++;
      place += pos;
      if (pos >= 6) early++;
    }
    out[difficulty][name] = `vitórias ${((wins / N) * 100).toFixed(0)}% · colocação média ${(place / N).toFixed(1)} · eliminado antes do top 5: ${((early / N) * 100).toFixed(0)}%`;
  }
}
console.log(JSON.stringify(out, null, 2));
