import { describe, expect, test } from 'vitest'
import { diaLocal, diasEntre, diasNoMes, diaValido, somarDias } from '../src/core/datas.ts'
import { conversaoDeEquilibrio, custoMaximoPorVenda, lucro, porVenda, roas, roasEquilibrioDoProduto, somar, type Soma } from '../src/core/economia.ts'
import { wilson } from '../src/core/estatistica.ts'
import { avaliar, caberNoTeto, cliquesQueFaltam, evolucaoDaFaixa, ORCAMENTO_MINIMO, PADRAO, type Entrada } from '../src/core/recomendar.ts'
import { orcamentoNoDia, projetarMes, usoDoOrcamento } from '../src/core/ritmo.ts'

const HOJE = '2026-06-22'
/** Produto de R$ 100 com 40% de margem e clique a R$ 1: o equilíbrio é 2,5%. */
const soma = (cliques: number, vendas: number, extra: Partial<Soma> = {}): Soma =>
  ({ impressoes: cliques * 50, cliques, gasto: cliques * 100, vendas, receita: vendas * 10_000, margem: vendas * 4000, dias: 14, ...extra })
const entrada = (s: Soma, extra: Partial<Entrada> = {}): Entrada =>
  ({ ativa: true, orcamento: 10_000, soma: s, produto: { preco: 10_000, margemBps: 4000 }, uso: 1, ultimaMudanca: null, hoje: HOJE, ...extra })

