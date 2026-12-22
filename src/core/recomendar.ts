import { diasEntre, type Dia } from './datas.ts'
import { conversaoDeEquilibrio, lucro, porVenda, roas, type Metrica, type Referencia, type Soma } from './economia.ts'
import { wilson, type Confianca, type Faixa } from './estatistica.ts'

export const ACOES = ['escalar', 'reduzir', 'pausar', 'manter', 'aguardar'] as const
export type Acao = (typeof ACOES)[number]
export const ORCAMENTO_MINIMO = 500
/** Abaixo disso a campanha não gasta nem o que tem, e aumentar o orçamento não muda nada. */
const USO_MINIMO = 0.8
/** Aumento menor que isto, por falta de folga no teto, não vale uma mudança. */
const AUMENTO_MINIMO = 0.05

export interface Parametros {
  /** Dias somados para decidir. */ janela: number
  /** Dias finais ignorados: o clique já custou, a venda ainda não apareceu. */ maturacao: number
  /** Dias de espera depois de uma mudança. */ carencia: number
  confianca: Confianca
  minCliques: number
  minVendas: number
  passoAumentoPct: number
  passoReducaoPct: number
  /** Pausa quando, na melhor hipótese, a margem cobre menos que isto do gasto. */ corteCoberturaPct: number
}
export const PADRAO: Parametros = {
  janela: 14, maturacao: 2, carencia: 7, confianca: 95, minCliques: 200, minVendas: 10,
  passoAumentoPct: 20, passoReducaoPct: 30, corteCoberturaPct: 70,
}

export interface Entrada {
  ativa: boolean; orcamento: number; soma: Soma; produto: Referencia; uso: number; ultimaMudanca: Dia | null; hoje: Dia
}
export interface Avaliacao {
  /** Null: campanha pausada, nada a decidir. */
  acao: Acao | null
  motivo: string
  orcamentoProposto: number | null
  conversao: number | null
  equilibrio: number | null
  faixa: Faixa
  lucro: number
  lucroFaixa: Faixa
  roas: number | null
  roasFaixa: Faixa | null
  roasEquilibrio: number | null
  margemPorVenda: number
  margemOrigem: 'campanha' | 'produto'
  cpc: number | null
}

