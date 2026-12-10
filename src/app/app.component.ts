import { Component, HostListener, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ArenaAudio } from './arena-audio';
import {
  ArenaEngine,
  STATES,
  REGIONS,
  STAT_KEYS,
  STAT_LABEL,
  DIFFICULTIES,
  Stat,
  Gender,
  FeedEntry,
  Fighter,
  RecordEntry,
  ReadingMode,
  Difficulty,
} from './engine';
import { dailyCode, normalizeArenaCode } from './rng';

const PREFS_KEY = 'arena-brasil-prefs-v1';
/** Partida em andamento, salva para continuar depois de recarregar a página. */
const SAVE_KEY = 'arena-brasil-save-v1';
type GameMode = 'livre' | 'diario' | 'codigo';
interface SavedGame {
  engine: Record<string, unknown>;
  realSeconds: number;
  speed: number;
  savedAt: string;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnDestroy {
  engine = new ArenaEngine();
  readonly states = STATES;
  readonly regions = REGIONS;
  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABEL;
  readonly genders = [
    { value: 'M', label: 'Masculino' },
    { value: 'F', label: 'Feminino' },
  ];
  name = '';
  gender: Gender = 'M';
  age = 24;
  uf = 'SP';
  attributes: Record<Stat, number> = { forca: 10, agilidade: 10, inteligencia: 10, sobrevivencia: 10, carisma: 10 };
  readonly attributeBudget = 50;
  speed = 1;
  paused = false;
  filter = 'all';
  activeTab = 'inventory';
  expanded = new Set<number>();
  realSeconds = 0;
  choiceLeft = 12;
  helpOpen = false;
  introPlaying = false;
  readonly feedFilters = [
    { id: 'all', label: 'Todos' },
    { id: 'player', label: 'Você' },
    { id: 'alert', label: 'Eliminações' },
    { id: 'combat', label: 'Confrontos' },
    { id: 'social', label: 'Alianças' },
    { id: 'sponsor', label: 'Patrocínios' },
  ];
  private interval?: ReturnType<typeof setInterval>;
  private introTimeout?: ReturnType<typeof setTimeout>;
  private actionTicks = 0;
  readonly audio = new ArenaAudio();
  records: RecordEntry[] = [];
  private savedEnding = false;
  get stateRecords(): { uf: string; wins: number; games: number; best: number }[] {
    const rows = new Map<string, { uf: string; wins: number; games: number; best: number }>();
    for (const record of this.records) {
      const uf = record.playerState ?? record.state;
      const row = rows.get(uf) ?? { uf, wins: 0, games: 0, best: 54 };
      row.games++;
      if (record.position === 1) row.wins++;
      row.best = Math.min(row.best, record.position);
      rows.set(uf, row);
    }
    return [...rows.values()].sort((a, b) => b.wins - a.wins || a.best - b.best || b.games - a.games);
  }
  get topRecord(): RecordEntry | null {
    return this.records.length ? [...this.records].sort((a, b) => a.position - b.position || b.kills - a.kills)[0] : null;
  }
  private loadRecords(): void {
    try {
      const raw = localStorage.getItem('arena-brasil-records-v1');
      this.records = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(this.records)) this.records = [];
    } catch {
      this.records = [];
    }
  }
  private saveFinal(): void {
    if (this.savedEnding || this.engine.phase !== 'finished') return;
    this.savedEnding = true;
    const r = this.engine.resultStats;
    const entry: RecordEntry = {
      playerState: this.engine.player.state.uf,
      playerName: this.engine.player.name,
      durationDays: this.engine.day,
      date: new Date().toLocaleDateString('pt-BR'),
      winner: r.winner?.name ?? '—',
      state: r.winner?.state.uf ?? '—',
      position: r.position,
      kills: r.kills,
      decisions: r.decisions,
      maxPopularity: r.maxPopularity,
      rescues: r.partnerRescues + r.protectedPartner,
      elapsed: this.realSeconds,
      achievements: [...this.engine.achievements],
      difficulty: this.engine.difficulty,
      seedCode: this.engine.seedCode,
      daily: this.engine.daily,
    };
    this.records.unshift(entry);
    this.records = this.records.slice(0, 30);
    try {
      localStorage.setItem('arena-brasil-records-v1', JSON.stringify(this.records));
    } catch {}
    this.clearSave();
  }
  confirmingClear = false;
  // Confirmação em dois toques na própria interface, sem diálogo bloqueante do navegador.
  clearRecords(): void {
    if (!this.confirmingClear) {
      this.confirmingClear = true;
      setTimeout(() => (this.confirmingClear = false), 4000);
      return;
    }
    this.confirmingClear = false;
    this.records = [];
    try {
      localStorage.removeItem('arena-brasil-records-v1');
    } catch {}
  }
  selectedRegion = 0;
  selectedFighterId = '';
  readonly arenaSectors = [
    { region: 1, label: 'FLORESTA', path: 'M300 250 L300 38 A212 212 0 0 1 483.6 144 Z', x: 390, y: 99 },
    { region: 2, label: 'SERTÃO', path: 'M300 250 L483.6 144 A212 212 0 0 1 483.6 356 Z', x: 487, y: 250 },
    { region: 3, label: 'CERRADO', path: 'M300 250 L483.6 356 A212 212 0 0 1 300 462 Z', x: 395, y: 406 },
    { region: 4, label: 'PÂNTANOS', path: 'M300 250 L300 462 A212 212 0 0 1 116.4 356 Z', x: 203, y: 406 },
    { region: 5, label: 'SERRA', path: 'M300 250 L116.4 356 A212 212 0 0 1 116.4 144 Z', x: 113, y: 250 },
    { region: 6, label: 'PLANÍCIES', path: 'M300 250 L116.4 144 A212 212 0 0 1 300 38 Z', x: 210, y: 99 },
  ];
  private lastSoundEvent = -1;
  miniActive = false;
  miniType: 'click' | 'velha' | 'precision' = 'click';
  miniTicks = 7;
  miniHits = 0;
  miniGoal = 9;
  miniBoard: string[] = Array(9).fill('');
  miniChoice = 0;
  miniNotice = '';
  miniStarted = 0;
  miniPrecision = 0;
  private lastMiniDecision = -1;
  get miniAvailable(): boolean {
    const d = this.engine.decision;
    return (
      !!d &&
      this.engine.phase === 'running' &&
      !this.miniActive &&
      this.lastMiniDecision !== d.id &&
      (d.type === 'combat' ||
        d.type === 'final' ||
        d.type === 'defense' ||
        (this.engine.miniGamesPlayed < 5 && ['supplies', 'hazard', 'travel', 'biome'].includes(d.type)))
    );
  }
  beginMini(index: number): void {
    if (!this.miniAvailable || this.engine.currentEvent) return;
    this.miniActive = true;
    this.miniChoice = index;
    this.lastMiniDecision = this.engine.decision!.id;
    this.miniType = ['combat', 'final', 'defense'].includes(this.engine.decision!.type)
      ? 'precision'
      : this.engine.miniGamesPlayed % 2 === 0
        ? 'click'
        : 'velha';
    this.miniHits = 0;
    this.miniTicks = 7;
    this.miniGoal = 9 + Math.min(6, this.engine.miniGamesPlayed * 2);
    this.miniBoard = Array(9).fill('');
    this.miniNotice = '';
    this.miniStarted = Date.now();
    this.miniPrecision = 0;
  }
  stopPrecision(): void {
    if (!this.miniActive || this.miniType !== 'precision') return;
    const period = Math.max(800, 1500 - this.engine.miniGamesPlayed * 65);
    const cycle = ((Date.now() - this.miniStarted) % (period * 2)) / period;
    this.miniPrecision = Math.round((cycle <= 1 ? cycle : 2 - cycle) * 100);
    const deviation = Math.abs(this.miniPrecision - 50);
    this.finishMini(deviation <= 19);
  }
  get precisionDuration(): number {
    return Math.max(800, 1500 - this.engine.miniGamesPlayed * 65);
  }
  hitTarget(): void {
    if (!this.miniActive || this.miniType !== 'click') return;
    this.miniHits++;
    if (this.miniHits >= this.miniGoal) this.finishMini(true);
  }
  private lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];
  private boardWin(mark: string): boolean {
    return this.lines.some(line => line.every(i => this.miniBoard[i] === mark));
  }
  markCell(index: number): void {
    if (!this.miniActive || this.miniType !== 'velha' || this.miniBoard[index]) return;
    this.miniBoard[index] = 'X';
    if (this.boardWin('X')) {
      this.finishMini(true);
      return;
    }
    if (this.miniBoard.every(Boolean)) {
      this.finishMini(false);
      return;
    }
    const free = this.miniBoard.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
    let chosen = -1;
    // A IA fica mais atenta conforme o número de minigames completados.
    if (this.engine.miniGamesPlayed >= 2) {
      for (const mark of ['O', 'X']) {
        for (const i of free) {
          this.miniBoard[i] = mark;
          const win = this.boardWin(mark);
          this.miniBoard[i] = '';
          if (win) {
            chosen = i;
            break;
          }
        }
        if (chosen >= 0) break;
      }
    }
    if (chosen < 0 && this.engine.miniGamesPlayed >= 1 && free.includes(4)) chosen = 4;
    if (chosen < 0) chosen = free[Math.floor(Math.random() * free.length)];
    this.miniBoard[chosen] = 'O';
    if (this.boardWin('O') || this.miniBoard.every(Boolean)) this.finishMini(false);
  }
  finishMini(won: boolean): void {
    if (!this.miniActive) return;
    this.miniActive = false;
    this.engine.setMinigameResult(won);
    this.engine.log(
      'player',
      won ? 'Desafio concluído' : 'Desafio não concluído',
      won
        ? 'Você ganhou uma vantagem para a próxima ação e chamou a atenção do público.'
        : 'Você não conseguiu a vantagem; sua escolha ainda será executada.',
      won ? 'A preparação adicional aumenta sua chance de sucesso na decisão escolhida.' : 'A dificuldade aumenta a pressão da arena.',
    );
    this.engine.resolve(this.miniChoice);
    this.saveFinal();
    this.updateMusic();
    this.syncSound();
  }
  get endStats() {
    return this.engine.resultStats;
  }
  get highlights() {
    return this.engine.duelHighlights.slice(0, 3);
  }
  wear(f: Fighter, item: string): number {
    return this.engine.getWear(f, item);
  }
  participantTitle(f: Fighter): string {
    return f.nickname || 'Competidor';
  }
  intelligence(f: Fighter): string {
    const player = this.fighter;
    return player?.intel[f.id] !== undefined
      ? `Rastros detectados · dia ${this.getDay(player.intel[f.id])}`
      : 'Sem observações compartilhadas';
  }
  get latestMovements() {
    return this.engine.recentMovements.filter(m => this.engine.tick - m.tick <= 12).slice(0, 3);
  }
  get combatSectors(): number[] {
    return Object.keys(this.engine.conflictSectors)
      .map(Number)
      .filter(i => this.engine.conflictSectors[i] >= this.engine.tick);
  }
  get fireSectors(): number[] {
    return this.engine.activeIncidents.filter(e => e.kind === 'fire').map(e => e.region);
  }
  get floodSectors(): number[] {
    return this.engine.activeIncidents.filter(e => e.kind === 'flood').map(e => e.region);
  }
  get dropSectors(): number[] {
    return this.engine.activeIncidents.filter(e => e.kind === 'drop').map(e => e.region);
  }
  get deathSectors(): number[] {
    return Object.keys(this.engine.eliminatedSectors)
      .map(Number)
      .filter(i => this.engine.eliminatedSectors[i] >= this.engine.tick);
  }
  get regionCombatLabels(): string {
    return this.combatSectors.map(i => this.regions[i]?.name).join(' • ');
  }

  readingMode: ReadingMode = 'essential';
  readonly readingModes: { id: ReadingMode; label: string; hint: string }[] = [
    { id: 'essential', label: 'Essencial', hint: 'Pausa só no que envolve você, seu parceiro e nos grandes marcos' },
    { id: 'minimal', label: 'Direto', hint: 'Pausa apenas na sua própria história; o resto vai para o feed' },
    { id: 'all', label: 'Completo', hint: 'Cada boletim da arena precisa ser confirmado (modo clássico)' },
  ];
  shareNotice = '';

  readonly difficulties = (Object.keys(DIFFICULTIES) as Difficulty[]).map(id => ({ id, ...DIFFICULTIES[id] }));
  difficulty: Difficulty = 'normal';
  gameMode: GameMode = 'livre';
  arenaCode = '';
  readonly todayCode = dailyCode();
  savedGame: SavedGame | null = null;
  private saveDirty = false;
  private lastSaveAt = 0;

  constructor() {
    this.loadRecords();
    this.loadPrefs();
    this.loadSave();
    // Link compartilhado com ?arena=CODIGO abre direto o modo "código de amigo".
    try {
      const shared = normalizeArenaCode(new URLSearchParams(location.search).get('arena') ?? '');
      if (shared) {
        this.arenaCode = shared;
        this.gameMode = shared === this.todayCode ? 'diario' : 'codigo';
      }
    } catch {}
    this.interval = setInterval(() => this.heartbeat(), 1000);
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.flushSave);
      document.addEventListener('visibilitychange', this.flushSave);
    }
  }
  private readonly flushSave = () => this.persistGame(true);

  // ——— Salvar e continuar ———
  private loadSave(): void {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      const data = raw ? (JSON.parse(raw) as SavedGame) : null;
      this.savedGame = data && ArenaEngine.restore(data.engine) ? data : null;
      if (!this.savedGame && raw) localStorage.removeItem(SAVE_KEY);
    } catch {
      this.savedGame = null;
    }
  }
  /** Grava a partida em andamento (no máximo a cada 2 s, ou imediatamente com force). */
  private persistGame(force = false): void {
    const phase = this.engine.phase;
    if (phase === 'setup' || phase === 'finished') return;
    if (!force && (!this.saveDirty || Date.now() - this.lastSaveAt < 2000)) return;
    try {
      const data: SavedGame = {
        engine: this.engine.snapshot(),
        realSeconds: this.realSeconds,
        speed: this.speed,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      this.saveDirty = false;
      this.lastSaveAt = Date.now();
    } catch {
      /* armazenamento cheio ou bloqueado: o jogo segue sem salvar */
    }
  }
  private clearSave(): void {
    this.savedGame = null;
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {}
  }
  get savedSummary(): string {
    const e = this.savedGame?.engine as
      { fighters?: Fighter[]; playerId?: string; tick?: number; daily?: boolean; difficulty?: Difficulty } | undefined;
    const p = e?.fighters?.find(f => f.id === e.playerId);
    if (!e || !p) return '';
    const alive = e.fighters!.filter(f => f.alive).length;
    const day = Math.floor((12 * 60 + (e.tick ?? 0) * 8) / 1440) + 1;
    return `${p.name} (${p.state.uf}) · dia ${day} · ${alive} vivos · ${e.daily ? 'desafio do dia' : DIFFICULTIES[e.difficulty ?? 'normal'].label}${p.alive ? '' : ' · espectador'}`;
  }
  continueGame(): void {
    const restored = this.savedGame ? ArenaEngine.restore(this.savedGame.engine) : null;
    if (!restored) {
      this.clearSave();
      return;
    }
    this.engine = restored;
    this.readingMode = restored.readingMode;
    this.realSeconds = this.savedGame!.realSeconds ?? 0;
    this.speed = this.savedGame!.speed ?? 1;
    this.paused = false;
    this.introPlaying = false;
    this.savedEnding = false;
    this.miniActive = false;
    this.lastMiniDecision = -1;
    this.lastSoundEvent = -1;
    this.activeTab = 'inventory';
    this.filter = 'all';
    this.audio.start(false);
    this.updateMusic();
  }
  discardSave(): void {
    this.clearSave();
  }
  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
  }
  get codeValid(): boolean {
    return normalizeArenaCode(this.arenaCode).length >= 3;
  }
  /** Melhor colocação no desafio de hoje, se já jogado. */
  get todayBest(): RecordEntry | null {
    const today = this.records.filter(r => r.daily && r.seedCode === this.todayCode);
    return today.length ? today.reduce((best, r) => (r.position < best.position ? r : best)) : null;
  }
  private loadPrefs(): void {
    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
      if (['all', 'essential', 'minimal'].includes(prefs.readingMode)) this.readingMode = prefs.readingMode;
      if (typeof prefs.name === 'string') this.name = prefs.name;
      if (typeof prefs.uf === 'string' && STATES.some(s => s.uf === prefs.uf)) this.uf = prefs.uf;
      if (prefs.gender === 'M' || prefs.gender === 'F') this.gender = prefs.gender;
      if (prefs.muted === true) this.audio.setMuted(true);
      if (prefs.difficulty in DIFFICULTIES) this.difficulty = prefs.difficulty;
    } catch {
      /* preferências corrompidas são ignoradas */
    }
  }
  private savePrefs(): void {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          readingMode: this.readingMode,
          name: this.name,
          uf: this.uf,
          gender: this.gender,
          muted: this.audio.muted,
          difficulty: this.difficulty,
        }),
      );
    } catch {}
  }
  setReadingMode(mode: ReadingMode): void {
    this.readingMode = mode;
    if (this.engine.phase !== 'setup') {
      this.engine.readingMode = mode;
      if (mode !== 'all') this.engine.skipRoutineEvents();
    }
    this.savePrefs();
  }
  get pendingCount(): number {
    return this.engine.pendingEvents.length;
  }
  skipRoutine(): void {
    this.engine.skipRoutineEvents();
    this.syncSound();
  }

  /** Atalhos: Enter/Espaço confirmam boletins, 1–5 escolhem opções, P pausa, M silencia. */
  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.engine.phase === 'setup') {
      if (event.key === 'Enter' && this.canStart) {
        event.preventDefault();
        this.start();
      }
      return;
    }
    if (this.introPlaying && (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape')) {
      event.preventDefault();
      this.introPlaying = false;
      return;
    }
    if (this.miniActive) {
      if (this.miniType === 'precision' && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        this.stopPrecision();
      } else if (this.miniType === 'click' && event.key === ' ') {
        event.preventDefault();
        this.hitTarget();
      } else if (this.miniType === 'velha' && /^[1-9]$/.test(event.key)) {
        event.preventDefault();
        this.markCell(Number(event.key) - 1);
      }
      return;
    }
    if (this.currentEvent && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.acknowledgeEvent();
      return;
    }
    const decision = this.engine.decision;
    if (!this.currentEvent && decision && /^[1-9]$/.test(event.key)) {
      const index = Number(event.key) - 1;
      if (index < decision.options.length) {
        event.preventDefault();
        this.selectChoice(index);
      }
      return;
    }
    if (event.key === 'p' || event.key === 'P') {
      if (this.engine.phase !== 'finished') this.paused = !this.paused;
      return;
    }
    if (event.key === 'm' || event.key === 'M') {
      this.toggleAudio();
      return;
    }
  }

  get shareText(): string {
    const r = this.engine.resultStats,
      p = this.engine.player,
      w = r.winner;
    const head = this.engine.playerVictorious
      ? `🏆 Venci a ARENA BRASIL representando ${p.state.name}!`
      : `Fiquei em ${r.position}º lugar na ARENA BRASIL representando ${p.state.name}.`;
    const mode = this.engine.daily
      ? `Desafio do dia ${this.dailyLabel}`
      : `Dificuldade ${DIFFICULTIES[this.engine.difficulty].label} · arena ${this.engine.seedCode}`;
    const link = `${location.origin}${location.pathname}?arena=${encodeURIComponent(this.engine.seedCode)}`;
    return `${head}\n${mode}\n⚔ ${r.kills} eliminação(ões) · ⭐ popularidade máx. ${r.maxPopularity} · 🗓 ${r.days} dias\nVencedor(a): ${w?.name ?? '—'} (${w?.state.uf ?? '—'})${this.engine.achievements.length ? `\nConquistas: ${this.engine.achievements.join(', ')}` : ''}\nConsegue fazer melhor na mesma arena? ${link}`;
  }
  get dailyLabel(): string {
    const m = /^DIA-(\d{4})(\d{2})(\d{2})$/.exec(this.engine.seedCode || this.todayCode);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
  }
  async shareResult(): Promise<void> {
    const text = this.shareText;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Arena Brasil', text });
        this.shareNotice = 'Resultado compartilhado.';
        return;
      }
      await navigator.clipboard.writeText(text);
      this.shareNotice = 'Resultado copiado para a área de transferência.';
    } catch {
      this.shareNotice = 'Não foi possível compartilhar automaticamente.';
    }
  }
  ngOnDestroy(): void {
    window.removeEventListener('pagehide', this.flushSave);
    document.removeEventListener('visibilitychange', this.flushSave);
    if (this.interval) clearInterval(this.interval);
    if (this.introTimeout) clearTimeout(this.introTimeout);
    this.audio.stop();
  }
  get pointsRemaining(): number {
    return this.attributeBudget - STAT_KEYS.reduce((sum, key) => sum + Number(this.attributes[key] || 0), 0);
  }
  get canStart(): boolean {
    return (
      this.name.trim().length >= 2 &&
      this.age >= 18 &&
      this.age <= 60 &&
      this.pointsRemaining === 0 &&
      (this.gameMode !== 'codigo' || this.codeValid)
    );
  }
  get selectedState() {
    return STATES.find(s => s.uf === this.uf) ?? STATES[0];
  }
  get fighter() {
    return this.engine.phase === 'setup' ? null : this.engine.player;
  }
  get partner() {
    return this.engine.phase === 'setup' ? null : this.engine.partner;
  }
  get allies() {
    return this.engine.phase === 'setup' ? [] : this.engine.allianceMembers;
  }
  get filteredFeed(): FeedEntry[] {
    if (this.filter === 'all') return this.engine.visibleFeed;
    if (this.filter === 'player')
      return this.engine.visibleFeed.filter(x => x.type === 'player' || x.detail.includes(this.fighter?.name ?? '___'));
    return this.engine.visibleFeed.filter(x => x.type === this.filter);
  }
  get livingByRegion() {
    return this.regions.map((region, index) => ({ region, players: this.engine.living.filter(p => p.region === index) }));
  }
  get elapsedLabel(): string {
    const mins = Math.floor(this.realSeconds / 60),
      secs = this.realSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  setAttr(stat: Stat, event: Event): void {
    const n = Math.max(0, Math.min(30, Math.trunc(Number((event.target as HTMLInputElement).value) || 0)));
    const available = this.pointsRemaining + this.attributes[stat];
    this.attributes[stat] = Math.min(n, available);
  }
  start(): void {
    if (!this.canStart) return;
    this.savePrefs();
    this.shareNotice = '';
    this.engine.start({
      name: this.name,
      gender: this.gender,
      age: this.age,
      uf: this.uf,
      distribution: { ...this.attributes },
      readingMode: this.readingMode,
      difficulty: this.difficulty,
      daily: this.gameMode === 'diario',
      seedCode: this.gameMode === 'diario' ? this.todayCode : this.gameMode === 'codigo' ? normalizeArenaCode(this.arenaCode) : '',
    });
    this.clearSave();
    this.saveDirty = true;
    this.paused = false;
    this.speed = 1;
    this.realSeconds = 0;
    this.choiceLeft = 12;
    this.actionTicks = 0;
    this.filter = 'all';
    this.activeTab = 'inventory';
    this.expanded.clear();
    this.selectedRegion = 0;
    this.selectedFighterId = '';
    this.lastSoundEvent = -1;
    this.savedEnding = false;
    this.miniActive = false;
    this.lastMiniDecision = -1;
    this.introPlaying = true;
    this.audio.start();
    this.syncSound();
    if (this.introTimeout) clearTimeout(this.introTimeout);
    this.introTimeout = setTimeout(() => {
      this.introPlaying = false;
      this.introTimeout = undefined;
    }, this.audio.introDurationMs);
  }
  private get isFinished(): boolean {
    return this.engine.phase === 'finished';
  }
  private heartbeat(): void {
    if (this.miniActive) {
      if (this.miniType === 'click') {
        this.miniTicks = Math.max(0, this.miniTicks - 1);
        if (this.miniTicks === 0) this.finishMini(false);
      }
      return;
    }
    if (this.engine.phase === 'setup' || this.isFinished || this.paused || this.introPlaying || this.engine.currentEvent) return;
    this.realSeconds++;
    if (this.engine.decision) {
      return;
    }
    this.actionTicks++;
    for (let i = 0; i < this.speed; i++) {
      if (this.engine.decision || this.isFinished) break;
      this.engine.advance();
    }
    if (this.engine.decision) this.choiceLeft = 12;
    this.saveFinal();
    this.updateMusic();
    this.syncSound();
    this.saveDirty = true;
    this.persistGame();
    // Hard wall-clock cap below ten minutes; accelerate convergence if necessary.
    if (this.realSeconds >= 510 && !this.isFinished) {
      for (let i = 0; i < 15 && !this.engine.decision && !this.isFinished; i++) this.engine.advance();
    }
    if (this.realSeconds >= 555 && !this.isFinished) {
      if (this.engine.decision) this.selectChoice(0);
      for (let i = 0; i < 40 && !this.engine.decision && !this.isFinished; i++) this.engine.advance();
    }
  }
  selectChoice(index: number): void {
    if (this.engine.currentEvent || this.miniActive) return;
    this.engine.resolve(index);
    this.saveFinal();
    this.saveDirty = true;
    this.persistGame(true);
    this.choiceLeft = 12;
    this.updateMusic();
    this.syncSound();
    if (this.engine.phase === 'spectator') this.activeTab = 'inventory';
  }
  toggleEvent(id: number): void {
    this.expanded.has(id) ? this.expanded.delete(id) : this.expanded.add(id);
  }
  setTab(tab: string): void {
    this.activeTab = tab;
  }
  setSpeed(value: number): void {
    this.speed = value;
  }
  getDay(tick: number): number {
    return Math.floor((12 * 60 + tick * 8) / 1440) + 1;
  }
  getTime(tick: number): string {
    const t = (12 * 60 + tick * 8) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }
  useItem(index: number): void {
    const p = this.fighter;
    if (!p || !p.alive) return;
    const item = p.inventory[index];
    if (item === 'Kit médico') p.health = Math.min(100, p.health + 30);
    else if (item === 'Alimentos' || item === 'Garrafa de água') p.energy = Math.min(100, p.energy + 20);
    else return;
    p.inventory.splice(index, 1);
    this.engine.log(
      'resource',
      'Item utilizado',
      `Você usou ${item.toLowerCase()} e recuperou ${item === 'Kit médico' ? 'vida' : 'energia'}.`,
    );
  }
  get confrontationOpponent(): Fighter | null {
    const decision = this.engine.decision;
    if (!decision || !['combat', 'final'].includes(decision.type) || !decision.targetId) return null;
    const fighter = this.engine.fighters.find(f => f.id === decision.targetId);
    return fighter?.alive ? fighter : null;
  }
  get opponentNearbyAllies(): Fighter[] {
    const enemy = this.confrontationOpponent;
    if (!enemy || enemy.alliance === null) return [];
    return this.engine.living.filter(f => f.id !== enemy.id && f.alliance === enemy.alliance && f.region === enemy.region);
  }
  get opponentDistantAllies(): Fighter[] {
    const enemy = this.confrontationOpponent;
    if (!enemy || enemy.alliance === null) return [];
    return this.engine.living.filter(f => f.id !== enemy.id && f.alliance === enemy.alliance && f.region !== enemy.region);
  }
  get yourNearbyAllies(): Fighter[] {
    const player = this.fighter;
    if (!player || player.alliance === null) return [];
    return this.engine.living.filter(f => f.id !== player.id && f.alliance === player.alliance && f.region === player.region);
  }
  get nearbyNames(): string {
    return this.opponentNearbyAllies.map(f => `${f.name} (${f.state.uf})`).join(', ');
  }
  feedTypeLabel(type: FeedEntry['type']): string {
    return (
      {
        alert: 'ELIMINAÇÃO',
        combat: 'CONFRONTO',
        social: 'ALIANÇAS',
        resource: 'RECURSOS',
        sponsor: 'PATROCÍNIO',
        world: 'ARENA',
        player: 'SUA HISTÓRIA',
      } as Record<FeedEntry['type'], string>
    )[type];
  }
  get opponentCompanionsLabel(): string {
    const enemy = this.confrontationOpponent;
    if (!enemy) return '';
    if (this.opponentNearbyAllies.length) return `Acompanhado por ${this.opponentNearbyAllies.length} aliado(s)`;
    return enemy.alliance === null ? 'Está sozinho e sem aliança' : 'Está sozinho nesta região';
  }
  get currentEvent() {
    return this.engine.currentEvent;
  }
  get partnerAlert() {
    return this.currentEvent?.id === this.engine.partnerLossEventId && this.engine.partnerLossEventId !== 0;
  }
  get partnerInDanger() {
    return this.engine.decision?.type === 'defense';
  }
  acknowledgeEvent(): void {
    this.engine.acknowledgeEvent();
    this.saveFinal();
    this.saveDirty = true;
    this.persistGame();
    this.syncSound();
    if (this.engine.phase === 'finished' && !this.engine.currentEvent) this.audio.end(this.engine.playerVictorious);
    this.activeTab = 'inventory';
    this.filter = 'all';
  }
  private updateMusic(): void {
    const decision = this.engine.decision;
    this.audio.setMood(
      decision?.type === 'final' || this.engine.finaleStarted
        ? 'final'
        : ['combat', 'defense'].includes(decision?.type ?? '')
          ? 'combat'
          : 'exploration',
    );
  }
  private syncSound(): void {
    const event = this.engine.currentEvent;
    if (!event || event.id === this.lastSoundEvent) return;
    this.lastSoundEvent = event.id;
    if (event.type === 'alert') this.audio.elimination();
  }
  toggleAudio(): void {
    this.audio.setMuted(!this.audio.muted);
    this.savePrefs();
  }
  get regionPeople(): Fighter[] {
    return this.engine.living.filter(f => f.region === this.selectedRegion).sort((a, b) => a.state.uf.localeCompare(b.state.uf));
  }
  get selectedCompetitor(): Fighter | null {
    return this.engine.fighters.find(f => f.id === this.selectedFighterId) ?? null;
  }
  selectRegion(index: number): void {
    this.selectedRegion = index;
    this.selectedFighterId = '';
  }
  selectCompetitor(id: string): void {
    this.selectedFighterId = id;
  }
  getMarker(f: Fighter): { x: number; y: number } {
    const group = this.engine.living.filter(p => p.region === f.region);
    const position = group.findIndex(p => p.id === f.id);
    if (f.region === 0) {
      const angle = position * 2.39996;
      const radius = 14 + Math.sqrt(position) * 4.5;
      return { x: 300 + Math.cos(angle) * radius, y: 250 + Math.sin(angle) * radius };
    }
    const angle = ((-90 + (f.region - 1) * 60 + 30) * Math.PI) / 180;
    const hash = Array.from(f.id).reduce((n, c) => n * 31 + c.charCodeAt(0), 7) >>> 0;
    const variation = ((hash % 101) / 100 - 0.5) * 0.68;
    const ring = 85 + ((Math.floor(hash / 101) % 100) / 100) * 115;
    return { x: 300 + Math.cos(angle + variation) * ring, y: 250 + Math.sin(angle + variation) * ring };
  }
  allianceInfo(f: Fighter): string {
    const count = this.engine.living.filter(p => p.alliance !== null && p.alliance === f.alliance).length;
    return `Aliança · ${count} integrante(s) vivos`;
  }
  get regionCounts(): number[] {
    return this.regions.map((_, i) => this.engine.living.filter(f => f.region === i).length);
  }

  friendshipOf(id: string): number {
    return this.fighter?.relations[id] ?? 0;
  }
  trackEvent(_: number, e: FeedEntry): number {
    return e.id;
  }
  restart(): void {
    if (this.introTimeout) clearTimeout(this.introTimeout);
    this.introTimeout = undefined;
    this.introPlaying = false;
    this.audio.stop();
    this.clearSave();
    this.engine = new ArenaEngine();
    this.savedEnding = false;
    this.miniActive = false;
    this.lastMiniDecision = -1;
    this.paused = false;
    this.realSeconds = 0;
    this.activeTab = 'inventory';
    this.expanded.clear();
    this.selectedFighterId = '';
  }
}
