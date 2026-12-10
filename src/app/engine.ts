import {
  Stat,
  Gender,
  Phase,
  FeedKind,
  Region,
  StateInfo,
  Fighter,
  FeedEntry,
  Option,
  Decision,
  ReadingMode,
  Difficulty,
  DifficultyRules,
  DIFFICULTIES,
  StartConfig,
  STAT_LABEL,
  STAT_KEYS,
  STATES,
  REGIONS,
  MALE,
  FEMALE,
  ITEMS,
  SPONSORS,
  RecordEntry,
  ArenaIncident,
  AudienceReaction,
  PERSONALITIES,
} from './data';
import { npcDefeat, npcEscape, huntAlert, playerVictory, partnerLine, scenery, PartnerMoment } from './narrative';
import { SeededRandom, seedFromText, randomArenaCode, normalizeArenaCode } from './rng';
export * from './data';

const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, n));

export class ArenaEngine {
  /** Semente da partida e gerador determinístico: tudo que é sorteado passa por aqui. */
  seedCode = '';
  daily = false;
  difficulty: Difficulty = 'normal';
  get rules(): DifficultyRules {
    return DIFFICULTIES[this.difficulty];
  }
  private random = new SeededRandom(Date.now() >>> 0);
  private rng(): number {
    return this.random.next();
  }
  private between(a: number, b: number): number {
    return Math.floor(this.rng() * (b - a + 1)) + a;
  }
  private pick<T>(arr: readonly T[]): T {
    return arr[this.between(0, arr.length - 1)];
  }
  /** Versão de `pick` para os módulos de texto, usando o sorteio da partida. */
  private readonly pickFn = <T>(arr: readonly T[]): T => this.pick(arr);
  private lastPartnerLine = -100;
  /** O parceiro comenta momentos marcantes, se estiver vivo e por perto. */
  private partnerSays(moment: PartnerMoment, always = false): void {
    const partner = this.partner,
      p = this.player;
    if (!partner?.alive || !p?.alive || partner.region !== p.region) return;
    if (!always && (this.tick - this.lastPartnerLine < 15 || this.rng() < 0.4)) return;
    this.lastPartnerLine = this.tick;
    this.log(
      'social',
      `${partner.name} diz`,
      partnerLine(this.pickFn, partner, moment),
      `${partner.name} (${partner.state.uf}), ${this.partnerWord}.`,
    );
  }
  fighters: Fighter[] = [];
  feed: FeedEntry[] = [];
  phase: Phase = 'setup';
  tick = 0;
  nextEvent = 0;
  nextDecision = 0;
  decision: Decision | null = null;
  decisionsMade = 0;
  playerId = 'jogador';
  partnerId = '';
  playerVictorious = false;
  announcedClosing = false;
  private previousDecisionType = '';
  private storyMemory: string[] = [];
  pendingEvents: FeedEntry[] = [];
  acknowledged = new Set<number>();
  readonly decisionMarks = [2, 11, 20, 29, 38, 47, 56, 65, 74, 83, 92, 101, 110, 119];
  recentMovements: { id: string; name: string; from: number; to: number; tick: number; count: number }[] = [];
  conflictSectors: Record<number, number> = {};
  eliminatedSectors: Record<number, number> = {};
  minigameBoost = 0;
  miniGamesPlayed = 0;
  maxPopularity = 0;
  rescuedBy: string[] = [];
  achievements: string[] = [];
  protectedPartner = 0;
  partnerRescues = 0;
  partnerLossEventId = 0;
  lastPartnerDefenseTick = -100;
  incidents: ArenaIncident[] = [];
  audience: AudienceReaction[] = [];
  rivalId = '';
  revengeCount = 0;
  teamBattles = 0;
  sponsorGifts = 0;
  protectedByAllies = 0;
  finaleStarted = false;
  private lastIncident = -100;
  rareEvents = 0;
  campVisits = 0;
  intelDiscovered = 0;
  trades = 0;
  biomeActions = 0;
  duelHighlights: string[] = [];
  private lastRareTick = -120;
  private lastCampTick = -40;
  /** all: todo boletim pausa · essential: só o que envolve você e grandes marcos · minimal: apenas sua história. */
  readingMode: ReadingMode = 'essential';
  /** Colocação real do jogador, registrada no momento da eliminação. */
  playerPlacement = 0;
  private resolvingChoice = false;

