import { diaValido, type Dia } from './datas.ts'
import type { Metrica } from './economia.ts'

export const COLUNAS = ['data', 'campanha', 'impressoes', 'cliques', 'gasto', 'vendas', 'receita', 'margem'] as const
type Coluna = (typeof COLUNAS)[number]
const OUTROS_NOMES: Record<string, Coluna> = {
  dia: 'data', date: 'data', codigo: 'campanha', campaign: 'campanha', impressions: 'impressoes', clicks: 'cliques',
  custo: 'gasto', investimento: 'gasto', cost: 'gasto', conversoes: 'vendas', pedidos: 'vendas', conversions: 'vendas',
  faturamento: 'receita', revenue: 'receita', contribuicao: 'margem',
}
export const LIMITE_LINHAS = 20_000

export interface ErroDeLinha { linha: number; mensagem: string; conteudo: string }
export interface LinhaLida extends Metrica { linha: number; dia: Dia; campanhaId: number; codigo: string }
export interface Leitura { linhas: LinhaLida[]; erros: ErroDeLinha[]; total: number }
export interface CampanhaConhecida { id: number; margemBps: number }

/** Separa campos respeitando aspas, inclusive quebra de linha dentro delas. `linha` é a do arquivo. */
export function separarCsv(texto: string, sep: string): { linha: number; campos: string[]; aberta: boolean }[] {
  const saida: { linha: number; campos: string[]; aberta: boolean }[] = []
  let campos: string[] = []
  let campo = ''
  let aspas = false
  let linha = 1
  let inicio = 1
  const fechar = (aberta = false) => {
    campos.push(campo)
    if (campos.some((c) => c.trim())) saida.push({ linha: inicio, campos, aberta })
    campos = []; campo = ''
  }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++ }
      else if (c === '"') aspas = false
      else { if (c === '\n') linha++; campo += c }
    } else if (c === '"' && !campo.trim()) { aspas = true; campo = '' }
    else if (c === sep) { campos.push(campo); campo = '' }
    else if (c === '\n') { fechar(); linha++; inicio = linha }
    else if (c !== '\r') campo += c
  }
  fechar(aspas)
  return saida
}

export function lerInteiro(t: string): number | string {
  const s = t.trim()
  if (/^\d+$/.test(s) || /^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(s)) {
    const n = Number(s.replace(/[.,]/g, ''))
    return Number.isSafeInteger(n) ? n : 'grande demais'
  }
  return s ? 'não é um número inteiro' : 'vazio'
}

