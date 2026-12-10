/** Verificações focadas dos sistemas introduzidos na v1.5. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/engine.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
vm.runInNewContext(compiled,{module:mod,exports:mod.exports,Math,Map,Set,Object,console});
const {ArenaEngine}=mod.exports;
const a=new ArenaEngine();
a.start({name:'Teste',age:25,gender:'M',uf:'PR',distribution:{forca:12,agilidade:12,inteligencia:10,sobrevivencia:8,carisma:8}});
const player=a.player,partner=a.partner;
assert.equal(a.fighters.length,54);
assert.equal(a.allianceMembers.length,2);
while(a.currentEvent)a.acknowledgeEvent();a.resolve(0);
while(a.currentEvent)a.acknowledgeEvent();
// Regras de movimento dos grupos.
a.moveGroup(player,2);assert.equal(partner.region,2);
// Acampamento coletivo.
player.energy=15;partner.energy=16;
a.decision={id:999,type:'camp',title:'Teste',description:'',options:[{label:'Descansar',hint:'',effect:'campRest'}]};a.resolve(0);
assert(player.energy>15&&partner.energy>16);
// Bioma com resultado mecânico.
a.decision={id:1000,type:'biome',title:'Teste',description:'',options:[{label:'Descansar',hint:'',effect:'biomeRest'}]};a.resolve(0);assert(a.biomeActions>0);
// Informações são compartilhadas com o parceiro.
const foe=a.living.find(x=>x.id!==player.id&&x.id!==partner.id);a.moveGroup(foe,2);
a.decision={id:1001,type:'intel',title:'Teste',description:'',options:[{label:'Compartilhar',hint:'',effect:'intelShare'}]};a.resolve(0);
assert(player.intel[foe.id]!==undefined&&partner.intel[foe.id]!==undefined);
// Trocas preservam o desgaste restante.
a.giveItem(player,'Faca');a.giveItem(partner,'Bastão');player.equipmentWear['Faca']=1;
a.decision={id:1002,type:'intel',title:'Teste',description:'',options:[{label:'Trocar',hint:'',effect:'intelTrade'}]};a.resolve(0);
assert.equal(player.inventory[0],'Bastão');assert.equal(partner.inventory[0],'Faca');assert.equal(partner.equipmentWear['Faca'],1);
// Evento raro efetivamente muda o estado e publica uma ocorrência.
const before=a.rareEvents;a.rareEvent();assert.equal(a.rareEvents,before+1);
// Dano até zero desliga o personagem e invalida uma decisão pendente.
a.decision={id:1003,type:'social',targetId:foe.id,title:'Teste',description:'',options:[{label:'',hint:'',effect:'ignore'}]};a.eliminate(foe,'Teste');assert.equal(a.decision,null);
console.log(JSON.stringify({ok:true,tests:['movimento em grupo','acampamento','ação regional','informações compartilhadas','troca com desgaste','evento raro','eliminação invalida decisão']},null,2));
