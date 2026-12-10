/** Simulador de regressão: npm run test:simulation */
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/engine.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
vm.runInNewContext(compiled,{module:mod,exports:mod.exports,Math,Set,Map,Array,Object,console},{filename:'engine.js'});
const {ArenaEngine}=mod.exports;
let victories=0,errors=0,steps=0,decisions=0,incidents=0,groupEncounters=0,partnerDefense=0;
const stats={forca:12,agilidade:12,inteligencia:10,sobrevivencia:8,carisma:8};
for(let i=0;i<300;i++){
 const arena=new ArenaEngine();
 arena.start({name:'Teste',gender:'M',age:25,uf:'PR',distribution:stats});
 if(arena.fighters.length!==54)throw Error('Quantidade incorreta de personagens');
 for(let n=0;n<4500 && arena.phase!=='finished';n++){
  if(arena.currentEvent){arena.acknowledgeEvent();continue;}
  if(arena.decision){
   if(arena.decision.targetId&&!arena.fighters.some(x=>x.id===arena.decision.targetId&&x.alive))throw Error('Decisão com personagem eliminado');
   arena.resolve(arena.decision.type==='combat'?1:0);continue;
  }
  arena.advance();
  const groups=new Map();
  for(const f of arena.living){if(f.alliance===null)continue;
   if(groups.has(f.alliance)&&groups.get(f.alliance)!==f.region)throw Error('Aliança separada');
   groups.set(f.alliance,f.region);
  }
  if(!arena.living.length)throw Error('Sem sobreviventes');
 }
 if(arena.phase!=='finished')errors++;
 else victories++;
 steps=Math.max(steps,arena.tick);decisions+=arena.decisionsMade;
 if(arena.incidents.length)incidents++;
 if(arena.teamBattles)groupEncounters++;
 if(arena.protectedPartner)partnerDefense++;
}
console.log(JSON.stringify({partidasConcluidas:victories,travamentos:errors,maiorTick:steps,mediaDecisoes:+(decisions/300).toFixed(1),comIncidentes:incidents,comCombatesEmGrupo:groupEncounters,comDefesaDoParceiro:partnerDefense},null,2));
if(errors)process.exitCode=1;