/** Aceita 1.234,56 e 1,234.56. Recusa 1.234: não dá para saber se são mil reais ou um real e pouco. */
export function lerDinheiro(t: string): number | string {
  const s = t.trim().replace(/^R\$\s*/, '')
  if (!s) return 'vazio'
  const m = /^(-?)(\d+|\d{1,3}(?:\.\d{3})+(?=,|$)|\d{1,3}(?:,\d{3})+(?=\.|$))(?:[.,](\d{1,2}))?$/.exec(s)
  if (!m) return 'não é um valor em dinheiro'
  if (m[3] === undefined && /^\d{1,3}[.,]\d{3}$/.test(m[2]!)) return 'ambíguo, escreva os centavos'
  const n = Number(m[2]!.replace(/[.,]/g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(n) ? (m[1] && n ? -n : n) : 'grande demais'
}

export function lerDia(t: string): Dia | null {
  const s = t.trim()
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s)
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : s
  return diaValido(iso) ? iso : null
}

const normal = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Erro no arquivo todo (cabeçalho, tamanho) lança; erro de linha entra no relatório e não derruba as outras. */
export function lerMetricas(texto: string, campanhas: Map<string, CampanhaConhecida>, hoje: Dia): Leitura {
  const limpo = texto.replace(/^\uFEFF/, '')
  const cabecalho = limpo.trimStart().split('\n', 1)[0]!
  const sep = [';', '\t', ','].find((s) => cabecalho.includes(s))
  if (!sep) throw new Error('Cabeçalho não reconhecido')
  const [topo, ...corpo] = separarCsv(limpo, sep)
  const nomes = topo!.campos.map((c) => { const n = normal(c); return OUTROS_NOMES[n] ?? n })
  const onde = Object.fromEntries(COLUNAS.map((c) => [c, nomes.indexOf(c)])) as Record<Coluna, number>
  const faltam = COLUNAS.filter((c) => c !== 'margem' && onde[c] < 0)
  if (faltam.length) throw new Error(`Faltam colunas: ${faltam.join(', ')}`)
  const repetida = COLUNAS.find((c) => nomes.indexOf(c) !== nomes.lastIndexOf(c))
  if (repetida) throw new Error(`Coluna repetida: ${repetida}`)
  if (corpo.length > LIMITE_LINHAS) throw new Error(`O arquivo passa de ${LIMITE_LINHAS} linhas`)

  const linhas: LinhaLida[] = []
  const erros: ErroDeLinha[] = []
  const vistas = new Map<string, number>()
  for (const { linha, campos, aberta } of corpo) {
    const problemas: string[] = []
    const texto = (c: Coluna) => campos[onde[c]] ?? ''
    const ler = (c: Coluna, f: (t: string) => number | string) => {
      const v = f(texto(c))
      if (typeof v === 'number') return v
      problemas.push(`${c} ${v}`)
      return Number.NaN
    }
    if (aberta) problemas.push('aspas sem fechar')
    else if (campos.length !== nomes.length) problemas.push(`${campos.length} campos, esperava ${nomes.length}`)
    if (problemas.length) { erros.push({ linha, mensagem: problemas[0]!, conteudo: campos.join(sep).slice(0, 200) }); continue }

    const dia = lerDia(texto('data'))
    const codigo = texto('campanha').trim().toUpperCase()
    const campanha = campanhas.get(codigo)
    if (!dia) problemas.push('data inválida')
    else if (dia >= hoje) problemas.push('dia ainda não fechou')
    if (!campanha) problemas.push(codigo ? `campanha ${codigo.slice(0, 40)} não cadastrada` : 'campanha vazia')
    const m = {
      impressoes: ler('impressoes', lerInteiro), cliques: ler('cliques', lerInteiro), gasto: ler('gasto', lerDinheiro),
      vendas: ler('vendas', lerInteiro), receita: ler('receita', lerDinheiro),
    }
    const semMargem = !texto('margem').trim()
    const margem = semMargem ? Math.round((m.receita * (campanha?.margemBps ?? 0)) / 10_000) : ler('margem', lerDinheiro)
    if (m.gasto < 0) problemas.push('gasto negativo')
    if (m.receita < 0) problemas.push('receita negativa')
    if (m.cliques > m.impressoes) problemas.push('mais cliques que impressões')
    if (m.vendas > m.cliques) problemas.push('mais vendas que cliques')
    if (m.vendas === 0 && m.receita > 0) problemas.push('receita sem venda')
    if (margem > m.receita) problemas.push('margem maior que a receita')
    if (dia && campanha) {
      const chave = `${codigo}|${dia}`
      const antes = vistas.get(chave)
      if (antes) problemas.push(`repete a linha ${antes}`)
      // Linha recusada não ocupa a vaga: a versão boa pode vir depois.
      else if (!problemas.length) vistas.set(chave, linha)
    }
    if (problemas.length) erros.push({ linha, mensagem: problemas.join('; '), conteudo: campos.join(sep).slice(0, 200) })
    else linhas.push({ linha, dia: dia!, campanhaId: campanha!.id, codigo, ...m, margem })
  }
  return { linhas, erros, total: corpo.length }
}

export type Destino = 'nova' | 'atualizada' | 'igual'
/** A chave é campanha e dia, então reenviar o mesmo arquivo não soma nada duas vezes. */
export function comparar(nova: Metrica, atual: Metrica | undefined): Destino {
  if (!atual) return 'nova'
  const campos = ['impressoes', 'cliques', 'gasto', 'vendas', 'receita', 'margem'] as const
  return campos.every((c) => nova[c] === atual[c]) ? 'igual' : 'atualizada'
}
