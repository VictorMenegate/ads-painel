/** Dias são texto AAAA-MM-DD. A conta passa por UTC para não escorregar no horário de verão. */
export type Dia = string

const MS = 86_400_000
const paraMs = (d: Dia) => Date.parse(`${d}T00:00:00Z`)

export const somarDias = (d: Dia, n: number): Dia => new Date(paraMs(d) + n * MS).toISOString().slice(0, 10)
/** Quantos dias de `a` até `b` (negativo se `b` vem antes). */
export const diasEntre = (a: Dia, b: Dia) => Math.round((paraMs(b) - paraMs(a)) / MS)
export const inicioDoMes = (d: Dia): Dia => `${d.slice(0, 8)}01`
export const diasNoMes = (d: Dia) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate()
export const fimDoMes = (d: Dia): Dia => `${d.slice(0, 8)}${diasNoMes(d)}`

export function diaValido(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const ms = paraMs(d)
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === d
}

const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Dia no fuso da loja: às 22h de 31/12 em São Paulo já é janeiro em UTC. */
export const diaLocal = (agora: Date): Dia => local.format(agora)
