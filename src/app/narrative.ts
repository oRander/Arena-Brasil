/**
 * Textos variados da transmissão. Cada função recebe `pick` (o sorteio da partida),
 * então o mesmo código de arena continua gerando a mesma história.
 */
import type { Fighter } from './data';

type Pick = <T>(arr: readonly T[]) => T;
const tag = (f: Fighter) => `${f.name} (${f.state.uf})`;
const o = (f: Fighter, male: string, female: string) => (f.gender === 'F' ? female : male);

/** Detalhes de cenário por setor (índice = região). */
const SCENERY: readonly (readonly string[])[] = [
  ['entre as caixas de suprimentos do Núcleo', 'sob os holofotes do centro da arena', 'no chão de concreto do Núcleo Central'],
  ['entre raízes e cipós da Floresta Densa', 'na penumbra da Floresta Densa', 'à beira de um igarapé na floresta'],
  ['sob o sol rachando do Sertão', 'entre mandacarus no Sertão Seco', 'no leito seco de um rio do sertão'],
  ['no capim alto do Cerrado', 'entre árvores retorcidas do Cerrado', 'numa trilha de terra vermelha do Cerrado'],
  ['com água pela cintura nos Pântanos', 'na lama dos Pântanos', 'entre aguapés nos Pântanos'],
  ['numa encosta escorregadia da Serra', 'na neblina da Serra Nebulosa', 'entre pedras soltas no alto da Serra'],
  ['em campo aberto nas Planícies', 'sob o vento forte das Planícies', 'num descampado das Planícies Abertas'],
];
export function scenery(pick: Pick, region: number): string {
  return pick(SCENERY[region] ?? SCENERY[0]);
}

/** Causa de eliminação em confronto entre competidores. */
export function npcDefeat(pick: Pick, loser: Fighter, winner: Fighter, region: number): string {
  const where = scenery(pick, region);
  const byStyle: Record<Fighter['personality'], readonly string[]> = {
    agressivo: [`${winner.name} partiu para cima sem hesitar ${where}.`, `Um ataque direto de ${winner.name} decidiu tudo ${where}.`],
    prudente: [
      `${winner.name} esperou o momento certo e surpreendeu ${o(loser, 'o adversário', 'a adversária')} ${where}.`,
      `Uma emboscada paciente de ${winner.name} terminou ${where}.`,
    ],
    sociável: [
      `A conversa virou briga ${where}, e ${winner.name} levou a melhor.`,
      `${winner.name} tentou negociar, mas o confronto foi inevitável ${where}.`,
    ],
    estrategista: [
      `${winner.name} usou o terreno a seu favor ${where}.`,
      `Um plano calculado de ${winner.name} encurralou ${o(loser, 'o rival', 'a rival')} ${where}.`,
    ],
  };
  return pick(byStyle[winner.personality]);
}

/** Título e resumo de uma fuga após confronto entre NPCs. */
export function npcEscape(pick: Pick, loser: Fighter, winner: Fighter): { title: string; brief: string } {
  return pick([
    { title: 'Fuga após confronto', brief: `${tag(loser)} escapou de ${tag(winner)}.` },
    { title: 'Retirada às pressas', brief: `${tag(loser)} recuou ${o(loser, 'ferido', 'ferida')} diante de ${tag(winner)}.` },
    { title: 'Escapou por pouco', brief: `${tag(winner)} quase alcançou ${tag(loser)}, que conseguiu sumir de vista.` },
    { title: 'Perseguição sem desfecho', brief: `${tag(loser)} despistou ${tag(winner)} e mudou de setor.` },
  ]);
}

