/**
 * Gerador pseudoaleatório determinístico (mulberry32).
 * O estado é um único inteiro de 32 bits, fácil de salvar junto com a partida.
 * Mesma semente + mesmas escolhas = mesma partida.
 */
export class SeededRandom {
  constructor(public state: number) {
    this.state = state >>> 0;
  }
  /** Número em [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

/** Converte qualquer texto (código da arena, data) numa semente de 32 bits. */
export function seedFromText(text: string): number {
  let h = 2166136261 >>> 0;
  for (const ch of text.trim().toUpperCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Código curto e legível (sem 0/O, 1/I) para compartilhar uma arena. */
export function randomArenaCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}
export function normalizeArenaCode(text: string): string {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}
/** Código do desafio diário, igual para todos os jogadores no mesmo dia (horário de Brasília). */
export function dailyCode(date = new Date()): string {
  const br = new Date(date.getTime() - 3 * 3600 * 1000);
  return `DIA-${br.getUTCFullYear()}${String(br.getUTCMonth() + 1).padStart(2, '0')}${String(br.getUTCDate()).padStart(2, '0')}`;
}