  get player(): Fighter {
    return this.fighters.find(f => f.id === this.playerId)!;
  }
  get partner(): Fighter {
    return this.fighters.find(f => f.id === this.partnerId)!;
  }
  get living(): Fighter[] {
    return this.fighters.filter(f => f.alive);
  }
  get clock(): string {
    const minutes = (12 * 60 + this.tick * 8) % (24 * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  get day(): number {
    return Math.floor((12 * 60 + this.tick * 8) / (24 * 60)) + 1;
  }
  get gameMinutes(): number {
    return this.tick * 8;
  }
  get sorted(): Fighter[] {
    return [...this.fighters].sort((a, b) => Number(b.alive) - Number(a.alive) || b.kills - a.kills || b.popularity - a.popularity);
  }
  /** "seu parceiro" ou "sua parceira", conforme o gênero da dupla. */
  get partnerWord(): string {
    return this.partner?.gender === 'F' ? 'sua parceira' : 'seu parceiro';
  }
  get allianceMembers(): Fighter[] {
    const p = this.player;
    return p ? this.living.filter(f => f.alliance !== null && f.alliance === p.alliance) : [];
  }
  get closeFriends(): Fighter[] {
    return this.living
      .filter(f => f.id !== this.playerId && f.relations[this.playerId] >= 60)
      .sort((a, b) => b.relations[this.playerId] - a.relations[this.playerId]);
  }

  /** Versão do formato salvo; partidas de versões incompatíveis são descartadas. */
  static readonly SAVE_VERSION = 1;
  /** Estado completo da partida em JSON simples (para localStorage). */
  snapshot(): Record<string, unknown> {
    const data: Record<string, unknown> = { saveVersion: ArenaEngine.SAVE_VERSION, randomState: this.random.state };
    for (const [key, value] of Object.entries(this)) {
      if (key === 'random') continue;
      data[key] = value instanceof Set ? [...value] : value;
    }
    return JSON.parse(JSON.stringify(data));
  }
  /** Recria uma partida salva; devolve null se o formato não for reconhecido. */
  static restore(raw: unknown): ArenaEngine | null {
    const data = raw as Record<string, unknown> | null;
    if (!data || data['saveVersion'] !== ArenaEngine.SAVE_VERSION || !Array.isArray(data['fighters'])) return null;
    const engine = new ArenaEngine();
    const target = engine as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(data)) {
      if (key === 'saveVersion' || key === 'randomState' || key === 'decisionMarks') continue;
      if (key === 'acknowledged') engine.acknowledged = new Set(value as number[]);
      else target[key] = value;
    }
    engine.random = new SeededRandom(Number(data['randomState']) >>> 0);
    return engine.fighters.some(f => f.id === engine.playerId) ? engine : null;
  }

  start(conf: StartConfig): void {
    this.seedCode = normalizeArenaCode(conf.seedCode ?? '') || randomArenaCode();
    this.random = new SeededRandom(seedFromText(this.seedCode));
    this.daily = !!conf.daily;
    this.difficulty = conf.daily ? 'normal' : (conf.difficulty ?? 'normal');
    this.phase = 'running';
    this.tick = 0;
    this.fighters = [];
    this.feed = [];
    this.decision = null;
    this.nextEvent = 0;
    this.nextDecision = 0;
    this.decisionsMade = 0;
    this.playerVictorious = false;
    this.announcedClosing = false;
    this.previousDecisionType = '';
    this.storyMemory = [];
    this.pendingEvents = [];
    this.acknowledged.clear();
    this.recentMovements = [];
    this.conflictSectors = {};
    this.eliminatedSectors = {};
    this.minigameBoost = 0;
    this.miniGamesPlayed = 0;
    this.maxPopularity = 0;
    this.rescuedBy = [];
    this.achievements = [];
    this.protectedPartner = 0;
    this.partnerRescues = 0;
    this.partnerLossEventId = 0;
    this.lastPartnerDefenseTick = -100;
    this.incidents = [];
    this.audience = [];
    this.rivalId = '';
    this.revengeCount = 0;
    this.teamBattles = 0;
    this.sponsorGifts = 0;
    this.protectedByAllies = 0;
    this.finaleStarted = false;
    this.lastIncident = -100;
    this.rareEvents = 0;
    this.campVisits = 0;
    this.intelDiscovered = 0;
    this.trades = 0;
    this.biomeActions = 0;
    this.duelHighlights = [];
    this.lastRareTick = -120;
    this.lastCampTick = -40;
    this.playerPlacement = 0;
    this.readingMode = conf.readingMode ?? this.readingMode;
    const home = STATES.find(s => s.uf === conf.uf) ?? STATES[0];
    const make = (id: string, name: string, gender: Gender, age: number, state: StateInfo): Fighter => {
      const stats = Object.fromEntries(STAT_KEYS.map(key => [key, this.between(26, 45)])) as Record<Stat, number>;
      stats[state.bonus] = clamp(stats[state.bonus] + 10);
      return {
        id,
        name,
        gender,
        age,
        state,
        stats,
        health: 100,
        energy: 100,
        alive: true,
        region: 0,
        personality: this.pick(PERSONALITIES),
        relations: {},
        alliance: null,
        inventory: [],
        popularity: this.between(15, 40),
        kills: 0,
        memories: {},
        nickname: '',
        highlights: [],
        equipmentWear: {},
        intel: {},
      };
    };
    // Todos os 54 lugares são sorteados na mesma ordem, qualquer que seja o seu estado:
    // assim o mesmo código de arena gera exatamente os mesmos adversários para todo mundo.
    let chosen: Fighter | null = null;
    for (const state of STATES) {
      for (const gender of ['M', 'F'] as Gender[]) {
        const id = `${state.uf}-${gender}`;
        const names = gender === 'M' ? MALE : FEMALE;
        const idx = STATES.indexOf(state);
        const name = names[(idx + (gender === 'F' ? 4 : 0)) % names.length];
        const slot = make(id, name, gender, this.between(18, 55), state);
        if (state.uf === home.uf && gender === conf.gender) {
          slot.id = this.playerId;
          slot.name = conf.name.trim() || 'Competidor';
          slot.age = conf.age;
          STAT_KEYS.forEach(k => (slot.stats[k] = clamp(30 + (conf.distribution[k] || 0) + (home.bonus === k ? 10 : 0))));
          chosen = slot;
        } else if (state.uf === home.uf) this.partnerId = id;
        this.fighters.push(slot);
      }
    }
    if (!chosen) throw new Error('Configuração de jogador inválida');
    for (const f of this.fighters) {
      const female = f.gender === 'F';
      f.nickname =
        f.personality === 'prudente'
          ? 'A Sombra'
          : f.personality === 'agressivo'
            ? female
              ? 'A Fera'
              : 'O Feroz'
            : f.personality === 'sociável'
              ? female
                ? 'A Diplomata'
                : 'O Diplomata'
              : 'A Mente';
    }
    for (const a of this.fighters) {
      for (const b of this.fighters) {
        if (a.id !== b.id) a.relations[b.id] = this.between(22, 60);
      }
    }
    chosen.alliance = 1;
    this.partner.alliance = 1;
    this.maxPopularity = chosen.popularity;
    chosen.relations[this.partnerId] = 80;
    this.partner.relations[this.playerId] = 80;
    for (const s of STATES) {
      const pair = this.fighters.filter(f => f.state.uf === s.uf);
      if (pair.length === 2 && s.uf !== home.uf) {
        pair[0].relations[pair[1].id] = 80;
        pair[1].relations[pair[0].id] = 80;
      }
    }
    this.log(
      'world',
      '54 participantes. Um vencedor.',
      'A contagem regressiva terminou no Núcleo Central.',
      'Os 54 representantes surgiram em torno dos suprimentos. Alguns correrão para o centro; outros tentarão escapar. O destino de cada pessoa será decidido por suas ações e escolhas.',
      true,
    );
    this.decision = {
      id: ++this.nextDecision,
      title: 'O início da disputa',
      description: `Você e ${this.partner.name}, ${this.partnerWord} de ${home.name}, estão no Núcleo Central. A sirene toca. O que você faz?`,
      type: 'opening',
      options: [
        { label: 'Fugir com meu parceiro', hint: 'Mais segurança, menos suprimentos', effect: 'escape' },
        { label: 'Disputar uma mochila', hint: 'Chance de ganhar recursos, mas com risco', effect: 'bag' },
        { label: 'Correr para pegar uma arma', hint: 'Mais vantagem em combate, maior exposição', effect: 'weapon' },
        { label: 'Tentar juntar outros competidores', hint: 'Aposta no carisma', effect: 'recruit' },
      ],
    };
  }

  log(type: FeedKind, title: string, brief: string, detail = brief, featured = false): void {
    const entry = { id: ++this.nextEvent, tick: this.tick, type, title, brief, detail, featured };
    this.feed.unshift(entry);
    if (this.needsReading(entry)) this.pendingEvents.push(entry);
    else this.acknowledged.add(entry.id);
    if (this.feed.length > 250) this.feed.pop();
  }
  /** Decide se um boletim pausa a transmissão conforme o modo de leitura escolhido. */
  private needsReading(entry: FeedEntry): boolean {
    if (this.readingMode === 'all') return true;
    const p = this.fighters.find(f => f.id === this.playerId),
      mate = this.fighters.find(f => f.id === this.partnerId);
    const text = `${entry.title} ${entry.brief} ${entry.detail}`;
    // Resultados das suas decisões e textos em segunda pessoa sempre são seus.
    const personal =
      this.resolvingChoice ||
      entry.type === 'player' ||
      /[Vv]ocê|[Ss]eu parceiro|[Ss]ua aliança|[Ss]eus aliados/.test(text) ||
      (!!p && text.includes(p.name)) ||
      (!!mate && text.includes(mate.name));
    if (this.readingMode === 'minimal')
      return entry.type === 'player' || (entry.featured === true && personal) || entry.title.includes('venceu!');
    // Essenciais: tudo que envolve você ou seu parceiro, além dos grandes marcos da edição.
    return (
      personal ||
      (entry.featured === true && entry.type === 'world' && /ÚLTIMA FASE|EVENTO RARO|começa a fechar|venceu!/.test(entry.title)) ||
      entry.id === 1
    );
  }
  /** Confirma todos os boletins pendentes que não envolvem diretamente o jogador. */
  skipRoutineEvents(): void {
    const p = this.player,
      mate = this.partner;
    const keep = this.pendingEvents.filter(
      e =>
        e.type === 'player' ||
        e.id === this.partnerLossEventId ||
        (!!p && `${e.title} ${e.brief} ${e.detail}`.includes(p.name)) ||
        (!!mate && e.featured && `${e.title} ${e.brief}`.includes(mate.name)) ||
        e.title.includes('venceu!'),
    );
    for (const e of this.pendingEvents) if (!keep.includes(e)) this.acknowledged.add(e.id);
    this.pendingEvents = keep;
  }

  get currentEvent(): FeedEntry | null {
    return this.pendingEvents[0] ?? null;
  }
  acknowledgeEvent(): void {
    const current = this.pendingEvents.shift();
    if (current) this.acknowledged.add(current.id);
  }
  get visibleFeed(): FeedEntry[] {
    return this.feed.filter(event => this.acknowledged.has(event.id) || event.id === this.currentEvent?.id);
  }
  private remember(who: Fighter, other: Fighter, delta: number): void {
    if (!who.alive || !other.alive) return;
    who.memories[other.id] = clamp((who.memories[other.id] ?? 0) + delta, -100, 100);
  }
  private friendship(a: Fighter, b: Fighter, delta: number): void {
    if ((a.id === this.playerId && b.id === this.partnerId) || (b.id === this.playerId && a.id === this.partnerId)) {
      a.relations[b.id] = Math.max(80, clamp((a.relations[b.id] || 0) + delta));
    } else a.relations[b.id] = clamp((a.relations[b.id] || 0) + delta);
  }

  // Movimentação regular usa setores vizinhos; o centro liga os seis biomas.
  private nextRegion(current: number): number {
    if (current === 0) return this.between(1, 6);
    const exits = [0, current === 1 ? 6 : current - 1, current === 6 ? 1 : current + 1];
    return this.pick(exits);
  }
  // Grupos que firmaram aliança se deslocam juntos. Um membro isolado não se teletransporta.
  private moveGroup(leader: Fighter, destination: number): void {
    if (!leader.alive) return;
    const companions = leader.alliance === null ? [leader] : this.living.filter(f => f.alliance === leader.alliance);
    const from = leader.region;
    if (from === destination) return;
    this.recentMovements.unshift({ id: leader.id, name: leader.name, from, to: destination, tick: this.tick, count: companions.length });
    if (this.recentMovements.length > 15) this.recentMovements.pop();
    for (const member of companions) member.region = destination;
  }
  private move(f: Fighter): void {
    if (!f.alive) return;
    if (f.region === 0 || this.rng() < 0.34) this.moveGroup(f, this.nextRegion(f.region));
  }
  // Histórias são fatos produzidos pelo motor; não apenas textos aleatórios.
  private highlight(f: Fighter, text: string): void {
    f.highlights.unshift(text);
    if (f.highlights.length > 5) f.highlights.pop();
    if (f.highlights.length >= 3 && f.kills >= 2) f.nickname = f.gender === 'F' ? 'Veterana da Arena' : 'Veterano da Arena';
  }
  private giveItem(f: Fighter, item: string): boolean {
    if (f.inventory.length >= 3) return false;
    f.inventory.push(item);
    if (['Faca', 'Bastão', 'Corda', 'Mochila', 'Binóculos', 'Capa de chuva'].includes(item))
      f.equipmentWear[item] = item === 'Faca' ? 4 : item === 'Bastão' ? 3 : item === 'Binóculos' ? 3 : 2;
    return true;
  }
  getWear(f: Fighter, item: string): number {
    return f.equipmentWear[item] ?? (f.inventory.includes(item) ? 2 : 0);
  }
  private swapItems(a: Fighter, b: Fighter): [string, string] {
    const left = a.inventory[0],
      right = b.inventory[0],
      leftWear = this.getWear(a, left),
      rightWear = this.getWear(b, right);
    a.inventory[0] = right;
    b.inventory[0] = left;
    delete a.equipmentWear[left];
    delete b.equipmentWear[right];
    a.equipmentWear[right] = rightWear;
    b.equipmentWear[left] = leftWear;
    return [left, right];
  }
  private wearItem(f: Fighter, item: string): void {
    if (!f.inventory.includes(item)) return;
    const left = this.getWear(f, item) - 1;
    f.equipmentWear[item] = left;
    if (left <= 0) {
      f.inventory.splice(f.inventory.indexOf(item), 1);
      delete f.equipmentWear[item];
      if (f.id === this.playerId)
        this.log(
          'resource',
          'Equipamento desgastado',
          `${item} não pode mais ser usado.`,
          'O equipamento chegou ao limite de usos e foi removido do inventário.',
        );
    }
  }
  private shareIntel(from: Fighter, to: Fighter): void {
    for (const id of Object.keys(from.intel)) {
      to.intel[id] = Math.max(to.intel[id] ?? 0, from.intel[id]);
    }
  }
  private rareEvent(): void {
    const kind = this.pick(['blackout', 'supply', 'signal', 'storm'] as const);
    const sector = this.between(1, 6),
      people = this.living.filter(f => f.region === sector);
    this.rareEvents++;
    this.lastRareTick = this.tick;
    if (kind === 'blackout') {
      for (const f of people) {
        f.energy = clamp(f.energy - 14);
        f.popularity = clamp(f.popularity + 3);
      }
      this.log(
        'world',
        'EVENTO RARO · Apagão da transmissão',
        `A comunicação caiu em ${REGIONS[sector].name}.`,
        `${people.length} competidor(es) perderam energia na escuridão. A transmissão restabeleceu o sinal.`,
        true,
      );
    } else if (kind === 'supply') {
      const recipients = people.filter(f => f.inventory.length < 3).slice(0, 3);
      for (const f of recipients) this.giveItem(f, 'Kit médico');
      this.log(
        'sponsor',
        'EVENTO RARO · Carga extraordinária',
        `${recipients.length} participante(s) encontraram kits médicos.`,
        'A carga caiu sem aviso; os recursos foram efetivamente adicionados aos inventários.',
        true,
      );
    } else if (kind === 'signal') {
      for (const f of people) f.popularity = clamp(f.popularity + 12);
      this.log(
        'world',
        'EVENTO RARO · Holofotes sobre um setor',
        `${REGIONS[sector].name} virou o centro da transmissão.`,
        `${people.length} competidor(es) ganharam popularidade e atenção dos patrocinadores.`,
        true,
      );
    } else {
      for (const f of people) {
        f.energy = clamp(f.energy - 9);
        f.health = clamp(f.health - 5, 1, 100);
      }
      this.log(
        'world',
        'EVENTO RARO · Tempestade elétrica',
        `Uma descarga varreu ${REGIONS[sector].name}.`,
        `${people.length} competidor(es) perderam cinco pontos de vida e nove de energia.`,
        true,
      );
    }
  }
  private specialDecision(): boolean {
    const p = this.player;
    if (!p.alive) return false;
    if (this.tick > 18 && this.tick - this.lastCampTick >= 34 && p.energy < 65) {
      this.lastCampTick = this.tick;
      this.decision = {
        id: ++this.nextDecision,
        type: 'camp',
        title: 'Acampamento temporário',
        description: `Sua aliança está em ${REGIONS[p.region].name}. É possível descansar, vigiar ou deixar o grupo seguir.`,
        options: [
          { label: 'Descansar com revezamento', hint: 'O grupo recupera energia; vigias reduzem o risco', effect: 'campRest' },
          { label: 'Montar vigília', hint: 'Identifica movimentações e recupera um pouco de energia', effect: 'campWatch' },
          { label: 'Não parar', hint: 'Evita exposição; energia permanece baixa', effect: 'campMove' },
        ],
      };
      return true;
    }
    if (this.decisionsMade > 0 && this.decisionsMade % 5 === 0) {
      const biomeActions = [
        'Examinar estruturas do núcleo',
        'Encontrar cobertura entre árvores',
        'Procurar água no sertão',
        'Usar trilhas do cerrado',
        'Buscar passagem nos pântanos',
        'Explorar o alto da serra',
        'Atravessar as planícies',
      ][p.region];
      this.decision = {
        id: ++this.nextDecision,
        type: 'biome',
        title: `Oportunidade em ${REGIONS[p.region].name}`,
        description: `Você reconhece uma vantagem específica do terreno. ${REGIONS[p.region].desc}.`,
        options: [
          { label: biomeActions, hint: 'Teste de sobrevivência ou agilidade e ganho situacional', effect: 'biomeUse' },
          { label: 'Investigar rastros e sinais', hint: 'Pode descobrir informações sobre um adversário', effect: 'biomeScout' },
          { label: 'Evitar exposição e recuperar energia', hint: 'Menos risco e recuperação moderada', effect: 'biomeRest' },
        ],
      };
      return true;
    }
    if (this.decisionsMade > 0 && this.decisionsMade % 4 === 0) {
      const allies = this.allianceMembers.filter(f => f.id !== p.id);
      if (allies.length) {
        this.decision = {
          id: ++this.nextDecision,
          type: 'intel',
          title: 'Conselho da aliança',
          description: `${this.pick(allies).name} encontrou rastros próximos. O grupo discute se troca informações ou se concentra em recursos.`,
          options: [
            { label: 'Compartilhar informações', hint: 'Revela rastros de um grupo vizinho', effect: 'intelShare' },
            { label: 'Trocar equipamentos com um aliado', hint: 'A troca precisa de itens e consentimento', effect: 'intelTrade' },
            { label: 'Seguir em silêncio', hint: 'Economiza energia e evita novos riscos', effect: 'intelSkip' },
          ],
        };
        return true;
      }
    }
    return false;
  }
  private markConflict(region: number): void {
    this.conflictSectors[region] = this.tick + 5;
  }
  private markDeath(region: number): void {
    this.eliminatedSectors[region] = this.tick + 6;
  }
  // O bônus conquistado num minigame se aplica a uma única decisão e nunca a vários combates.
  setMinigameResult(won: boolean): void {
    this.miniGamesPlayed++;
    this.minigameBoost = won ? 24 : -8;
    if (won) {
      this.player.popularity = clamp(this.player.popularity + 4);
      this.maxPopularity = Math.max(this.maxPopularity, this.player.popularity);
    }
  }
  get resultStats() {
    const p = this.player;
    return {
      position: p.alive ? (this.phase === 'finished' ? 1 : this.living.length) : this.playerPlacement || this.living.length + 1,
      kills: p.kills,
      popularity: p.popularity,
      maxPopularity: this.maxPopularity,
      decisions: this.decisionsMade,
      allies: this.fighters.filter(f => f.id !== p.id && f.relations[p.id] >= 80).length,
      miniGames: this.miniGamesPlayed,
      protectedPartner: this.protectedPartner,
      partnerRescues: this.partnerRescues,
      winner: this.living[0],
      days: this.day,
      teamBattles: this.teamBattles,
      revengeCount: this.revengeCount,
      sponsorGifts: this.sponsorGifts,
      protectedByAllies: this.protectedByAllies,
    };
  }

  private audienceReact(text: string): void {
    this.audience.unshift({ text, tick: this.tick });
    if (this.audience.length > 12) this.audience.pop();
    this.log('world', 'Vozes da audiência', text, text);
  }
  get activeIncidents(): ArenaIncident[] {
    return this.incidents.filter(e => e.expires >= this.tick);
  }
  private incidentEvent(): void {
    const region = this.between(1, 6);
    const kind = this.pick(['fire', 'flood', 'drop'] as ArenaIncident['kind'][]);
    this.incidents.push({ region, kind, expires: this.tick + 13 });
    this.incidents = this.incidents.filter(e => e.expires >= this.tick);
    const zone = REGIONS[region].name;
    const members = this.living.filter(f => f.region === region);
    if (kind === 'drop') {
      const contenders = members.filter(f => f.inventory.length < 3);
      for (const f of contenders.slice(0, 4)) {
        this.giveItem(f, this.pick(['Kit médico', 'Faca', 'Alimentos', 'Bastão']));
        f.popularity = clamp(f.popularity + 3);
      }
      this.log(
        'world',
        'Entrega disputada em ' + zone,
        `${contenders.slice(0, 4).length} participante(s) recolheram recursos na região.`,
        'Uma aeronave deixou suprimentos; a posição permanece marcada no mapa por alguns instantes.',
        true,
      );
    } else {
      const touched = new Set<number | string>();
      let moved = 0;
      for (const f of members) {
        if (!f.alive) continue;
        const key = f.alliance ?? f.id;
        if (touched.has(key)) continue;
        touched.add(key);
        const companions = f.alliance === null ? [f] : this.living.filter(x => x.alliance === f.alliance);
        for (const c of companions) {
          c.energy = clamp(c.energy - (kind === 'fire' ? 16 : 10));
          c.health = clamp(c.health - (kind === 'fire' ? 6 : 3), 1, 100);
        }
        this.moveGroup(f, this.nextRegion(region));
        moved += companions.length;
      }
      this.log(
        'world',
        kind === 'fire' ? 'Incêndio força retirada' : 'Inundação fecha passagem',
        `${zone} foi atingida. ${moved} participante(s) mudaram de setor.`,
        'A arena impôs um perigo coletivo. Integrantes de alianças foram retirados juntos; vida e energia foram afetadas.',
        true,
      );
    }
  }
  private injure(f: Fighter, damage: number, reason: string, by?: Fighter): void {
    if (!f.alive) return;
    // A dificuldade só altera o dano sofrido pelo jogador.
    if (f.id === this.playerId) damage = Math.round(damage * this.rules.damageTaken);
    f.health = Math.max(0, f.health - damage);
    if (f.health === 0) this.eliminate(f, reason, by);
  }
  private eliminate(victim: Fighter, reason: string, by?: Fighter): void {
    if (!victim.alive) return;
    this.markDeath(victim.region);
    victim.alive = false;
    victim.health = 0;
    victim.cause = reason;
    victim.alliance = null;
    // Ações pendentes nunca podem envolver um participante eliminado.
    if (this.decision?.targetId === victim.id) this.decision = null;
    // Mantém registros históricos, mas impede novas decisões com eliminados.
    if (by && by.id !== victim.id) {
      by.kills++;
      by.popularity = clamp(by.popularity + this.between(3, 9));
      this.highlight(by, `Eliminou ${victim.name} (${victim.state.uf}) no dia ${this.day}`);
      this.duelHighlights.unshift(`${by.name} (${by.state.uf}) venceu ${victim.name} (${victim.state.uf})`);
      this.duelHighlights = this.duelHighlights.slice(0, 8);
      for (const ally of this.living.filter(x => x.id !== by.id && x.id !== victim.id && x.relations[victim.id] >= 65)) {
        this.remember(ally, by, -45);
        this.friendship(ally, by, -18);
      }
    }
    this.log(
      'alert',
      `${victim.name} (${victim.state.uf}) foi ${victim.gender === 'F' ? 'eliminada' : 'eliminado'}`,
      `${victim.name}, representante de ${victim.state.name}, está fora da arena.`,
      `${victim.name}, ${victim.age} anos, foi eliminado(a) em ${REGIONS[victim.region].name}. ${reason}${by ? ` Responsável pelo confronto: ${by.name} (${by.state.uf}).` : ''} Restam ${this.living.length} competidores.`,
      true,
    );
    if (by && victim.id === this.partnerId && this.player.alive) {
      this.rivalId = by.id;
      this.remember(this.player, by, -80);
      this.friendship(this.player, by, -45);
      this.audienceReact(`A audiência acompanha a rivalidade entre ${this.player.name} e ${by.name} (${by.state.uf}).`);
    }
    if (victim.id === this.partnerId && this.player.alive) {
      this.highlight(this.player, `Perdeu a dupla ${victim.name} no dia ${this.day}`);
      this.player.popularity = clamp(this.player.popularity + 5);
      this.log(
        'player',
        'Seu parceiro foi eliminado',
        `${victim.name} (${victim.state.uf}) não poderá mais acompanhar você.`,
        `A parceria terminou com a eliminação em ${REGIONS[victim.region].name}. ${by ? `Responsável: ${by.name} (${by.state.uf}).` : 'O ambiente provocou a eliminação.'} Você seguirá com os aliados restantes.`,
        true,
      );
      // Esse aviso é exibido ANTES dos boletins comuns, mesmo com uma fila longa.
      const important = this.pendingEvents.pop();
      if (important) {
        this.pendingEvents.unshift(important);
        this.partnerLossEventId = important.id;
      }
    }
    if (victim.id === this.playerId) {
      this.playerPlacement = this.living.length + 1;
      this.phase = 'spectator';
      this.decision = null;
      this.log(
        'player',
        victim.gender === 'F' ? 'Você foi eliminada' : 'Você foi eliminado',
        'Agora você acompanha o restante da competição no modo espectador.',
        'Sua jornada terminou, mas a simulação continua normalmente até restar um vencedor.',
        true,
      );
    }
    if (this.living.length === 1) this.finish();
  }
  private finish(): void {
    const winner = this.living[0];
    if (!winner || this.phase === 'finished') return;
    this.phase = 'finished';
    this.decision = null;
    this.playerVictorious = winner.id === this.playerId;
    this.maxPopularity = Math.max(this.maxPopularity, this.player.popularity);
    this.achievements = [];
    if (this.playerVictorious) this.achievements.push('Último sobrevivente');
    if (this.playerVictorious && this.player.kills === 0) this.achievements.push('Vitória sem eliminações');
    if (this.playerVictorious && this.partner.alive) this.achievements.push('Até o último duelo');
    if (this.rescuedBy.length || this.partnerRescues > 0) this.achievements.push('Amizade salvadora');
    if (this.protectedPartner > 0) this.achievements.push('Escudo do parceiro');
    if (this.maxPopularity >= 75) this.achievements.push('Favorito da audiência');
    if (this.revengeCount) this.achievements.push('Rivalidade resolvida');
    if (this.teamBattles >= 2) this.achievements.push('Combate em equipe');
    if (this.miniGamesPlayed >= 3) this.achievements.push('Desafiante da arena');
    if (this.campVisits >= 2) this.achievements.push('Vigilante');
    if (this.intelDiscovered >= 2) this.achievements.push('Olhos da arena');
    if (this.trades >= 1) this.achievements.push('Negociador');
    this.highlight(winner, `Venceu a edição no dia ${this.day}`);
    this.log(
      'world',
      `🏆 ${winner.name} (${winner.state.uf}) venceu!`,
      `Após ${this.day} dias de competição, ${winner.name} é o último sobrevivente.`,
      `Vencedor(a): ${winner.name}, ${winner.age} anos, de ${winner.state.name}. Eliminações: ${winner.kills}. Popularidade: ${winner.popularity}. Total de decisões do jogador: ${this.decisionsMade}.`,
      true,
    );
  }
  private npcConflict(): void {
    const candidates = this.living;
    if (candidates.length <= 1) return;
    // Confrontos de NPC são comuns; o protagonista recebe escolhas táticas em encontros próprios.
    // Evita bombardeá-lo com combates involuntários sem chance de recuperação.
    const npcOnly = candidates.filter(f => f.id !== this.playerId);
    const combatPool = this.player.alive && npcOnly.length >= 2 && this.rng() < this.rules.npcOnlyConflicts ? npcOnly : candidates;
    let pair: [Fighter, Fighter] | null = null;
    for (let attempts = 0; attempts < 35; attempts++) {
      const a = this.pick(combatPool);
      const same = combatPool.filter(b => b.id !== a.id && b.region === a.region);
      if (!same.length) continue;
      const b = this.pick(same);
      if (this.areProtected(a, b)) continue;
      pair = [a, b];
      break;
    }
    if (!pair) {
      // O fechamento da arena aproxima os sobreviventes, sem teleportá-los imediatamente.
      const f = this.pick(candidates);
      this.moveGroup(f, this.nextRegion(f.region));
      return;
    }
    const [a, b] = pair;
    this.markConflict(a.region);
    // Um grupo grande pode negociar ou recuar, em vez de sempre eliminar alguém.
    const hasGroups = this.nearbySupport(a, b).length > 0 || this.nearbySupport(b, a).length > 0;
    if (hasGroups && this.rng() < 0.26) {
      const diplomatic = a.stats.carisma + b.stats.carisma > 78;
      if (diplomatic) {
        this.friendship(a, b, 4);
        this.friendship(b, a, 4);
        this.log(
          'social',
          'Grupos negociam passagem',
          `${a.name} (${a.state.uf}) e ${b.name} (${b.state.uf}) evitaram uma batalha em ${REGIONS[a.region].name}.`,
          'Os líderes de cada grupo decidiram preservar energia e abrir caminho.',
        );
      } else {
        const retreat = this.rng() < 0.5 ? a : b;
        this.moveGroup(retreat, this.nextRegion(retreat.region));
        retreat.energy = clamp(retreat.energy - 7);
        this.log(
          'combat',
          'Aliança recua diante de rivais',
          `${retreat.name} (${retreat.state.uf}) conduziu seu grupo para fora do setor.`,
        );
      }
      return;
    }

    // Antes de resolver um ataque ao parceiro, ofereça intervenção ao jogador.
    // A dupla está no mesmo setor quando ambos estão vivos e aliados.
    const partner = this.partner;
    if (
      this.phase === 'running' &&
      this.player.alive &&
      partner.alive &&
      this.player.region === partner.region &&
      (a.id === partner.id || b.id === partner.id) &&
      this.living.length > 2 &&
      !this.decision &&
      this.tick - this.lastPartnerDefenseTick >= 18
    ) {
      const aggressor = a.id === partner.id ? b : a;
      // Evita transformar uma luta amigável ou entre membros da mesma aliança em resgate.
      this.requestPartnerDefense(aggressor);
      return;
    }
    const ap = (this.power(a) + this.nearbySupport(a, b).length * 9) * (1 + Math.max(0, -(a.memories[b.id] ?? 0)) / 300),
      bp = (this.power(b) + this.nearbySupport(b, a).length * 9) * (1 + Math.max(0, -(b.memories[a.id] ?? 0)) / 300);
    const survivor = this.rng() < ap / (ap + bp) ? a : b;
    if (this.nearbySupport(a, b).length + this.nearbySupport(b, a).length > 0) {
      this.teamBattles++;
      if (this.rng() < 0.35)
        this.log(
          'combat',
          'Confronto entre grupos',
          `${a.name} (${a.state.uf}) e ${b.name} (${b.state.uf}) receberam apoio de seus aliados.`,
          'O número de aliados presentes alterou as forças do confronto.',
        );
    }
    const loser = survivor === a ? b : a;
    const weapon = ['Faca', 'Bastão'].find(item => survivor.inventory.includes(item));
    if (weapon && this.rng() < 0.5) this.wearItem(survivor, weapon);
    const flee = this.rng() < (loser.personality === 'prudente' ? 0.48 : 0.18) + (loser.stats.agilidade - survivor.stats.agilidade) / 200;
    if ((survivor.memories[loser.id] ?? 0) <= -30 && this.rng() < 0.55)
      this.log(
        'combat',
        'Rancor antigo vem à tona',
        `${survivor.name} (${survivor.state.uf}) reencontrou ${loser.name} (${loser.state.uf}).`,
        'Uma ofensa anterior tornou o confronto mais intenso.',
      );
    if (flee) {
      this.moveGroup(loser, this.nextRegion(loser.region));
      loser.energy = clamp(loser.energy - 12);
      const escape = npcEscape(this.pickFn, loser, survivor);
      this.log(
        'combat',
        escape.title,
        escape.brief,
        `O confronto ocorreu ${scenery(this.pickFn, survivor.region)}. ${loser.name} recuou antes de sofrer uma derrota definitiva.`,
      );
      return;
    }
    // Evitar eliminar jogador automaticamente sem que ele tome uma decisão tática.
    if (loser.id === this.playerId || survivor.id === this.playerId) {
      if (this.phase === 'running' && !this.decision) {
        this.requestCombat(survivor.id === this.playerId ? loser : survivor);
        return;
      }
      return;
    }
    this.eliminate(loser, npcDefeat(this.pickFn, loser, survivor, loser.region), survivor);
  }
  private areProtected(a: Fighter, b: Fighter): boolean {
    if (this.living.length === 2) return false;
    if ((a.id === this.playerId && b.id === this.partnerId) || (b.id === this.playerId && a.id === this.partnerId)) return true;
    if (a.alliance !== null && a.alliance === b.alliance) return true;
    return a.relations[b.id] >= 80 || b.relations[a.id] >= 80;
  }
  private nearbySupport(f: Fighter, opponent: Fighter): Fighter[] {
    if (f.alliance === null) return [];
    return this.living.filter(a => a.id !== f.id && a.id !== opponent.id && a.region === f.region && a.alliance === f.alliance);
  }
  private power(f: Fighter): number {
    return Math.max(
      12,
      18 +
        f.stats.forca * 0.48 +
        f.stats.agilidade * 0.28 +
        f.health * 0.18 +
        f.energy * 0.08 +
        (f.inventory.includes('Faca') ? 14 : 0) +
        (f.inventory.includes('Bastão') ? 9 : 0),
    );
  }
  private npcLife(): void {
    const npcs = this.living.filter(f => f.id !== this.playerId);
    // Cada aliança tem um único movimento por ciclo; todos os integrantes vivos seguem juntos.
    const processed = new Set<string>();
    for (const f of npcs) {
      if (f.alliance !== null) {
        const key = String(f.alliance);
        if (processed.has(key)) continue;
        processed.add(key);
        // O jogador é o responsável pela rota da sua aliança, não um NPC automático.
        if (f.alliance === this.player.alliance && this.player.alive) continue;
      }
      if (this.rng() < 0.15) this.move(f);
    }
    for (const f of npcs) {
      // Um aliado pode usar seus próprios recursos para socorrer alguém do grupo.
      if (f.alliance !== null && f.inventory.includes('Kit médico') && this.rng() < 0.15) {
        const hurt = this.living
          .filter(x => x.id !== f.id && x.alliance === f.alliance && x.region === f.region && x.health <= 45)
          .sort((a, b) => a.health - b.health)[0];
        if (hurt) {
          f.inventory.splice(f.inventory.indexOf('Kit médico'), 1);
          hurt.health = clamp(hurt.health + 27);
          this.friendship(hurt, f, 9);
          this.remember(hurt, f, 22);
          if (hurt.id === this.playerId) {
            this.rescuedBy.push(f.id);
            this.log(
              'social',
              'Um aliado veio ao seu socorro',
              `${f.name} (${f.state.uf}) utilizou um kit médico e recuperou sua vida.`,
              `A confiança entre vocês aumentou. O kit foi consumido do inventário de ${f.name}.`,
              true,
            );
          } else if (this.rng() < 0.2)
            this.log('social', 'Ajuda entre aliados', `${f.name} (${f.state.uf}) tratou os ferimentos de ${hurt.name} (${hurt.state.uf}).`);
        }
      }
      f.energy = clamp(f.energy + this.between(-3, 3));
      if (this.rng() < 0.03 && f.inventory.length < 3) this.giveItem(f, this.pick(ITEMS));
    }
    if (this.rng() < 0.24) {
      const a = this.pick(npcs),
        b = this.pick(npcs);
      if (a && b && a.id !== b.id && a.region === b.region && a.alive && b.alive) {
        const delta = this.between(3, 9);
        this.friendship(a, b, delta);
        this.friendship(b, a, delta);
        if (a.relations[b.id] >= 65 && b.relations[a.id] >= 60 && this.rng() < 0.35) {
          if (a.alliance === null && b.alliance === null) {
            const id = 1000 + this.tick;
            a.alliance = id;
            b.alliance = id;
            this.log(
              'social',
              'Nova aliança',
              `${a.name} (${a.state.uf}) e ${b.name} (${b.state.uf}) decidiram cooperar.`,
              `Agora os dois viajam juntos e se protegem enquanto a aliança durar.`,
            );
          } else if (a.alliance !== null && b.alliance === null && this.living.filter(x => x.alliance === a.alliance).length < 6) {
            b.alliance = a.alliance;
          } else if (b.alliance !== null && a.alliance === null && this.living.filter(x => x.alliance === b.alliance).length < 6) {
            a.alliance = b.alliance;
          }
        }
      }
    }
  }
  private worldEvent(): void {
    // Cada evento modifica o estado do mundo, em vez de gerar somente texto decorativo.
    const region = this.between(1, 6);
    const here = this.living.filter(f => f.region === region);
    const biome = REGIONS[region].name;
    const outcome = this.between(0, 5);
    if (outcome === 0) {
      const affected = here.filter(f => this.rng() < 0.55);
      for (const f of affected) this.injure(f, this.between(5, 12), 'Foi atingido por uma tempestade na arena.');
      this.log(
        'world',
        'Tempestade em ' + biome,
        `Uma tempestade atingiu ${biome}; ${affected.length} competidor(es) sofreram danos.`,
        `Os caminhos ficaram perigosos e alguns participantes perderam saúde. A tempestade alterou as condições da região.`,
        true,
      );
    } else if (outcome === 1) {
      const recipients = here.filter(f => f.inventory.length < 3).slice(0, 3);
      recipients.forEach(f => {
        this.giveItem(f, 'Alimentos');
        f.energy = clamp(f.energy + 10);
      });
      this.log(
        'resource',
        'Depósito de alimentos em ' + biome,
        `${recipients.length} participante(s) conseguiram suprimentos.`,
        `O carregamento foi descoberto e alterou as reservas de quem estava por perto.`,
      );
    } else if (outcome === 2) {
      const affected = here.filter(f => this.rng() < 0.55);
      affected.forEach(f => {
        f.energy = clamp(f.energy - 18);
      });
      this.log(
        'world',
        'O terreno ficou intransitável',
        `Um deslizamento em ${biome} desgastou ${affected.length} competidor(es).`,
        `A travessia custou energia, o que terá efeito nos próximos confrontos.`,
      );
    } else if (outcome === 3) {
      const scout = here.find(f => f.alive && f.inventory.length < 3);
      if (scout) {
        this.giveItem(scout, 'Kit médico');
        this.log(
          'resource',
          'Achado valioso',
          `${scout.name} (${scout.state.uf}) encontrou um kit médico em ${biome}.`,
          `Esse item poderá ajudar o participante a sobreviver a um próximo confronto.`,
        );
      } else this.log('world', 'Mudança no clima', `O clima melhorou em ${biome}.`, `A visibilidade aumentou na região.`);
    } else if (outcome === 4) {
      const affected = here.filter(f => f.alive && this.rng() < 0.4);
      const groups = new Set<number | string>();
      affected.forEach(f => {
        const id = f.alliance ?? f.id;
        if (!groups.has(id)) {
          groups.add(id);
          this.moveGroup(f, (region % 6) + 1);
        }
      });
      this.log(
        'world',
        'Êxodo de ' + biome,
        `${affected.length} competidor(es) deixaram a região por causa de um incêndio.`,
        `O deslocamento forçado poderá provocar encontros em outros setores da arena.`,
      );
    } else {
      const affected = here.filter(f => f.alive);
      affected.forEach(f => (f.popularity = clamp(f.popularity + 4)));
      this.log(
        'world',
        'Câmeras se voltam para ' + biome,
        `${affected.length} participante(s) ganharam visibilidade com a transmissão.`,
        `O interesse do público aumentou a chance de patrocínio para quem estava na região.`,
      );
    }
  }
  private sponsorEvent(): void {
    if (this.living.length === 0) return;
    const featured = [...this.living].sort((a, b) => b.popularity - a.popularity).slice(0, Math.max(2, Math.ceil(this.living.length / 5)));
    const target = this.pick(featured);
    if (target.inventory.length >= 3) return;
    const item =
      target.popularity >= 75
        ? this.pick(['Kit médico', 'Kit médico', 'Faca', 'Bastão'])
        : target.popularity >= 50
          ? this.pick(['Kit médico', 'Alimentos', 'Faca', 'Garrafa de água'])
          : this.pick(['Alimentos', 'Garrafa de água', 'Corda']);
    this.giveItem(target, item);
    this.sponsorGifts++;
    this.highlight(target, `Recebeu ${item} de um patrocinador`);
    if (target.id === this.playerId && this.player.popularity >= 55)
      this.audienceReact(`O público comemora o apoio a ${this.player.name}; mais recursos chegaram à arena.`);
    this.log(
      'sponsor',
      `Presente de ${this.pick(SPONSORS)}`,
      `${target.name} (${target.state.uf}) recebeu ${item.toLowerCase()}.`,
      `O patrocínio foi concedido com base na popularidade e no desempenho do participante. O recurso foi enviado diretamente à sua posição.`,
    );
  }

  advance(): void {
    if (this.phase !== 'running' && this.phase !== 'spectator') return;
    if (this.decision) return;
    if (this.currentEvent) return;
    this.tick++;
    this.npcLife();
    if (this.tick % 9 === 0) this.worldEvent();
    if (this.tick % 27 === 0 && this.tick - this.lastIncident >= 18) {
      this.incidentEvent();
      this.lastIncident = this.tick;
    }
    if (this.tick % 17 === 0) this.sponsorEvent();
    if (this.tick > 24 && this.tick - this.lastRareTick >= 60 && this.rng() < 0.016) this.rareEvent();
    if (this.phase === 'running' && !this.finaleStarted && this.living.length <= 5) {
      this.finaleStarted = true;
      this.log(
        'world',
        'ÚLTIMA FASE — CINCO SOBREVIVENTES',
        'A transmissão muda de tom. Restam cinco competidores.',
        'As rotas estão se fechando; os últimos confrontos decidirão o vencedor.',
        true,
      );
      this.audienceReact('A arena entrou na fase final. O público acompanha cada movimento.');
      this.partnerSays('finale', true);
    }
    // Recuperação curta entre encontros evita a espiral de derrotas por desgaste.
    if (this.player.alive && this.tick % 9 === 0) {
      const p = this.player;
      p.energy = clamp(p.energy + this.rules.regenEnergy);
      if (p.health < this.rules.regenLimit) p.health = clamp(p.health + this.rules.regenHealth);
    }
    // A cada etapa, há confrontos crescentes, mas nunca mortes puramente aleatórias.
    const count = this.living.length;
    const frequency = count > 36 ? 2 : count > 16 ? 3 : count > 6 ? 4 : 5;
    if (this.tick % frequency === 0) this.npcConflict();
    if (this.phase === 'running' && !this.decision && this.rivalId && this.tick % 13 === 0) {
      const rival = this.living.find(f => f.id === this.rivalId && f.region === this.player.region);
      if (rival && this.player.alive) {
        this.log(
          'combat',
          'Encontro com seu rival',
          `${rival.name} (${rival.state.uf}) apareceu diante de você.`,
          'Uma eliminação anterior tornou este encontro pessoal.',
          true,
        );
        this.requestCombat(rival);
      }
    }
    if (this.phase === 'running' && !this.decision && this.tick % 11 === 0) {
      const vengeful = this.living.find(
        f => f.id !== this.playerId && f.region === this.player.region && (f.memories[this.playerId] ?? 0) <= -30,
      );
      if (vengeful) {
        this.log(
          'combat',
          'Uma rivalidade retorna',
          `${vengeful.name} (${vengeful.state.uf}) encontrou você novamente.`,
          `O que aconteceu entre vocês antes mudou este encontro.`,
        );
        this.requestCombat(vengeful);
      }
    }
    // Caçadores: competidores hostis no mesmo setor podem atacar você. Fica mais frequente
    // conforme a arena esvazia, para que o perigo exista antes do duelo final.
    const hunt = this.rules;
    if (this.phase === 'running' && !this.decision && hunt.huntEvery > 0 && this.living.length > 2 && this.tick > 6) {
      const every = Math.max(4, hunt.huntEvery - (this.living.length <= 12 ? 4 : this.living.length <= 25 ? 2 : 0));
      if (this.tick % every === 0 && this.rng() < hunt.huntChance) {
        const p = this.player;
        const hunters = this.living.filter(
          f =>
            f.id !== p.id && f.region === p.region && (p.alliance === null || f.alliance !== p.alliance) && (f.relations[p.id] ?? 0) < 65,
        );
        const hunter = hunters.sort((x, y) => this.power(y) - this.power(x))[0];
        if (hunter && (hunter.personality === 'agressivo' || hunter.energy > 40 || this.living.length <= 12)) {
          const alert = huntAlert(this.pickFn, hunter, p, this.living.length <= 12);
          this.log('combat', alert.title, alert.brief, alert.detail, true);
          this.requestCombat(hunter);
        }
      }
    }
    if (this.living.length <= 1 || this.decision) return;
    if (this.phase === 'running' && this.player.alive && this.living.length === 2) {
      const foe = this.living.find(f => f.id !== this.playerId);
      if (foe) {
        this.player.region = foe.region;
        this.requestCombat(foe, true);
        return;
      }
    }
    const player = this.player;
    if (this.phase === 'running' && player.alive && this.decisionMarks.includes(this.tick)) {
      if (!this.specialDecision()) this.proposeDecision();
    }
    // Fechamento aproxima competidores para garantir uma partida curta.
    if (this.tick >= 100 && this.tick % 8 === 0) {
      const alive = this.living;
      const target = 1 + (Math.floor((this.tick - 100) / 32) % 6);
      const groups = new Set<number | string>();
      for (const f of alive) {
        const id = f.alliance ?? f.id;
        if (groups.has(id)) continue;
        groups.add(id);
        if (f.region !== target && this.rng() < 0.6) this.moveGroup(f, target);
      }
      if (!this.announcedClosing) {
        this.log(
          'world',
          'A arena começa a fechar',
          'As áreas seguras estão diminuindo. Os participantes precisam se aproximar.',
          'Os organizadores restringem as rotas e concentram a competição nas regiões ainda disponíveis.',
          true,
        );
        this.announcedClosing = true;
      }
    }
    if (this.tick >= 160 && this.tick % 2 === 0 && this.living.length > 1) this.npcConflict();
    if (this.tick >= 200 && this.living.length > 1) {
      // Rodadas de convergência acelerada: todos os sobreviventes são levados à mesma área.
      const settled = new Set<number | string>();
      for (const f of this.living) {
        const key = f.alliance ?? f.id;
        if (settled.has(key)) continue;
        settled.add(key);
        this.moveGroup(f, 0);
      }
      if (this.phase === 'running' && !this.decision && this.living.length === 2 && this.partner.alive && this.player.alive)
        this.requestFinal();
      else if (this.tick % 2 === 0) this.npcConflict();
    }
    if (this.tick >= 270 && this.living.length > 1 && !this.decision) {
      // Guarda final para não prender uma partida: confrontos sucessivos no centro.
      this.living.forEach(f => (f.region = 0));
      const victims = this.living.filter(f => f.id !== this.playerId);
      if (this.player.alive && victims.length === 1) this.requestCombat(victims[0], true);
      else if (victims.length > 1) {
        const loser = this.pick(victims);
        const winner = this.pick(this.living.filter(f => f.id !== loser.id));
        this.eliminate(loser, 'Foi superado no confronto final da arena.', winner);
      } else if (this.living.length === 2) this.npcConflict();
    }
    if (this.living.length === 1) this.finish();
    if (this.phase === 'running' && !this.decision && this.living.length === 2 && this.player.alive && this.partner.alive)
      this.requestFinal();
  }
  private proposeDecision(): void {
    const p = this.player;
    if (!p.alive) return;
    const nearby = this.living.filter(f => f.id !== p.id && f.region === p.region);
    const partner = this.partner.alive && this.partner.region === p.region ? this.partner : null;
    const other = nearby.filter(f => f.id !== this.partnerId && f.alive);
    const friend = nearby.find(f => f.id !== this.partnerId && f.relations[p.id] >= 60);
    // Varia tipos de evento e impede repetir o mesmo cenário em sequência.
    const modes: (Decision['type'] | 'encounter')[] = ['social', 'supplies', 'travel', 'hazard', 'encounter'];
    let mode = modes[this.decisionsMade % modes.length];
    if (mode === this.previousDecisionType) mode = modes[(this.decisionsMade + 2) % modes.length];
    if (mode === 'social' && !partner && !friend) mode = other.length ? 'encounter' : 'supplies';
    if (mode === 'encounter' && !other.length) mode = 'hazard';
    this.previousDecisionType = mode;
    const ownGroup = this.allianceMembers;
    const hostile = other.filter(f => f.alliance !== p.alliance && f.relations[p.id] < 80);
    if (mode === 'social' && ownGroup.length >= 2 && hostile.length && this.tick > 12) {
      const foe = this.pick(hostile);
      const opponents = this.living.filter(f => f.alliance !== null && f.alliance === foe.alliance && f.region === p.region).length || 1;
      this.decision = {
        id: ++this.nextDecision,
        type: 'team',
        targetId: foe.id,
        title: 'Sua aliança avistou um grupo rival',
        description: `${foe.name} (${foe.state.uf}) está por perto com ${opponents - 1} aliado(s). Você está com ${ownGroup.length - 1} companheiro(s). Ninguém é obrigado a obedecer, mas o grupo considera sua sugestão.`,
        options: [
          { label: 'Sugerir retirada em grupo', hint: 'Evita confronto; custa energia', effect: 'teamRetreat' },
          { label: 'Propor emboscada', hint: 'Inteligência, aliados e equipamento influenciam', effect: 'teamAmbush' },
          { label: 'Defender a posição', hint: 'Menos risco; recupera parte da energia', effect: 'teamHold' },
          { label: 'Tentar negociar uma passagem', hint: 'Carisma e relação dos líderes determinam a resposta', effect: 'teamTalk' },
        ],
      };
      return;
    }
    if (mode === 'encounter') {
      const rival = other.filter(f => (f.memories[p.id] ?? 0) <= -25).sort((a, b) => (a.memories[p.id] ?? 0) - (b.memories[p.id] ?? 0))[0];
      const target = rival ?? this.pick(other);
      this.decision = {
        id: ++this.nextDecision,
        type: 'social',
        targetId: target.id,
        title: `Encontro com ${target.name} (${target.state.uf})`,
        description: `Você encontra ${target.name} em ${REGIONS[p.region].name}. ${(target.memories[p.id] ?? 0) <= -25 ? `${target.gender === 'F' ? 'Ela' : 'Ele'} ainda guarda rancor de uma escolha sua e parece ${target.gender === 'F' ? 'disposta' : 'disposto'} a cobrar a dívida.` : (target.memories[p.id] ?? 0) >= 25 ? `${target.gender === 'F' ? 'Ela' : 'Ele'} reconhece sua ajuda anterior e se aproxima com confiança.` : ''} ${target.personality === 'agressivo' ? (target.gender === 'F' ? 'A competidora parece hostil.' : 'O competidor parece hostil.') : target.personality === 'prudente' ? 'A pessoa observa você de longe, desconfiada.' : 'Há uma chance de diálogo antes que alguém se afaste.'}`,
        options: [
          { label: 'Propor uma aliança', hint: 'Carisma e reputação importam', effect: 'invite' },
          { label: 'Negociar uma troca de itens', hint: 'A troca exige recursos de ambos e confiança', effect: 'trade' },
          { label: 'Oferecer um recurso', hint: 'Ganha confiança, mas perde um item', effect: 'share' },
          { label: 'Atacar antes que se afaste', hint: 'Inicia um confronto arriscado', effect: 'challenge' },
          { label: 'Evitar contato', hint: 'Preserva recursos e evita o conflito', effect: 'ignore' },
        ],
      };
      return;
    }
    if (mode === 'social') {
      const target = partner ?? friend!;
      this.decision = {
        id: ++this.nextDecision,
        type: 'social',
        targetId: target.id,
        title: partner ? 'Decisão em dupla' : 'Conversa com um aliado',
        description: `${target.name} (${target.state.uf}) está ao seu lado em ${REGIONS[p.region].name}. O grupo precisa decidir como utilizar o tempo.`,
        options: [
          { label: 'Planejar uma rota segura', hint: 'Aumenta sua energia e a confiança', effect: 'bond' },
          { label: 'Explorar juntos', hint: 'Chance de encontrar um item; custa energia', effect: 'explore' },
          { label: 'Propor novos aliados', hint: 'Pode ampliar o grupo, até seis membros', effect: 'allies' },
        ],
      };
      return;
    }
    if (mode === 'supplies') {
      const scenes = [
        'um depósito abandonado',
        'rastros de uma entrega recente',
        'uma trilha até uma mochila perdida',
        'uma caixa presa entre pedras',
      ];
      this.decision = {
        id: ++this.nextDecision,
        type: 'supplies',
        title: 'Suprimentos à vista',
        description: `Você encontra ${this.pick(scenes)} em ${REGIONS[p.region].name}. O lugar pode ser perigoso.`,
        options: [
          { label: 'Investigar cuidadosamente', hint: 'Menos risco; chance de ganhar um item', effect: 'careful' },
          { label: 'Correr até os suprimentos', hint: 'Maior chance de itens, risco de ferimento', effect: 'rush' },
          { label: 'Deixar para trás e descansar', hint: 'Recupera energia, sem suprimentos', effect: 'avoid' },
        ],
      };
      return;
    }
    if (mode === 'travel') {
      this.decision = {
        id: ++this.nextDecision,
        type: 'travel',
        title: 'Escolha de caminho',
        description: `Em ${REGIONS[p.region].name}, você avista caminhos diferentes. Sua próxima rota poderá determinar quem encontrará.`,
        options: [
          { label: 'Usar um caminho discreto', hint: 'Menor exposição e consumo moderado de energia', effect: 'sneak' },
          { label: 'Atravessar para outra região', hint: 'Mais movimento, mais encontros', effect: 'move' },
          { label: 'Ficar escondido para descansar', hint: 'Recupera energia', effect: 'rest' },
        ],
      };
      return;
    }
    const hazards = [
      'sons de passos se aproximando',
      'uma nuvem de fumaça atrás das árvores',
      'um movimento inesperado na vegetação',
      'uma rota bloqueada e pegadas recentes',
    ];
    this.decision = {
      id: ++this.nextDecision,
      type: 'hazard',
      title: 'Perigo no caminho',
      description: `Você percebe ${this.pick(hazards)} em ${REGIONS[p.region].name}. É necessário reagir.`,
      options: [
        { label: 'Esconder-se e observar', hint: 'Agilidade ajuda a evitar dano', effect: 'hide' },
        { label: 'Avançar e investigar', hint: 'Ganha popularidade se der certo', effect: 'advance' },
        { label: 'Recuar para descansar', hint: 'Recupera energia, perde terreno', effect: 'withdraw' },
      ],
    };
  }
  private requestPartnerDefense(aggressor: Fighter): void {
    const partner = this.partner;
    if (!aggressor.alive || !partner.alive || !this.player.alive || this.player.region !== partner.region) return;
    this.lastPartnerDefenseTick = this.tick;
    this.decision = {
      id: ++this.nextDecision,
      type: 'defense',
      targetId: aggressor.id,
      title: `${partner.name} está sob ataque!`,
      description: `${aggressor.name} (${aggressor.state.uf}) investiu contra ${partner.name} em ${REGIONS[partner.region].name}. Você está junto e pode intervir antes da luta ser resolvida.`,
      options: [
        { label: 'Entrar na frente e defender', hint: 'Você corre risco, mas pode salvar seu parceiro', effect: 'protect' },
        { label: 'Ajudar os dois a fugir', hint: 'Agilidade e aliados aumentam a chance', effect: 'escapePartner' },
        { label: 'Deixar seu parceiro enfrentar', hint: 'A luta é resolvida sem sua intervenção', effect: 'standBack' },
      ],
    };
    this.log(
      'combat',
      'Parceiro em perigo',
      `${partner.name} (${partner.state.uf}) está sendo ${partner.gender === 'F' ? 'atacada' : 'atacado'} por ${aggressor.name} (${aggressor.state.uf}).`,
      `Você poderá ${partner.gender === 'F' ? 'protegê-la' : 'protegê-lo'}, ajudar a fugir ou não intervir.`,
      true,
    );
  }
  private resolvePartnerDefense(d: Decision, effect: string): void {
    const partner = this.partner,
      attacker = this.fighters.find(f => f.id === d.targetId),
      p = this.player;
    if (!partner.alive || !attacker?.alive || !p.alive || partner.region !== p.region) {
      this.minigameBoost = 0;
      return;
    }
    const boost = this.minigameBoost;
    this.minigameBoost = 0;
    if (effect === 'escapePartner') {
      const chance = clamp(65 + (p.stats.agilidade - attacker.stats.agilidade) * 0.65 + boost, 30, 96);
      if (this.rng() * 100 < chance) {
        this.moveGroup(p, this.nextRegion(p.region));
        p.energy = clamp(p.energy - 10);
        partner.energy = clamp(partner.energy - 10);
        this.protectedPartner++;
        this.log(
          'player',
          'Fuga em dupla',
          `Você retirou ${partner.name} da luta antes que alguém fosse ferido.`,
          'Sua intervenção salvou seu parceiro. Os dois deixaram a região juntos.',
          true,
        );
        return;
      }
      this.log('combat', 'Fuga impedida', `${attacker.name} bloqueou o caminho de vocês.`, 'A luta terá de ser resolvida.', true);
    }
    if (effect === 'protect') {
      const support = this.nearbySupport(p, attacker).length;
      const odds = clamp(65 + (p.stats.forca - attacker.stats.forca) * 0.6 + support * 5 + boost, 32, 96);
      if (this.rng() * 100 < odds) {
        attacker.health = clamp(attacker.health - this.between(18, 37));
        p.energy = clamp(p.energy - 9);
        p.health = clamp(p.health - this.between(0, 10));
        if (attacker.health <= 0)
          this.eliminate(attacker, `Foi ${attacker.gender === 'F' ? 'vencida' : 'vencido'} tentando atacar ${partner.name}.`, p);
        else this.moveGroup(attacker, this.nextRegion(attacker.region));
        this.protectedPartner++;
        this.friendship(partner, p, 7);
        this.remember(partner, p, 24);
        p.popularity = clamp(p.popularity + 7);
        this.log(
          'player',
          'Você protegeu seu parceiro',
          `${partner.name} sobreviveu à investida de ${attacker.name}.`,
          'Você tomou a frente, afastou o agressor e fortaleceu a confiança do grupo.',
          true,
        );
        return;
      }
      p.health = clamp(p.health - Math.round(this.between(9, 21) * this.rules.damageTaken));
      p.energy = clamp(p.energy - 12);
      this.log(
        'combat',
        'Sua defesa não bastou',
        `${attacker.name} superou sua tentativa de proteção.`,
        `Você ficou com ${p.health} de vida. ${partner.name} ainda precisa resistir.`,
        true,
      );
      if (p.health <= 0) {
        this.eliminate(p, `Foi ferido(a) tentando salvar ${partner.name}.`, attacker);
        return;
      }
    }
    const partnerPower = this.power(partner) + this.nearbySupport(partner, attacker).length * 6;
    const attackerPower = this.power(attacker) + this.nearbySupport(attacker, partner).length * 6;
    const won = this.rng() < partnerPower / (partnerPower + attackerPower);
    if (won) {
      attacker.health = clamp(attacker.health - this.between(15, 34));
      if (attacker.health <= 0)
        this.eliminate(attacker, `Foi ${attacker.gender === 'F' ? 'vencida' : 'vencido'} por ${partner.name}.`, partner);
      else this.moveGroup(attacker, this.nextRegion(attacker.region));
      this.log('combat', 'Parceiro resistiu', `${partner.name} conseguiu afastar ${attacker.name}.`, 'Seu parceiro continua vivo.', true);
    } else {
      const damage = this.between(24, 52);
      partner.health = clamp(partner.health - damage);
      if (partner.health <= 0) this.eliminate(partner, `Perdeu um confronto contra ${attacker.name}.`, attacker);
      else
        this.log(
          'combat',
          'Parceiro ferido',
          `${partner.name} sofreu ${damage} de dano durante a luta.`,
          `Restam ${partner.health} pontos de vida.`,
          true,
        );
    }
  }
  private requestCombat(enemy: Fighter, final = false): void {
    if (this.phase !== 'running' || !enemy.alive || !this.player.alive) return;
    this.decision = {
      id: ++this.nextDecision,
      type: final ? 'final' : 'combat',
      targetId: enemy.id,
      title: final ? 'O confronto decisivo!' : 'Um confronto começou',
      description: final
        ? `Você e ${enemy.name} (${enemy.state.uf}) são os dois últimos. A arena exige um confronto final, mesmo que exista amizade. Isso não é tratado como traição.`
        : `${enemy.name} (${enemy.state.uf}) cruzou seu caminho em ${REGIONS[this.player.region].name}. O confronto começa. Escolha sua estratégia.`,
      options: [
        { label: 'Atacar com tudo', hint: 'Maior chance de causar dano, mais exposição', effect: 'attack' },
        { label: 'Lutar com cautela', hint: 'Defende melhor e tenta vencer com segurança', effect: 'defend' },
        {
          label: 'Tentar fugir',
          hint: final ? 'O fechamento da arena dificulta a fuga' : 'A agilidade determina suas chances',
          effect: 'flee',
        },
        { label: 'Usar equipamento e avançar', hint: 'Consome item útil para aumentar suas chances', effect: 'gear' },
      ],
    };
  }
  private requestFinal(): void {
    if (this.player.alive && this.partner.alive && this.living.length === 2) this.requestCombat(this.partner, true);
  }

  resolve(index: number): void {
    this.resolvingChoice = true;
    try {
      this.resolveChoice(index);
    } finally {
      this.resolvingChoice = false;
    }
  }
  private resolveChoice(index: number): void {
    const d = this.decision;
    if (!d || this.phase === 'finished' || !this.player.alive) return;
    if (d.targetId && !this.fighters.some(f => f.id === d.targetId && f.alive)) {
      this.decision = null;
      return;
    }
    const opt = d.options[index] ?? d.options[0],
      p = this.player;
    this.decision = null;
    this.decisionsMade++;
    this.maxPopularity = Math.max(this.maxPopularity, p.popularity);
    const miniBonus = this.minigameBoost;
    if (d.type !== 'combat' && d.type !== 'final' && d.type !== 'defense') this.minigameBoost = 0;
    const success = (stat: Stat, base = 45) => this.rng() * 100 < clamp(base + (p.stats[stat] - 40) * 0.7 + miniBonus, 8, 95);
    if (d.type === 'opening') {
      if (opt.effect === 'escape') {
        this.moveGroup(p, this.between(1, 6));
        p.energy = clamp(p.energy - 7);
        this.log(
          'player',
          'Fuga bem-sucedida',
          `Você e ${this.partner.name} escaparam para ${REGIONS[p.region].name}.`,
          'Vocês deixaram o centro sem suprimentos, mas evitaram a primeira disputa.',
          true,
        );
      } else if (opt.effect === 'bag' || opt.effect === 'weapon') {
        const good = success('agilidade', opt.effect === 'weapon' ? 42 : 62);
        if (good) {
          const item = opt.effect === 'weapon' ? 'Faca' : 'Mochila';
          this.giveItem(p, item);
          this.log(
            'player',
            'Item conquistado',
            `Você conseguiu ${item.toLowerCase()} durante a abertura.`,
            `A escolha valeu a pena. ${this.partner.name} seguiu você para fora do núcleo.`,
            true,
          );
        } else {
          this.injure(p, this.between(10, 24), 'Sofreu ferimentos na disputa inicial.');
          this.log(
            'player',
            'Disputa arriscada',
            'Você escapou do centro, mas sofreu ferimentos.',
            'Os recursos foram perdidos durante a confusão.',
            true,
          );
        }
        this.moveGroup(p, this.between(1, 6));
      } else {
        const ok = success('carisma', 45);
        this.moveGroup(p, this.between(1, 6));
        p.popularity = clamp(p.popularity + (ok ? 8 : 2));
        this.log(
          'player',
          ok ? 'Boa primeira impressão' : 'Ninguém quis arriscar',
          ok ? 'Sua iniciativa chamou a atenção de outros competidores.' : 'Os outros preferiram fugir individualmente.',
          'Seu parceiro permaneceu com você.',
          true,
        );
      }
    } else if (d.type === 'combat' || d.type === 'final') this.resolveCombat(d, opt.effect);
    else if (d.type === 'defense') this.resolvePartnerDefense(d, opt.effect);
    else if (d.type === 'social') {
      const target = this.fighters.find(f => f.id === d.targetId);
      // Proteção dupla: nem a decisão antiga pode provocar interações com mortos.
      if (!target?.alive) {
        this.log('player', 'Encontro interrompido', 'O participante já foi eliminado e a ação foi cancelada.');
        return;
      }
      if (opt.effect === 'challenge') {
        this.friendship(target, p, -28);
        this.friendship(p, target, -20);
        this.remember(target, p, -55);
        p.popularity = clamp(p.popularity + 5);
        this.log(
          'combat',
          'Você iniciou um confronto',
          `${p.name} enfrentou ${target.name} (${target.state.uf}).`,
          'A agressão abalou o relacionamento e chamou a atenção do público.',
          true,
        );
        this.requestCombat(target);
        return;
      }
      if (opt.effect === 'trade') {
        if (!p.inventory.length || !target.inventory.length) {
          this.log('social', 'Troca não realizada', 'Um dos dois não possui recursos para negociar.');
          return;
        }
        const odds = clamp(48 + (target.relations[p.id] - 50) * 0.6 + (p.stats.carisma - 40) * 0.5, 15, 92);
        if (this.rng() * 100 < odds) {
          const [offered, received] = this.swapItems(p, target);
          this.trades++;
          this.friendship(target, p, 9);
          this.remember(target, p, 15);
          this.log(
            'social',
            'Troca concluída',
            `${p.name} entregou ${offered.toLowerCase()} e recebeu ${received.toLowerCase()} de ${target.name}.`,
            'Os inventários foram atualizados; a negociação fortaleceu a confiança.',
            true,
          );
        } else {
          this.friendship(target, p, -2);
          this.log('social', 'Negociação recusada', `${target.name} preferiu guardar seus equipamentos.`);
        }
        return;
      }
      if (opt.effect === 'ignore') {
        p.energy = clamp(p.energy + 5);
        this.log('player', 'Contato evitado', `Você evitou uma discussão com ${target.name}.`);
        return;
      }
      if (opt.effect === 'share') {
        if (p.inventory.length) {
          const item = p.inventory.shift()!;
          if (target.inventory.length < 3) this.giveItem(target, item);
          this.friendship(target, p, 22);
          this.friendship(p, target, 10);
          this.remember(target, p, 38);
          p.popularity = clamp(p.popularity + 9);
          this.log(
            'social',
            'Generosidade na arena',
            `Você entregou ${item.toLowerCase()} a ${target.name} (${target.state.uf}).`,
            'Sua popularidade aumentou e a confiança entre vocês cresceu.',
            true,
          );
        } else {
          this.friendship(target, p, 4);
          this.log('social', 'Boa intenção', `Você queria ajudar ${target.name}, mas não tinha itens para dividir.`);
        }
        return;
      }
      if (opt.effect === 'invite') {
        if (target.alliance === 1) {
          this.log('social', 'Aliados confirmados', `${target.name} já integra sua aliança.`);
        } else if (target.alliance !== null) {
          this.log('social', 'Compromisso anterior', `${target.name} já integra outra aliança.`);
        } else if (this.allianceMembers.length >= 6) {
          this.log('social', 'Grupo completo', 'A aliança já chegou ao limite de seis integrantes.');
        } else if (success('carisma', 45 + Math.round((target.relations[p.id] - 50) / 3))) {
          target.alliance = 1;
          this.remember(target, p, 20);
          this.friendship(target, p, 18);
          this.friendship(p, target, 12);
          p.popularity = clamp(p.popularity + 6);
          this.log(
            'social',
            'Aliança ampliada',
            `${target.name} (${target.state.uf}) decidiu se juntar a você.`,
            `Agora são ${this.allianceMembers.length} integrantes vivos na aliança.`,
            true,
          );
          this.partnerSays('newAlly');
        } else {
          this.friendship(target, p, -4);
          this.log('social', 'Convite recusado', `${target.name} não confia o suficiente em você para formar uma aliança.`);
        }
        return;
      }
      if (opt.effect === 'bond') {
        this.remember(target, p, 12);
        this.friendship(target, p, 6);
        this.friendship(p, target, 6);
        p.energy = clamp(p.energy + 8);
        target.energy = clamp(target.energy + 5);
        this.log(
          'social',
          'Estratégia compartilhada',
          `Você e ${target.name} planejaram como permanecer em segurança.`,
          `O grupo recuperou energia e fortaleceu sua confiança.`,
          true,
        );
      } else if (opt.effect === 'explore') {
        p.energy = clamp(p.energy - 9);
        target.energy = clamp(target.energy - 6);
        if (success('sobrevivencia', 62) && p.inventory.length < 3) {
          const item = this.pick(ITEMS);
          this.giveItem(p, item);
          this.friendship(target, p, 4);
          this.remember(target, p, 12);
          this.log(
            'resource',
            'Descoberta em equipe',
            `Com a ajuda de ${target.name}, você encontrou ${item.toLowerCase()}.`,
            'A exploração custou energia, mas forneceu um recurso útil.',
            true,
          );
        } else
          this.log(
            'social',
            'Exploração cansativa',
            `Você e ${target.name} exploraram a região sem achar nada.`,
            `Ambos perderam energia durante a busca.`,
          );
      } else if (opt.effect === 'allies') {
        const prospects = this.living.filter(f => f.id !== p.id && f.id !== target.id && f.alliance === null && f.region === p.region);
        const recruit = prospects.length ? this.pick(prospects) : null;
        if (recruit && success('carisma', 60) && this.allianceMembers.length < 6) {
          recruit.alliance = 1;
          this.friendship(recruit, p, 16);
          p.popularity = clamp(p.popularity + 6);
          this.log(
            'social',
            'Novo integrante na aliança',
            `${recruit.name} (${recruit.state.uf}) aceitou o convite.`,
            `A aliança agora tem ${this.allianceMembers.length} membros vivos.`,
            true,
          );
        } else this.log('social', 'Proposta sem resultado', 'Nenhum novo participante aceitou entrar na aliança.');
      }
    } else if (d.type === 'team') {
      const foe = this.fighters.find(f => f.id === d.targetId);
      if (!foe?.alive) return;
      const friends = this.allianceMembers.length;
      const enemies = foe.alliance === null ? 1 : this.living.filter(f => f.alliance === foe.alliance && f.region === foe.region).length;
      if (opt.effect === 'teamRetreat') {
        const from = p.region;
        this.moveGroup(p, this.nextRegion(from));
        for (const a of this.allianceMembers) a.energy = clamp(a.energy - 8);
        this.log(
          'social',
          'Retirada coordenada',
          `Sua aliança deixou ${REGIONS[from].name} sem perder integrantes.`,
          `${friends} competidores se deslocaram juntos para ${REGIONS[p.region].name}.`,
          true,
        );
      } else if (opt.effect === 'teamTalk') {
        const odds = clamp(38 + (p.stats.carisma - 40) * 0.6 + (foe.relations[p.id] - 45) * 0.4 + (friends - enemies) * 3, 16, 88);
        if (this.rng() * 100 < odds) {
          this.friendship(foe, p, 9);
          this.friendship(p, foe, 4);
          this.remember(foe, p, 12);
          this.log(
            'social',
            'Passagem negociada',
            `A aliança de ${foe.name} aceitou deixar o grupo passar.`,
            'Os dois grupos evitaram baixas e a relação melhorou.',
            true,
          );
        } else {
          p.energy = clamp(p.energy - 8);
          this.moveGroup(p, this.nextRegion(p.region));
          this.log(
            'combat',
            'Negociação fracassou',
            `${foe.name} recusou a proposta. Sua aliança recuou.`,
            'A retirada custou energia, mas evitou um conflito imediato.',
            true,
          );
        }
      } else if (opt.effect === 'teamHold') {
        for (const a of this.allianceMembers) a.energy = clamp(a.energy + 11);
        this.log(
          'social',
          'Linha defensiva',
          `Sua equipe manteve a posição diante de ${foe.name}.`,
          'O grupo recuperou energia e evitou o confronto desta vez.',
          true,
        );
      } else {
        this.teamBattles++;
        const odds = clamp(53 + (friends - enemies) * 8 + (p.stats.inteligencia - 40) * 0.55 + miniBonus, 25, 92);
        if (this.rng() * 100 < odds) {
          const damage = this.between(15, 31);
          foe.health = clamp(foe.health - damage);
          p.popularity = clamp(p.popularity + 7);
          this.moveGroup(foe, this.nextRegion(foe.region));
          this.log(
            'combat',
            'Emboscada em equipe',
            `${friends} aliados afastaram o grupo de ${foe.name}.`,
            `${foe.name} perdeu ${damage} de vida e recuou com sua aliança.`,
            true,
          );
        } else {
          const damage = this.between(5, 17);
          p.health = clamp(p.health - damage, 1, 100);
          this.moveGroup(p, this.nextRegion(p.region));
          this.log(
            'combat',
            'Emboscada frustrada',
            `O grupo rival reagiu. Você sofreu ${damage} de dano e recuou com seus aliados.`,
            'Os grupos se separaram; não houve eliminação nesta troca.',
            true,
          );
        }
      }
    } else if (d.type === 'camp') {
      this.campVisits++;
      const members = this.allianceMembers.length ? this.allianceMembers : [p];
      if (opt.effect === 'campRest') {
        for (const f of members) {
          f.energy = clamp(f.energy + 29);
          if (f.health < 75) f.health = clamp(f.health + 7);
        }
        this.log(
          'player',
          'Acampamento protegido',
          `${members.length} integrante(s) descansaram e recuperaram energia.`,
          'A vigília foi dividida entre o grupo; a recuperação foi aplicada a todos.',
          true,
        );
        this.partnerSays('night');
      } else if (opt.effect === 'campWatch') {
        for (const f of members) f.energy = clamp(f.energy + 9);
        const scout = this.living.find(f => f.id !== p.id && f.region === p.region && f.alliance !== p.alliance);
        if (scout) {
          p.intel[scout.id] = this.tick;
          this.intelDiscovered++;
        }
        this.log(
          'social',
          'Vigília noturna',
          scout ? `Seu grupo identificou movimentações de ${scout.name} (${scout.state.uf}).` : 'A vigília não encontrou ameaças.',
          'Os integrantes recuperaram um pouco de energia; dados descobertos foram adicionados ao dossiê.',
          true,
        );
      } else {
        p.energy = clamp(p.energy - 4);
        this.log('player', 'Marcha contínua', 'Você escolheu manter o grupo em movimento.');
      }
    } else if (d.type === 'biome') {
      this.biomeActions++;
      const region = p.region;
      if (opt.effect === 'biomeUse') {
        const stat: Stat = ['agilidade', 'sobrevivencia', 'sobrevivencia', 'agilidade', 'sobrevivencia', 'agilidade', 'agilidade'][
          region
        ] as Stat;
        if (success(stat, 63)) {
          p.energy = clamp(p.energy + 17);
          p.popularity = clamp(p.popularity + 4);
          this.log(
            'player',
            'Terreno aproveitado',
            `Você encontrou uma rota favorável em ${REGIONS[region].name}.`,
            'Sua energia e popularidade aumentaram por uma ação adequada ao bioma.',
            true,
          );
        } else {
          p.energy = clamp(p.energy - 10);
          this.log('world', 'Travessia difícil', `O terreno de ${REGIONS[region].name} consumiu parte da sua energia.`);
        }
      } else if (opt.effect === 'biomeScout') {
        const targets = this.living.filter(f => f.id !== p.id && f.region === region);
        if (targets.length) {
          const found = this.pick(targets);
          p.intel[found.id] = this.tick;
          this.intelDiscovered++;
          this.log(
            'player',
            'Rastros reconhecidos',
            `Você identificou rastros de ${found.name} (${found.state.uf}).`,
            'A informação ficou registrada e pode ser compartilhada com a aliança.',
            true,
          );
        } else this.log('player', 'Setor aparentemente vazio', 'Não foram encontrados rastros recentes.');
      } else {
        p.energy = clamp(p.energy + 16);
        this.log('player', 'Descanso discreto', `Você descansou em ${REGIONS[region].name}.`);
      }
    } else if (d.type === 'intel') {
      if (opt.effect === 'intelShare') {
        const target = this.living.find(f => f.id !== p.id && f.alliance !== p.alliance && f.region === p.region);
        if (target) {
          p.intel[target.id] = this.tick;
          this.intelDiscovered++;
        }
        for (const ally of this.allianceMembers) {
          this.shareIntel(p, ally);
          this.friendship(ally, p, 3);
        }
        this.log(
          'social',
          'Relatório compartilhado',
          target ? `O grupo identificou ${target.name} (${target.state.uf}).` : 'O grupo compartilhou os rastros já conhecidos.',
          'As informações agora pertencem a todos os membros da aliança.',
          true,
        );
      } else if (opt.effect === 'intelTrade') {
        const ally = this.allianceMembers.find(f => f.id !== p.id && f.inventory.length > 0);
        if (ally && p.inventory.length) {
          const [a, b] = this.swapItems(p, ally);
          this.trades++;
          this.friendship(ally, p, 5);
          this.log(
            'social',
            'Troca entre aliados',
            `Você trocou ${a.toLowerCase()} por ${b.toLowerCase()} com ${ally.name}.`,
            'Os dois inventários foram alterados e a aliança ficou mais próxima.',
            true,
          );
        } else this.log('social', 'Sem troca possível', 'Não havia equipamentos disponíveis dos dois lados.');
      } else {
        p.energy = clamp(p.energy + 5);
        this.log('player', 'Silêncio estratégico', 'O grupo continuou sem se expor.');
      }
    } else if (d.type === 'supplies') {
      if (opt.effect === 'avoid') {
        p.energy = clamp(p.energy + 9);
        this.log('player', 'Desvio seguro', 'Você evitou uma área que parecia arriscada.');
      } else if (success('sobrevivencia', opt.effect === 'rush' ? 72 : 54) && p.inventory.length < 3) {
        const item = this.pick(ITEMS);
        this.giveItem(p, item);
        this.log(
          'resource',
          'Recursos encontrados',
          `Você conseguiu ${item.toLowerCase()} na região.`,
          `O recurso foi guardado em seu inventário.`,
          true,
        );
      } else {
        if (opt.effect === 'rush') this.injure(p, this.between(4, 15), 'Ferimento durante a busca por recursos.');
        this.log('resource', 'Busca frustrada', 'Não foi possível obter suprimentos desta vez.');
      }
    } else if (d.type === 'travel') {
      if (opt.effect === 'rest') {
        p.energy = clamp(p.energy + 25);
        this.log('player', 'Pausa para descansar', 'Você recuperou energia antes de continuar.');
      } else {
        const before = p.region;
        this.moveGroup(p, this.nextRegion(before));
        this.log(
          'player',
          'Mudança de região',
          `Você seguiu para ${REGIONS[p.region].name}.`,
          this.partner.alive && this.partner.region === p.region ? 'Seu parceiro seguiu a mesma rota.' : 'Você prosseguiu sem o parceiro.',
          true,
        );
        p.energy = clamp(p.energy - (opt.effect === 'move' ? 12 : 4));
        if (opt.effect === 'sneak') p.popularity = clamp(p.popularity + 2);
      }
    } else if (d.type === 'hazard') {
      if (opt.effect === 'withdraw') {
        p.energy = clamp(p.energy + 15);
        this.log('player', 'Retirada prudente', 'Você se afastou e recuperou parte da energia.');
      } else if (success(opt.effect === 'hide' ? 'agilidade' : 'inteligencia', 55)) {
        p.popularity = clamp(p.popularity + (opt.effect === 'advance' ? 7 : 2));
        this.log(
          'player',
          'Perigo superado',
          opt.effect === 'advance' ? 'Você investigou a ameaça e atraiu a atenção da audiência.' : 'Você se escondeu e evitou ferimentos.',
          `Popularidade atual: ${p.popularity}/100.`,
          true,
        );
      } else {
        this.injure(p, this.between(3, 13), 'Um perigo ambiental causou ferimentos.');
        this.log('world', 'O terreno cobrou seu preço', 'Você sofreu um pequeno ferimento durante a movimentação.');
      }
    }
    if (p.alive && p.inventory.includes('Kit médico') && p.health <= 45) {
      const heal = this.rules.medkit;
      p.health = clamp(p.health + heal);
      p.inventory.splice(p.inventory.indexOf('Kit médico'), 1);
      this.log('resource', 'Kit médico utilizado', `Você recuperou ${heal} pontos de vida automaticamente.`);
    }
    this.maxPopularity = Math.max(this.maxPopularity, p.popularity);
    if (this.living.length === 1) this.finish();
  }
  private resolveCombat(d: Decision, effect: string): void {
    const p = this.player,
      enemy = this.fighters.find(f => f.id === d.targetId);
    if (!enemy?.alive || !p.alive) return;
    const final = d.type === 'final';
    this.markConflict(p.region);
    let gearBoost = 0;
    if (effect === 'gear') {
      const item = ['Faca', 'Bastão', 'Corda', 'Mochila'].find(x => p.inventory.includes(x));
      if (item) {
        gearBoost = item === 'Faca' ? 13 : item === 'Bastão' ? 10 : 7;
        this.wearItem(p, item);
        this.log(
          'resource',
          'Equipamento usado',
          `Você utilizou ${item.toLowerCase()} durante o confronto.`,
          'O equipamento alterou sua chance de sucesso. Itens improvisados são consumidos.',
        );
      } else this.log('combat', 'Sem equipamento adequado', 'Você tentou improvisar, mas não possuía um item útil.');
    }
    const playerSupport = this.nearbySupport(p, enemy).length;
    const enemySupport = this.nearbySupport(enemy, p).length;
    if (effect === 'flee' && !final) {
      // Fugir com energia baixa é mais difícil, e toda fuga tem um custo.
      const tired = p.energy < 35 ? 12 : 0;
      const chance = clamp(
        this.rules.fleeBase + (p.stats.agilidade - enemy.stats.agilidade) * 0.65 + playerSupport * 4 - enemySupport * 4 - tired,
        30,
        92,
      );
      if (this.rng() * 100 < chance) {
        const previous = p.region;
        this.moveGroup(p, this.nextRegion(previous));
        p.energy = clamp(p.energy - 14);
        const graze = Math.round(this.between(0, 10) * this.rules.damageTaken);
        p.health = clamp(p.health - graze, 1, 100);
        p.popularity = clamp(p.popularity - 2);
        this.log(
          'combat',
          'Retirada bem-sucedida',
          `Você escapou de ${enemy.name} (${enemy.state.uf}).`,
          `Você se deslocou para ${REGIONS[p.region].name}. ${graze > 0 ? `Levou um golpe de raspão (${graze} de vida) e` : 'Você'} gastou energia na corrida; o público vaiou a retirada.`,
          true,
        );
        return;
      }
      this.log(
        'combat',
        'Retirada bloqueada',
        `${enemy.name} impediu sua fuga. Você precisou se defender.`,
        'O adversário fechou sua rota de saída. Você ainda pode sobreviver ao combate.',
      );
    }
    // Cada habilidade investida conta. Jogar defensivamente é viável; atacar traz maior risco e recompensa.
    const fightingSkill = p.stats.forca * 0.48 + p.stats.agilidade * 0.32 + p.stats.inteligencia * 0.2;
    const foeSkill = enemy.stats.forca * 0.48 + enemy.stats.agilidade * 0.32 + enemy.stats.inteligencia * 0.2;
    const healthEdge = (p.health - enemy.health) * 0.1;
    const itemEdge =
      (p.inventory.includes('Faca') ? 8 : 0) +
      (p.inventory.includes('Bastão') ? 5 : 0) -
      (enemy.inventory.includes('Faca') ? 8 : 0) -
      (enemy.inventory.includes('Bastão') ? 5 : 0);
    // Atacar elimina com mais frequência; cautela reduz o dano; equipamento soma o bônus do item.
    const tactical = effect === 'defend' ? 8 : effect === 'attack' ? 7 : effect === 'gear' ? (gearBoost > 0 ? 4 : 7) : -3;
    const winChance = clamp(
      this.rules.combatBase +
        (fightingSkill - foeSkill) * 0.6 +
        healthEdge +
        itemEdge +
        tactical +
        (playerSupport - enemySupport) * 5 +
        this.minigameBoost +
        gearBoost,
      22,
      this.rules.combatCap,
    );
    this.minigameBoost = 0;
    if (playerSupport > 0) {
      this.teamBattles++;
      this.protectedByAllies += playerSupport;
    }
    if (playerSupport > 0)
      this.log(
        'social',
        'Seus aliados tomam posição',
        `${playerSupport} aliado(s) próximo(s) ajudam a proteger sua retaguarda.`,
        `A presença do grupo elevou sua chance de vencer o confronto.`,
      );
    if (enemySupport > 0)
      this.log(
        'combat',
        'O adversário não está sozinho',
        `${enemySupport} aliado(s) de ${enemy.name} participam da disputa.`,
        `A proteção do grupo rival torna o combate mais arriscado.`,
      );
    let playerWins = this.rng() * 100 < winChance;
    // O parceiro tem oportunidade real de entrar na luta e virar uma derrota.
    if (
      !playerWins &&
      !final &&
      this.partner.alive &&
      this.partner.region === p.region &&
      this.partner.alliance === p.alliance &&
      enemy.id !== this.partner.id
    ) {
      const rescueChance = clamp(
        26 + this.rules.partnerRescue + (this.partner.stats.forca - 35) * 0.5 + (this.partner.energy - 50) * 0.15,
        12,
        55,
      );
      if (this.rng() * 100 < rescueChance) {
        playerWins = true;
        this.partnerRescues++;
        this.partner.energy = clamp(this.partner.energy - 13);
        this.remember(p, this.partner, 20);
        this.rescuedBy.push(this.partner.id);
        this.log(
          'player',
          `${this.partner.name} entrou na luta!`,
          `Seu parceiro impediu a derrota contra ${enemy.name}.`,
          'A intervenção mudou o rumo do confronto e custou energia ao parceiro.',
          true,
        );
        this.partnerSays('rescued', true);
      }
    }
    if (playerWins) {
      if (enemy.id === this.rivalId) {
        this.revengeCount++;
        this.rivalId = '';
        p.popularity = clamp(p.popularity + 10);
        this.audienceReact(`${p.name} superou um rival importante. A plateia reage ao desfecho.`);
      }
      const damage = this.between(effect === 'attack' ? 5 : 3, effect === 'attack' ? 16 : 12);
      p.health = clamp(p.health - damage);
      p.energy = clamp(p.energy - 7);
      if (final || enemy.health <= 50 || (effect === 'attack' && this.rng() < 0.65)) {
        this.eliminate(enemy, `Foi ${enemy.gender === 'F' ? 'vencida' : 'vencido'} ${scenery(this.pickFn, p.region)}.`, p);
        this.log(
          'combat',
          'Você venceu o confronto',
          playerVictory(this.pickFn, enemy),
          `Você sofreu ${damage} de dano e agora tem ${p.health} de vida.`,
          true,
        );
        if (!final) this.partnerSays('victory');
      } else {
        enemy.health = clamp(enemy.health - this.between(25, 40), 1, 100);
        this.moveGroup(enemy, (enemy.region % 6) + 1);
        this.log(
          'combat',
          'Adversário recuou',
          `${enemy.name} fugiu após perder o confronto.`,
          `Você sofreu ${damage} de dano, mas manteve sua posição.`,
          true,
        );
      }
    } else {
      const damage = Math.round(this.between(effect === 'defend' ? 10 : 18, effect === 'defend' ? 22 : 30) * this.rules.damageTaken);
      p.health = clamp(p.health - damage);
      p.energy = clamp(p.energy - 10);
      // Perder uma rodada não significa morrer instantaneamente: a condição física deve justificar a eliminação.
      if (final || p.health <= 0) {
        this.eliminate(
          p,
          final
            ? `Perdeu o confronto decisivo contra ${enemy.name} (${enemy.state.uf}).`
            : `Foi ${p.gender === 'F' ? 'derrotada' : 'derrotado'} por ${enemy.name} (${enemy.state.uf}) ${scenery(this.pickFn, p.region)}.`,
          enemy,
        );
      } else {
        const oldRegion = p.region;
        this.moveGroup(p, this.nextRegion(oldRegion));
        this.log(
          'combat',
          'Você escapou ferido',
          `${enemy.name} venceu a troca de golpes. Você recuou.`,
          `Você perdeu ${damage} de vida, está com ${p.health}/100 e recuou para ${REGIONS[p.region].name}.`,
          true,
        );
        if (p.health < 45) this.partnerSays('hurt');
      }
    }
    if (this.living.length === 1) this.finish();
  }
}
