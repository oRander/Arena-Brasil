/** Tipos e dados fixos da arena: estados, setores, nomes e itens. */
export type Stat = 'forca' | 'agilidade' | 'inteligencia' | 'sobrevivencia' | 'carisma';
export type Gender = 'M' | 'F';
export type Phase = 'setup' | 'running' | 'spectator' | 'finished';
export type FeedKind = 'alert' | 'combat' | 'social' | 'resource' | 'sponsor' | 'world' | 'player';
export interface Region {
  id: string;
  name: string;
  icon: string;
  risk: number;
  desc: string;
}
export interface StateInfo {
  uf: string;
  name: string;
  bonus: Stat;
}
export interface Fighter {
  id: string;
  name: string;
  gender: Gender;
  age: number;
  state: StateInfo;
  stats: Record<Stat, number>;
  health: number;
  energy: number;
  alive: boolean;
  region: number;
  personality: 'prudente' | 'agressivo' | 'sociável' | 'estrategista';
  relations: Record<string, number>;
  alliance: number | null;
  inventory: string[];
  popularity: number;
  kills: number;
  cause?: string;
  memories: Record<string, number>;
  nickname: string;
  highlights: string[];
  equipmentWear: Record<string, number>;
  intel: Record<string, number>;
}
export interface FeedEntry {
  id: number;
  tick: number;
  type: FeedKind;
  title: string;
  brief: string;
  detail: string;
  featured?: boolean;
}
export interface Option {
  label: string;
  hint: string;
  effect: string;
}
export interface Decision {
  id: number;
  title: string;
  description: string;
  type:
    | 'opening'
    | 'combat'
    | 'travel'
    | 'social'
    | 'supplies'
    | 'hazard'
    | 'sponsor'
    | 'final'
    | 'defense'
    | 'team'
    | 'biome'
    | 'camp'
    | 'intel'
    | 'trade';
  targetId?: string;
  options: Option[];
}
export type ReadingMode = 'all' | 'essential' | 'minimal';
export type Difficulty = 'facil' | 'normal' | 'brutal';
/** Parâmetros de equilíbrio por dificuldade. Ajustados com scripts/balance.cjs. */
export interface DifficultyRules {
  label: string;
  hint: string;
  /** Chance base de vencer um confronto e teto dessa chance. */
  combatBase: number;
  combatCap: number;
  /** Multiplicador do dano recebido pelo jogador. */
  damageTaken: number;
  /** Recuperação automática a cada 9 ciclos: vida (abaixo do limite) e energia. */
  regenHealth: number;
  regenLimit: number;
  regenEnergy: number;
  /** Probabilidade de um confronto aleatório envolver só NPCs (o restante pode envolver você). */
  npcOnlyConflicts: number;
  /** Ajuste na chance de o parceiro salvar você. */
  partnerRescue: number;
  /** Vida recuperada pelo kit médico automático. */
  medkit: number;
  /** Caçadores: intervalo em ciclos e chance de um adversário hostil do setor atacar você. */
  huntEvery: number;
  huntChance: number;
  /** Chance base de fuga de um confronto comum. */
  fleeBase: number;
}
export const DIFFICULTIES: Record<Difficulty, DifficultyRules> = {
  facil: {
    label: 'Fácil',
    hint: 'Para conhecer a arena',
    combatBase: 60,
    combatCap: 92,
    damageTaken: 0.8,
    regenHealth: 5,
    regenLimit: 70,
    regenEnergy: 10,
    npcOnlyConflicts: 0.86,
    partnerRescue: 6,
    medkit: 30,
    huntEvery: 0,
    huntChance: 0,
    fleeBase: 74,
  },
  normal: {
    label: 'Normal',
    hint: 'Cada escolha pesa',
    combatBase: 52,
    combatCap: 86,
    damageTaken: 1.1,
    regenHealth: 3,
    regenLimit: 55,
    regenEnergy: 8,
    npcOnlyConflicts: 0.74,
    partnerRescue: 0,
    medkit: 27,
    huntEvery: 13,
    huntChance: 0.55,
    fleeBase: 54,
  },
  brutal: {
    label: 'Brutal',
    hint: 'Sobreviver já é vitória',
    combatBase: 49,
    combatCap: 82,
    damageTaken: 1.2,
    regenHealth: 2,
    regenLimit: 45,
    regenEnergy: 7,
    npcOnlyConflicts: 0.68,
    partnerRescue: -5,
    medkit: 24,
    huntEvery: 11,
    huntChance: 0.6,
    fleeBase: 50,
  },
};
export interface StartConfig {
  name: string;
  gender: Gender;
  age: number;
  uf: string;
  distribution: Record<Stat, number>;
  readingMode?: ReadingMode;
  difficulty?: Difficulty;
  /** Código da arena: mesma semente gera os mesmos competidores e o mesmo sorteio. */
  seedCode?: string;
  daily?: boolean;
}
export const STAT_LABEL: Record<Stat, string> = {
  forca: 'Força',
  agilidade: 'Agilidade',
  inteligencia: 'Inteligência',
  sobrevivencia: 'Sobrevivência',
  carisma: 'Carisma',
};
export const STAT_KEYS: Stat[] = ['forca', 'agilidade', 'inteligencia', 'sobrevivencia', 'carisma'];
export const initials: [string, string, Stat][] = [
  ['AC', 'Acre', 'sobrevivencia'],
  ['AL', 'Alagoas', 'carisma'],
  ['AP', 'Amapá', 'agilidade'],
  ['AM', 'Amazonas', 'sobrevivencia'],
  ['BA', 'Bahia', 'carisma'],
  ['CE', 'Ceará', 'inteligencia'],
  ['DF', 'Distrito Federal', 'inteligencia'],
  ['ES', 'Espírito Santo', 'agilidade'],
  ['GO', 'Goiás', 'forca'],
  ['MA', 'Maranhão', 'sobrevivencia'],
  ['MT', 'Mato Grosso', 'sobrevivencia'],
  ['MS', 'Mato Grosso do Sul', 'forca'],
  ['MG', 'Minas Gerais', 'carisma'],
  ['PA', 'Pará', 'sobrevivencia'],
  ['PB', 'Paraíba', 'inteligencia'],
  ['PR', 'Paraná', 'forca'],
  ['PE', 'Pernambuco', 'carisma'],
  ['PI', 'Piauí', 'sobrevivencia'],
  ['RJ', 'Rio de Janeiro', 'agilidade'],
  ['RN', 'Rio Grande do Norte', 'agilidade'],
  ['RS', 'Rio Grande do Sul', 'forca'],
  ['RO', 'Rondônia', 'sobrevivencia'],
  ['RR', 'Roraima', 'sobrevivencia'],
  ['SC', 'Santa Catarina', 'forca'],
  ['SP', 'São Paulo', 'inteligencia'],
  ['SE', 'Sergipe', 'carisma'],
  ['TO', 'Tocantins', 'agilidade'],
];
export const STATES: StateInfo[] = initials.map(([uf, name, bonus]) => ({ uf, name, bonus }));
export const REGIONS: Region[] = [
  { id: 'centro', name: 'Núcleo Central', icon: '◈', risk: 5, desc: 'Suprimentos disputados e área de grande risco' },
  { id: 'floresta', name: 'Floresta Densa', icon: '🌳', risk: 3, desc: 'Abundância de esconderijos e vegetação' },
  { id: 'sertao', name: 'Sertão Seco', icon: '☀', risk: 4, desc: 'Terreno árido e poucas fontes de água' },
  { id: 'cerrado', name: 'Campos do Cerrado', icon: '🌾', risk: 2, desc: 'Caminhos abertos e vegetação baixa' },
  { id: 'pantanal', name: 'Pântanos', icon: '💧', risk: 4, desc: 'Água e travessias difíceis' },
  { id: 'serra', name: 'Serra Nebulosa', icon: '⛰', risk: 3, desc: 'Altitude, neblina e rochas' },
  { id: 'planicies', name: 'Planícies Abertas', icon: '🌿', risk: 2, desc: 'Boa mobilidade e poucos abrigos' },
];
export const MALE = [
  'Lucas',
  'Pedro',
  'Gabriel',
  'Rafael',
  'Matheus',
  'Arthur',
  'João',
  'Enzo',
  'Miguel',
  'Bruno',
  'Davi',
  'Caio',
  'Felipe',
  'Gustavo',
  'André',
  'Thiago',
  'Vinícius',
  'Leandro',
  'Henrique',
  'Diego',
  'Vitor',
  'Samuel',
  'Eduardo',
  'Daniel',
  'Igor',
  'Leonardo',
  'Marcos',
];
export const FEMALE = [
  'Mariana',
  'Camila',
  'Ana',
  'Júlia',
  'Beatriz',
  'Larissa',
  'Isabela',
  'Luiza',
  'Sofia',
  'Vitória',
  'Manuela',
  'Gabriela',
  'Clara',
  'Letícia',
  'Laura',
  'Bianca',
  'Alice',
  'Helena',
  'Nicole',
  'Fernanda',
  'Carolina',
  'Yasmin',
  'Rafaela',
  'Amanda',
  'Bruna',
  'Lívia',
  'Ester',
];
export const ITEMS = ['Kit médico', 'Garrafa de água', 'Corda', 'Faca', 'Mochila', 'Alimentos', 'Bastão', 'Capa de chuva', 'Binóculos'];
export const SPONSORS = ['Banco Imperial', 'AgroFort', 'ConectaMax', 'Rede Aurora', 'Energia Viva'];
export interface RecordEntry {
  date: string;
  winner: string;
  state: string;
  position: number;
  kills: number;
  decisions: number;
  maxPopularity: number;
  rescues: number;
  difficulty?: Difficulty;
  seedCode?: string;
  daily?: boolean;
  elapsed: number;
  achievements: string[];
  playerState?: string;
  playerName?: string;
  durationDays?: number;
}
export interface ArenaIncident {
  region: number;
  kind: 'fire' | 'flood' | 'drop';
  expires: number;
}
export interface AudienceReaction {
  text: string;
  tick: number;
}
export const PERSONALITIES: Fighter['personality'][] = ['prudente', 'agressivo', 'sociável', 'estrategista'];
