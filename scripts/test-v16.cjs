/** Verificações da v1.6: colocação real, modos de leitura e fila de boletins. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/engine.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
vm.runInNewContext(compiled,{module:mod,exports:mod.exports,Math,Map,Set,Array,Object,console});
const {ArenaEngine}=mod.exports;
const conf=mode=>({name:'Teste',gender:'F',age:30,uf:'BA',distribution:{forca:10,agilidade:10,inteligencia:10,sobrevivencia:10,carisma:10},readingMode:mode});
function play(mode){
 const a=new ArenaEngine();a.start(conf(mode));let reads=0,placementAtDeath=0;
 for(let n=0;n<8000&&a.phase!=='finished';n++){
  if(a.currentEvent){reads++;a.acknowledgeEvent();continue;}
  if(a.decision){a.resolve(0);}else a.advance();
  if(!a.player.alive&&!placementAtDeath)placementAtDeath=a.playerPlacement;
 }
 while(a.currentEvent){reads++;a.acknowledgeEvent();}
 return {a,reads,placementAtDeath};
}
const summary={};
for(const mode of ['all','essential','minimal']){
 let reads=0,finished=0,wrongPlacement=0,losses=0;
 for(let i=0;i<120;i++){
  const {a,reads:r}=play(mode);reads+=r;if(a.phase==='finished')finished++;
  const pos=a.resultStats.position;
  if(a.playerVictorious)assert.equal(pos,1);
  else{losses++;assert(pos>=2&&pos<=54,`colocação inválida ${pos}`);if(pos!==a.playerPlacement)wrongPlacement++;}
  // Nenhum boletim fica perdido: todos acabam visíveis no feed.
  assert.equal(a.pendingEvents.length,0);
  assert.equal(a.visibleFeed.length,a.feed.length);
  assert.equal(a.feed.filter(e=>e.title.includes('venceu!')).length,1,'anúncio do vencedor duplicado');
 }
 assert.equal(finished,120,`partidas travadas no modo ${mode}`);
 assert.equal(wrongPlacement,0);
 summary[mode]={boletinsPorPartida:+(reads/120).toFixed(1),derrotas:losses};
}
assert(summary.essential.boletinsPorPartida<summary.all.boletinsPorPartida/2,'modo essencial deveria reduzir pela metade as confirmações');
assert(summary.minimal.boletinsPorPartida<=summary.essential.boletinsPorPartida);
// Eliminação precoce registra a colocação no momento em que acontece.
const b=new ArenaEngine();b.start(conf('essential'));
for(const f of b.fighters.slice(10))if(f.id!==b.playerId&&f.id!==b.partnerId)b.eliminate(f,'Teste');
const livingBefore=b.living.length;b.eliminate(b.player,'Teste');
assert.equal(b.playerPlacement,livingBefore);assert.equal(b.resultStats.position,livingBefore);
// Pular rotina preserva boletins pessoais.
const c=new ArenaEngine();c.start(conf('all'));c.log('world','Rotina','Nada pessoal.');c.log('player','Sua história','Algo seu.');c.skipRoutineEvents();
assert(c.pendingEvents.every(e=>e.type==='player'||e.title.includes('venceu!')));assert(c.pendingEvents.some(e=>e.title==='Sua história'));
console.log(JSON.stringify({ok:true,modos:summary,tests:['colocação real','fila sem perdas','pular rotina']},null,2));
