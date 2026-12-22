export interface Faixa { min: number; max: number }

export const CONFIANCAS = [80, 90, 95, 99] as const
export type Confianca = (typeof CONFIANCAS)[number]
const Z: Record<Confianca, number> = { 80: 1.281552, 90: 1.644854, 95: 1.959964, 99: 2.575829 }

/**
 * Intervalo de Wilson para uma proporção. Ao contrário da aproximação normal, não colapsa em
 * [0, 0] com zero acertos nem sai de [0, 1], que é onde campanha pequena costuma estar.
 */
export function wilson(acertos: number, tentativas: number, confianca: Confianca): Faixa {
  if (tentativas <= 0) return { min: 0, max: 1 }
  if (acertos < 0 || acertos > tentativas) throw new RangeError('acertos fora de 0..tentativas')
  const z2 = Z[confianca] ** 2
  const p = acertos / tentativas
  const fator = 1 + z2 / tentativas
  const centro = (p + z2 / (2 * tentativas)) / fator
  const meia = (Z[confianca] / fator) * Math.sqrt((p * (1 - p)) / tentativas + z2 / (4 * tentativas ** 2))
  return {
    min: acertos === 0 ? 0 : Math.max(0, centro - meia),
    max: acertos === tentativas ? 1 : Math.min(1, centro + meia),
  }
}