const pct = (n: number, casas: number) => `${(n * 100).toFixed(casas).replace('.', ',')}%`
/** Casas bastantes para os dois números não saírem iguais numa frase que diz que um é maior. */
function comparados(a: number, b: number) {
  let casas = a < 0.1 && b < 0.1 ? 2 : 1
  while (casas < 5 && pct(a, casas) === pct(b, casas)) casas++
  return [pct(a, casas), pct(b, casas)] as const
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
const reais = (centavos: number) => Math.round(centavos / 100) * 100

/** Cliques que faltam para a amostra valer. Zero: já vale. Null: nenhum número de cliques resolve. */
export function cliquesQueFaltam(s: Metrica, equilibrio: number | null, p: Pick<Parametros, 'minCliques' | 'minVendas'>): number | null {
  let preciso = p.minCliques
  // Conta a venda que ocorreu OU a que deveria ter ocorrido: zero venda em 2.000 cliques é informação.
  if (s.vendas < p.minVendas) {
    if (!equilibrio) return null
    preciso = Math.max(preciso, Math.ceil(p.minVendas / equilibrio))
  }
  return Math.max(0, preciso - s.cliques)
}

/**
 * Decide uma campanha sozinha. A pergunta é uma só: a conversão real está acima ou abaixo da que paga
 * os cliques? Só há ação quando o intervalo inteiro fica de um lado.
 */
export function avaliar(e: Entrada, p: Parametros): Avaliacao {
  const { soma: s } = e
  const venda = porVenda(s, e.produto, p.minVendas)
  const equilibrio = conversaoDeEquilibrio(s, venda)
  const faixa = wilson(s.vendas, s.cliques, p.confianca)
  const noExtremo = (c: number) => Math.round(c * s.cliques * venda.margem - s.gasto)
  const lucros = [noExtremo(faixa.min), noExtremo(faixa.max)].sort((a, b) => a - b)
  const medidas = {
    conversao: s.cliques ? s.vendas / s.cliques : null, equilibrio, faixa,
    lucro: lucro(s), lucroFaixa: s.cliques ? { min: lucros[0]!, max: lucros[1]! } : { min: 0, max: 0 },
    roas: roas(s),
    roasFaixa: s.gasto > 0 ? { min: (faixa.min * s.cliques * venda.receita) / s.gasto, max: (faixa.max * s.cliques * venda.receita) / s.gasto } : null,
    roasEquilibrio: venda.margem > 0 ? venda.receita / venda.margem : null,
    margemPorVenda: Math.round(venda.margem), margemOrigem: venda.origem, cpc: s.cliques ? s.gasto / s.cliques : null,
  }
  const fim = (acao: Acao | null, motivo: string, orcamentoProposto: number | null = null): Avaliacao =>
    ({ ...medidas, acao, motivo, orcamentoProposto })

  if (!e.ativa) return fim(null, 'Pausada')

  if (e.ultimaMudanca) {
    const passados = diasEntre(e.ultimaMudanca, e.hoje)
    if (passados < p.carencia) {
      return fim('aguardar', `Mudou ${passados === 0 ? 'hoje' : `há ${plural(passados, 'dia', 'dias')}`}. Reavalia em ${plural(p.carencia - passados, 'dia', 'dias')}.`)
    }
  }
  if (!s.cliques) return fim('aguardar', 'Sem cliques no período.')
  if (equilibrio === null) return fim('pausar', 'A venda já perde dinheiro antes da mídia.')

  const faltam = cliquesQueFaltam(s, equilibrio, p)
  if (faltam === null) return fim('aguardar', 'Sem gasto no período.')
  if (faltam > 0) {
    const porDia = s.cliques / Math.max(1, s.dias)
    if (s.cliques + faltam > porDia * p.janela) return fim('aguardar', `Pouco tráfego para decidir em ${p.janela} dias. Faltam ${plural(faltam, 'clique', 'cliques')}.`)
    return fim('aguardar', `Faltam ${plural(faltam, 'clique', 'cliques')}, cerca de ${plural(Math.ceil(faltam / porDia), 'dia', 'dias')}.`)
  }

  if (faixa.min > equilibrio) {
    if (e.uso < USO_MINIMO) return fim('manter', `Dá lucro, mas só gasta ${Math.round(e.uso * 100)}% do orçamento.`)
    const novo = Math.max(e.orcamento + 100, reais(e.orcamento * (1 + p.passoAumentoPct / 100)))
    const [pior, eq] = comparados(faixa.min, equilibrio)
    return fim('escalar', `Mesmo no pior caso converte ${pior}, acima do equilíbrio de ${eq}.`, novo)
  }
  if (faixa.max < equilibrio) {
    const [melhor, eq] = comparados(faixa.max, equilibrio)
    const motivo = `Mesmo no melhor caso converte ${melhor}, abaixo do equilíbrio de ${eq}.`
    const novo = Math.max(ORCAMENTO_MINIMO, reais(e.orcamento * (1 - p.passoReducaoPct / 100)))
    if (faixa.max / equilibrio < p.corteCoberturaPct / 100 || novo >= e.orcamento) return fim('pausar', motivo)
    return fim('reduzir', motivo, novo)
  }
  return fim('aguardar', `O equilíbrio de ${pct(equilibrio, equilibrio < 0.1 ? 2 : 1)} cai dentro da faixa: pode ser lucro ou prejuízo.`)
}

/**
 * Reparte a folga do teto entre quem quer escalar, do maior lucro para o menor. Olhar cada campanha
 * sozinha aprovaria aumentos que, somados, estouram o mês.
 */
export function caberNoTeto<T extends { avaliacao: Avaliacao; orcamento: number; uso: number }>(campanhas: T[], folgaDia: number, plataforma: string): T[] {
  let folga = Math.max(0, folgaDia)
  const ajuste = new Map<T, Avaliacao>()
  const fila = campanhas.filter((c) => c.avaliacao.acao === 'escalar').sort((a, b) => b.avaliacao.lucro - a.avaliacao.lucro)
  for (const c of fila) {
    const pedido = c.avaliacao.orcamentoProposto! - c.orcamento
    const cabe = Math.min(pedido, Math.floor(folga / c.uso / 100) * 100)
    if (cabe < pedido && cabe < c.orcamento * AUMENTO_MINIMO) {
      ajuste.set(c, { ...c.avaliacao, acao: 'manter', orcamentoProposto: null, motivo: `Dá lucro, mas o teto do mês em ${plataforma} não tem folga.` })
      continue
    }
    folga -= cabe * c.uso
    if (cabe < pedido) ajuste.set(c, { ...c.avaliacao, orcamentoProposto: c.orcamento + cabe, motivo: `${c.avaliacao.motivo} Aumento limitado pelo teto do mês.` })
  }
  return campanhas.map((c) => (ajuste.has(c) ? { ...c, avaliacao: ajuste.get(c)! } : c))
}

/** Como o intervalo foi fechando, dia a dia, conforme os cliques se somaram. */
export function evolucaoDaFaixa(dias: (Metrica & { dia: Dia })[], confianca: Confianca) {
  let cliques = 0
  let vendas = 0
  return dias.map((d) => {
    cliques += d.cliques
    vendas += d.vendas
    return { dia: d.dia, cliques, vendas, ...wilson(vendas, cliques, confianca) }
  })
}
