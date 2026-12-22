/** Somas de um período. Dinheiro em centavos; `margem` é a contribuição das vendas ANTES da mídia. */
export interface Metrica { impressoes: number; cliques: number; gasto: number; vendas: number; receita: number; margem: number }
export interface Soma extends Metrica { dias: number }
/** O que se espera de uma venda do produto enquanto a campanha não tem vendas suficientes para dizer. */
export interface Referencia { preco: number; margemBps: number }

export const SOMA_ZERO: Soma = { impressoes: 0, cliques: 0, gasto: 0, vendas: 0, receita: 0, margem: 0, dias: 0 }

export function somar(linhas: Metrica[]): Soma {
  const s = { ...SOMA_ZERO, dias: linhas.length }
  for (const l of linhas) {
    s.impressoes += l.impressoes; s.cliques += l.cliques; s.gasto += l.gasto
    s.vendas += l.vendas; s.receita += l.receita; s.margem += l.margem
  }
  return s
}

export const lucro = (m: Metrica) => m.margem - m.gasto
export const roas = (m: Metrica) => (m.gasto > 0 ? m.receita / m.gasto : null)
/** Com 25% de margem, cada real de mídia precisa trazer 4 de receita. */
export const roasEquilibrioDoProduto = (margemBps: number) => 10_000 / margemBps
/** Quanto dá para pagar por uma venda sem perder dinheiro. */
export const custoMaximoPorVenda = (r: Referencia) => Math.round((r.preco * r.margemBps) / 10_000)

export interface PorVenda { margem: number; receita: number; origem: 'campanha' | 'produto' }
/** Média da própria campanha quando há vendas para isso; senão, a do cadastro do produto. */
export function porVenda(s: Metrica, ref: Referencia, minVendas: number): PorVenda {
  if (s.vendas > 0 && s.vendas >= minVendas) return { margem: s.margem / s.vendas, receita: s.receita / s.vendas, origem: 'campanha' }
  return { margem: (ref.preco * ref.margemBps) / 10_000, receita: ref.preco, origem: 'produto' }
}

/** Conversão em que a margem das vendas paga exatamente os cliques. Null: a venda já perde antes da mídia. */
export function conversaoDeEquilibrio(s: Metrica, venda: PorVenda): number | null {
  if (venda.margem <= 0) return null
  return s.cliques > 0 ? s.gasto / s.cliques / venda.margem : 0
}