/** Aviso de que um caçador encontrou você. */
export function huntAlert(
  pick: Pick,
  hunter: Fighter,
  player: Fighter,
  lateGame: boolean,
): { title: string; brief: string; detail: string } {
  const where = scenery(pick, player.region);
  const title = pick([
    o(player, 'Você está sendo caçado', 'Você está sendo caçada'),
    'Alguém seguiu seus rastros',
    'Emboscada!',
    'Passos atrás de você',
  ]);
  const brief = pick([
    `${tag(hunter)} avançou contra você ${where}.`,
    `${tag(hunter)} apareceu ${where}, ${o(hunter, 'pronto', 'pronta')} para lutar.`,
    `${tag(hunter)} bloqueou seu caminho ${where}.`,
  ]);
  const detail = lateGame
    ? 'Com tão poucos sobreviventes, ninguém pode se dar ao luxo de esperar.'
    : hunter.personality === 'agressivo'
      ? `${o(hunter, 'Um adversário agressivo', 'Uma adversária agressiva')} viu uma oportunidade.`
      : pick(['Sua posição foi descoberta.', 'As câmeras já mostravam vocês dois no mesmo setor.', 'O encontro era questão de tempo.']);
  return { title, brief, detail };
}

/** Resultado de vencer um confronto pessoal e eliminar o oponente. */
export function playerVictory(pick: Pick, enemy: Fighter): string {
  return pick([
    `Você derrotou ${tag(enemy)}.`,
    `${tag(enemy)} não resistiu ao seu ataque.`,
    `Você levou a melhor sobre ${tag(enemy)}.`,
    `A luta contra ${tag(enemy)} terminou a seu favor.`,
  ]);
}

/** Fala do parceiro em momentos marcantes, no tom da personalidade dele. */
export type PartnerMoment = 'victory' | 'hurt' | 'finale' | 'rescued' | 'newAlly' | 'night';
export function partnerLine(pick: Pick, partner: Fighter, moment: PartnerMoment): string {
  const lines: Record<PartnerMoment, Record<Fighter['personality'], readonly string[]>> = {
    victory: {
      agressivo: ['“Isso! Mostra pra eles de onde a gente vem!”', '“Mais um. Continua assim.”'],
      prudente: ['“Boa. Agora vamos sair daqui antes que mais alguém apareça.”', '“Você está bem? Não podemos abusar da sorte.”'],
      sociável: ['“O público vai adorar isso. Vamos ganhar apoio.”', '“Ainda bem que você está do meu lado.”'],
      estrategista: ['“Um a menos. Já pensei na nossa próxima rota.”', '“Isso muda o equilíbrio do setor.”'],
    },
    hurt: {
      agressivo: ['“Levanta. Quem te machucou vai pagar.”', '“Aguenta firme, a gente devolve isso.”'],
      prudente: ['“Fica abaixado. Eu vigio enquanto você recupera.”', '“Precisamos descansar antes do próximo passo.”'],
      sociável: ['“Ei, olha pra mim. A gente sai dessa junto.”', '“Não vou te deixar para trás.”'],
      estrategista: ['“Com esse ferimento, temos que evitar o centro.”', '“Vamos usar o terreno até você se recuperar.”'],
    },
    finale: {
      agressivo: ['“Chegamos até aqui. Agora é ir até o fim.”'],
      prudente: ['“Só mais um pouco. Não arrisca à toa agora.”'],
      sociável: ['“Aconteça o que acontecer, foi uma honra.”'],
      estrategista: ['“Restam poucos. Cada movimento conta agora.”'],
    },
    rescued: {
      agressivo: ['“Ninguém encosta em você enquanto eu estiver aqui.”'],
      prudente: ['“Foi por pouco. Da próxima vez, me chama antes.”'],
      sociável: ['“Pra isso servem os parceiros.”'],
      estrategista: ['“Eu vi a abertura e entrei. Agora estamos quites.”'],
    },
    newAlly: {
      agressivo: ['“Mais braços para a luta. Gostei.”'],
      prudente: ['“Tomara que seja de confiança.”'],
      sociável: ['“Quanto mais gente boa, melhor.”'],
      estrategista: ['“Um grupo maior muda nossas opções.”'],
    },
    night: {
      agressivo: ['“Não consigo dormir sabendo que tem gente lá fora.”'],
      prudente: ['“Eu fico com a primeira vigília.”'],
      sociável: ['“Lembra de casa? Falta pouco pra voltar.”'],
      estrategista: ['“Amanhã cedo a gente muda de setor.”'],
    },
  };
  return pick(lines[moment][partner.personality]);
}