describe('datas', () => {
  test('o dia é o da loja, não o de UTC', () => {
    expect(diaLocal(new Date('2027-01-01T01:30:00Z'))).toBe('2026-12-31')
    expect(diaLocal(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01')
  })
  test('viradas e bissexto', () => {
    expect(somarDias('2028-02-28', 1)).toBe('2028-02-29')
    expect(diasNoMes('2027-02-10')).toBe(28)
    expect(diasNoMes('2026-12-01')).toBe(31)
    expect(diasEntre('2026-12-30', '2027-01-02')).toBe(3)
  })
  test('recusa dia que não existe', () => {
    expect(diaValido('2026-02-30')).toBe(false)
    expect(diaValido('2026-13-01')).toBe(false)
    expect(diaValido('2028-02-29')).toBe(true)
  })
})

describe('wilson', () => {
  test('confere com valores de referência', () => {
    const f = wilson(10, 100, 95)
    expect(f.min).toBeCloseTo(0.0552, 4)
    expect(f.max).toBeCloseTo(0.1744, 4)
    expect(wilson(0, 10, 95).max).toBeCloseTo(0.2775, 4)
  })
  test('nas pontas não colapsa nem escapa de 0 a 1', () => {
    expect(wilson(0, 50, 95).min).toBe(0)
    expect(wilson(0, 50, 95).max).toBeGreaterThan(0.05)
    expect(wilson(50, 50, 95).max).toBe(1)
    expect(wilson(0, 0, 95)).toEqual({ min: 0, max: 1 })
  })
  test('contém a taxa medida, aperta com amostra e abre com confiança', () => {
    for (const [k, n] of [[1, 7], [3, 400], [99, 100]] as const) {
      const f = wilson(k, n, 90)
      expect(f.min).toBeLessThan(k / n)
      expect(f.max).toBeGreaterThan(k / n)
    }
    const largura = (k: number, n: number, c: 80 | 99 = 80) => { const f = wilson(k, n, c); return f.max - f.min }
    expect(largura(20, 1000)).toBeLessThan(largura(2, 100))
    expect(largura(20, 1000, 99)).toBeGreaterThan(largura(20, 1000))
  })
  test('recusa mais acertos que tentativas', () => expect(() => wilson(5, 4, 95)).toThrow(RangeError))
})

describe('economia', () => {
  test('ROAS alto pode ser prejuízo e ROAS baixo pode ser lucro', () => {
    const maquina = { impressoes: 9, cliques: 9, gasto: 100_000, vendas: 3, receita: 500_000, margem: 65_000 }
    const assinatura = { impressoes: 9, cliques: 9, gasto: 100_000, vendas: 9, receita: 220_000, margem: 121_000 }
    expect(roas(maquina)! > roas(assinatura)!).toBe(true)
    expect(lucro(maquina)).toBe(-35_000)
    expect(lucro(assinatura)).toBe(21_000)
    expect(roasEquilibrioDoProduto(1300)).toBeCloseTo(7.69, 2)
  })
  test('custo máximo por venda', () => expect(custoMaximoPorVenda({ preco: 8990, margemBps: 4200 })).toBe(3776))
  test('no equilíbrio o lucro é zero', () => {
    const s = soma(1000, 25)
    expect(conversaoDeEquilibrio(s, porVenda(s, { preco: 1, margemBps: 1 }, 10))).toBe(25 / 1000)
    expect(lucro(s)).toBe(0)
  })
  test('com poucas vendas usa a margem do cadastro', () => {
    const s = soma(300, 2, { margem: 100 })
    expect(porVenda(s, { preco: 10_000, margemBps: 4000 }, 10)).toEqual({ margem: 4000, receita: 10_000, origem: 'produto' })
    expect(porVenda(s, { preco: 10_000, margemBps: 4000 }, 2)).toMatchObject({ margem: 50, origem: 'campanha' })
  })
  test('sem gasto não há ROAS, e período vazio soma zero', () => {
    expect(roas(soma(0, 0))).toBeNull()
    expect(somar([])).toMatchObject({ gasto: 0, dias: 0 })
  })
})

describe('recomendação', () => {
  const acao = (e: Entrada, p = PADRAO) => avaliar(e, p).acao

  test('escala só quando o pior caso ainda paga os cliques', () => {
    const boa = avaliar(entrada(soma(2000, 80)), PADRAO)
    expect(boa).toMatchObject({ acao: 'escalar', orcamentoProposto: 12_000 })
    expect(boa.faixa.min).toBeGreaterThan(boa.equilibrio!)
    // 3% contra 2,5%: lucro na média, mas a faixa ainda inclui prejuízo.
    const talvez = avaliar(entrada(soma(2000, 60)), PADRAO)
    expect(talvez.lucro).toBeGreaterThan(0)
    expect(talvez.acao).toBe('aguardar')
    // A mesma taxa com dez vezes mais cliques já decide.
    expect(acao(entrada(soma(20_000, 600)))).toBe('escalar')
  })
  test('reduz no prejuízo e pausa no prejuízo grande', () => {
    expect(avaliar(entrada(soma(2000, 32)), PADRAO)).toMatchObject({ acao: 'reduzir', orcamentoProposto: 7000 })
    expect(avaliar(entrada(soma(2000, 10)), PADRAO)).toMatchObject({ acao: 'pausar', orcamentoProposto: null })
  })
  test('orçamento no mínimo não reduz mais: pausa', () => {
    expect(acao(entrada(soma(2000, 32), { orcamento: ORCAMENTO_MINIMO }))).toBe('pausar')
    expect(avaliar(entrada(soma(2000, 32), { orcamento: 600 }), PADRAO).orcamentoProposto).toBe(ORCAMENTO_MINIMO)
  })
  test('não decide com pouca amostra, por melhor que pareça', () => {
    const sorte = avaliar(entrada(soma(60, 6, { dias: 4 })), PADRAO)
    expect(sorte.faixa.min).toBeGreaterThan(sorte.equilibrio!)
    expect(sorte.acao).toBe('aguardar')
    expect(sorte.motivo).toContain('Faltam 340 cliques')
  })
  test('zero venda em muitos cliques é informação suficiente', () => {
    expect(acao(entrada(soma(150, 0)))).toBe('aguardar')
    expect(acao(entrada(soma(399, 0)))).toBe('aguardar')
    expect(acao(entrada(soma(400, 0)))).toBe('pausar')
  })
  test('diz quanto falta, ou que a janela nunca vai bastar', () => {
    expect(avaliar(entrada(soma(200, 3, { dias: 4 })), PADRAO).motivo).toBe('Faltam 200 cliques, cerca de 4 dias.')
    expect(avaliar(entrada(soma(200, 3)), PADRAO).motivo).toBe('Pouco tráfego para decidir em 14 dias. Faltam 200 cliques.')
    expect(cliquesQueFaltam(soma(199, 30), 0.025, PADRAO)).toBe(1)
    expect(cliquesQueFaltam(soma(500, 1), 0, PADRAO)).toBeNull()
  })
  test('espera a carência depois de uma mudança', () => {
    const boa = soma(2000, 80)
    expect(avaliar(entrada(boa, { ultimaMudanca: HOJE }), PADRAO)).toMatchObject({ acao: 'aguardar', motivo: 'Mudou hoje. Reavalia em 7 dias.' })
    expect(avaliar(entrada(boa, { ultimaMudanca: '2026-06-16' }), PADRAO).motivo).toBe('Mudou há 6 dias. Reavalia em 1 dia.')
    expect(acao(entrada(boa, { ultimaMudanca: '2026-06-15' }))).toBe('escalar')
  })
  test('não escala quem não gasta o que já tem', () => {
    expect(acao(entrada(soma(2000, 80), { uso: 0.5 }))).toBe('manter')
    // O uso baixo não protege quem dá prejuízo.
    expect(acao(entrada(soma(2000, 10), { uso: 0.5 }))).toBe('pausar')
  })
  test('casos limite: pausada, sem cliques, margem negativa, clique mais caro que a margem', () => {
    expect(acao(entrada(soma(2000, 80), { ativa: false }))).toBeNull()
    const vazia = avaliar(entrada(soma(0, 0)), PADRAO)
    expect(vazia).toMatchObject({ acao: 'aguardar', conversao: null, cpc: null, lucroFaixa: { min: 0, max: 0 } })
    expect(avaliar(entrada(soma(2000, 80, { margem: -500 })), PADRAO)).toMatchObject({ acao: 'pausar', equilibrio: null, roasEquilibrio: null })
    expect(acao(entrada(soma(300, 1, { gasto: 300 * 5000 })))).toBe('pausar')
    expect(acao(entrada(soma(300, 20, { gasto: 0 })))).toBe('escalar')
  })
  test('a faixa de lucro contém o lucro medido', () => {
    const a = avaliar(entrada(soma(2000, 60)), PADRAO)
    expect(a.lucroFaixa.min).toBeLessThan(a.lucro)
    expect(a.lucroFaixa.max).toBeGreaterThan(a.lucro)
  })
  test('números quase iguais aparecem com casas que os separam', () => {
    // Procura um caso em que o limite passa raspando do equilíbrio.
    for (let gasto = 100_000; gasto < 400_000; gasto += 7) {
      const a = avaliar(entrada(soma(2000, 32, { gasto })), PADRAO)
      if (a.acao !== 'reduzir') continue
      const [x, y] = [...a.motivo.matchAll(/[\d,]+%/g)].map((m) => m[0])
      expect(x).not.toBe(y)
      break
    }
  })
  test('a faixa evolui somando os dias', () => {
    const e = evolucaoDaFaixa([1, 2, 3].map((d) => ({ ...soma(100, d), dia: `2026-06-0${d}` })), 95)
    expect(e.at(-1)).toMatchObject({ cliques: 300, vendas: 6 })
    expect(e[2]!.max - e[2]!.min).toBeLessThan(e[0]!.max - e[0]!.min)
  })
})

describe('teto do mês limita os aumentos', () => {
  const c = (nome: string, vendas: number, uso = 1) => ({ nome, orcamento: 10_000, uso, avaliacao: avaliar(entrada(soma(2000, vendas), { uso }), PADRAO) })
  test('a folga vai primeiro para quem lucra mais', () => {
    const r = caberNoTeto([c('menor', 80), c('maior', 120)], 2500, 'Lupa')
    expect(r.map((x) => [x.nome, x.avaliacao.acao, x.avaliacao.orcamentoProposto])).toEqual([['menor', 'escalar', 10_500], ['maior', 'escalar', 12_000]])
    expect(r[0]!.avaliacao.motivo).toContain('limitado pelo teto')
  })
  test('sem folga, mantém; migalha também', () => {
    for (const folga of [-900, 0, 400]) expect(caberNoTeto([c('a', 80)], folga, 'Lupa')[0]!.avaliacao).toMatchObject({ acao: 'manter', orcamentoProposto: null })
  })
  test('não mexe em corte', () => expect(caberNoTeto([c('a', 10)], 0, 'Lupa')[0]!.avaliacao.acao).toBe('pausar'))
  test('aplicar uma não muda o que foi proposto às outras', () => {
    const todas = [c('a', 80), c('b', 120), c('d', 100)]
    const antes = caberNoTeto(todas, 5000, 'Lupa')
    const aplicada = antes.find((x) => x.nome === 'd')!
    const gasto = aplicada.avaliacao.orcamentoProposto! - aplicada.orcamento
    const depois = caberNoTeto(todas.filter((x) => x.nome !== 'd'), 5000 - gasto, 'Lupa')
    for (const x of depois) expect(x.avaliacao.orcamentoProposto).toBe(antes.find((y) => y.nome === x.nome)!.avaliacao.orcamentoProposto)
  })
})

describe('ritmo', () => {
  const mudancas = [{ dia: '2026-06-05', de: 1000, para: 2000 }, { dia: '2026-06-10', de: 2000, para: 1500 }]
  test('refaz o orçamento de cada dia', () => {
    expect(['04', '05', '09', '10', '20'].map((d) => orcamentoNoDia(1500, mudancas, `2026-06-${d}`))).toEqual([1000, 2000, 2000, 1500, 1500])
  })
  test('uso compara com o orçamento que valia no dia', () => {
    expect(usoDoOrcamento([{ dia: '2026-06-04', gasto: 900 }, { dia: '2026-06-05', gasto: 1800 }], 1500, mudancas)).toBeCloseTo(0.9)
    expect(usoDoOrcamento([], 1500, [])).toBe(1)
  })
  const mes = (extra: Partial<Parameters<typeof projetarMes>[0]> = {}) => projetarMes({
    hoje: '2026-06-11', ateDia: '2026-06-10', teto: 300_000, campanhas: [{ orcamento: 10_000, uso: 1 }],
    gastoPorDia: new Map(Array.from({ length: 10 }, (_, i) => [somarDias('2026-06-01', i), 10_000])), ...extra,
  })
  test('no ritmo exato projeta o teto e não estoura', () => {
    expect(mes()).toMatchObject({ gasto: 100_000, esperado: 100_000, projecao: 300_000, diasRestantes: 20, folgaDia: 0, situacao: 'no ritmo', estouraEm: null })
  })
  test('a projeção usa o orçamento de agora, não a média passada', () => {
    const r = mes({ campanhas: [{ orcamento: 20_000, uso: 1 }] })
    expect(r).toMatchObject({ projecao: 500_000, folgaDia: -10_000, situacao: 'acima', estouraEm: '2026-06-21' })
    expect(mes({ campanhas: [] })).toMatchObject({ projecao: 100_000, situacao: 'abaixo', folgaDia: 10_000 })
  })
  test('virada do mês: o dado é do mês anterior', () => {
    const r = mes({ hoje: '2026-07-01', ateDia: '2026-06-30', gastoPorDia: new Map() })
    expect(r).toMatchObject({ gasto: 0, esperado: 0, diasRestantes: 31, projecao: 310_000 })
    expect(r.curva[0]).toMatchObject({ medido: null, projetado: 10_000 })
  })
  test('teto já estourado aponta o dia em que passou', () => {
    expect(mes({ teto: 45_000 })).toMatchObject({ estouraEm: '2026-06-05', situacao: 'acima' })
  })
  test('a curva é contínua e termina na projeção', () => {
    const { curva, projecao } = mes()
    expect(curva).toHaveLength(30)
    expect(curva[9]).toMatchObject({ medido: 100_000, projetado: 100_000 })
    expect(curva.at(-1)).toMatchObject({ medido: null, projetado: projecao, ideal: 300_000 })
  })
})
