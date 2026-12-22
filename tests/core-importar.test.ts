import { describe, expect, test } from 'vitest'
import { comparar, lerDia, lerDinheiro, lerInteiro, lerMetricas, separarCsv } from '../src/core/importar.ts'

const campanhas = new Map([['LUP-01', { id: 1, margemBps: 4200 }], ['MUR-01', { id: 2, margemBps: 1300 }]])
const TOPO = 'data;campanha;impressoes;cliques;gasto;vendas;receita;margem'
const ler = (corpo: string, topo = TOPO) => lerMetricas(`${topo}\n${corpo}`, campanhas, '2026-06-22')
const erro = (linha: string) => ler(linha).erros[0]?.mensagem

describe('valores', () => {
  test('dinheiro nos dois formatos', () => {
    const casos: [string, number][] = [['1.234,56', 123_456], ['1,234.56', 123_456], ['1234.5', 123_450], ['R$ 10', 1000], ['0,07', 7], ['-3,10', -310], ['1.234.567', 123_456_700], ['-0,00', 0]]
    for (const [t, v] of casos) expect(lerDinheiro(t), t).toBe(v)
  })
  test('dinheiro duvidoso ou torto vira erro, não chute', () => {
    expect(lerDinheiro('1.234')).toMatch('ambíguo')
    expect(lerDinheiro('1,234')).toMatch('ambíguo')
    for (const t of ['', 'abc', '1.23.4', '12,345,6', '1e3', '1.2345', '99999999999999999']) expect(lerDinheiro(t), t).toBeTypeOf('string')
  })
  test('inteiros com milhar', () => {
    expect(lerInteiro('12.345')).toBe(12_345)
    expect(lerInteiro('1,234,567')).toBe(1_234_567)
    for (const t of ['', '-1', '3,5', '1.234,567']) expect(lerInteiro(t), t).toBeTypeOf('string')
  })
  test('datas', () => {
    expect(lerDia('05/06/2026')).toBe('2026-06-05')
    expect(lerDia('2026-06-05')).toBe('2026-06-05')
    for (const t of ['31/02/2026', '6/5/2026', '2026-6-5', '']) expect(lerDia(t), t).toBeNull()
  })
})

describe('csv', () => {
  test('aspas, aspas dobradas e quebra de linha dentro do campo', () => {
    const r = separarCsv('a;"b;c"\r\n"d ""e""\nf";g\n\nh;i', ';')
    expect(r.map((l) => l.campos)).toEqual([['a', 'b;c'], ['d "e"\nf', 'g'], ['h', 'i']])
    expect(r.map((l) => l.linha)).toEqual([1, 2, 5])
  })
  test('lê a linha completa', () => {
    expect(ler('2026-06-20;lup-01;1.000;50;75,00;3;269,70;113,27').linhas).toEqual([
      { linha: 2, dia: '2026-06-20', campanhaId: 1, codigo: 'LUP-01', impressoes: 1000, cliques: 50, gasto: 7500, vendas: 3, receita: 26_970, margem: 11_327 }])
  })
  test('cabeçalho em outra ordem, com acento, sinônimo, BOM e vírgula', () => {
    const r = lerMetricas('\uFEFFCampanha,Dia,Impressões,Cliques,Investimento,Pedidos,Faturamento,Margem\r\nLUP-01,20/06/2026,"1,000",50,"1,075.00",3,269.70,113.27\r\n', campanhas, '2026-06-22')
    expect(r.erros).toEqual([])
    expect(r.linhas[0]).toMatchObject({ gasto: 107_500, impressoes: 1000, receita: 26_970 })
  })
  test('sem margem, calcula pela do produto', () => {
    const topo = TOPO.replace(';margem', '')
    expect(ler('2026-06-20;MUR-01;100;5;7,00;1;1.890,00', topo).linhas[0]!.margem).toBe(24_570)
    expect(ler('2026-06-20;MUR-01;100;5;7,00;1;1.890,00;').linhas[0]!.margem).toBe(24_570)
  })
  test('cabeçalho ruim recusa o arquivo todo', () => {
    expect(() => lerMetricas('', campanhas, '2026-06-22')).toThrow('Cabeçalho')
    expect(() => ler('', 'data;campanha;cliques')).toThrow('impressoes, gasto, vendas, receita')
    expect(() => ler('', `${TOPO};custo`)).toThrow('Coluna repetida: gasto')
  })
  test('regras por linha', () => {
    expect(erro('2026-06-22;LUP-01;10;5;1,00;0;0,00;0,00')).toBe('dia ainda não fechou')
    expect(erro('2026-06-20;XYZ;10;5;1,00;0;0,00;0,00')).toBe('campanha XYZ não cadastrada')
    expect(erro('2026-06-20;LUP-01;4;5;1,00;0;0,00;0,00')).toBe('mais cliques que impressões')
    expect(erro('2026-06-20;LUP-01;10;5;1,00;6;60,00;6,00')).toBe('mais vendas que cliques')
    expect(erro('2026-06-20;LUP-01;10;5;1,00;0;60,00;6,00')).toBe('receita sem venda')
    expect(erro('2026-06-20;LUP-01;10;5;1,00;1;60,00;61,00')).toBe('margem maior que a receita')
    expect(erro('2026-06-20;LUP-01;10;5;-1,00;0;0,00;0,00')).toBe('gasto negativo')
    expect(erro('2026-06-20;LUP-01;10;5')).toBe('4 campos, esperava 8')
    expect(erro('2026-06-20;"LUP-01;10;5')).toBe('aspas sem fechar')
  })
  test('junta todos os problemas da linha e segue com as outras', () => {
    const r = ler('ontem;LUP-01;x;5;1,00;0;0,00;0,00\n2026-06-20;LUP-01;10;5;1,00;0;0,00;0,00')
    expect(r.erros).toMatchObject([{ linha: 2, mensagem: 'data inválida; impressoes não é um número inteiro' }])
    expect(r.linhas).toHaveLength(1)
    expect(r.total).toBe(2)
  })
  test('linha repetida é erro, mas uma recusada não bloqueia a boa', () => {
    const boa = '2026-06-20;LUP-01;10;5;1,00;0;0,00;0,00'
    expect(ler(`${boa}\n${boa}`).erros).toMatchObject([{ linha: 3, mensagem: 'repete a linha 2' }])
    const r = ler(`2026-06-20;LUP-01;10;5;1.234;0;0,00;0,00\n${boa}`)
    expect(r.erros).toHaveLength(1)
    expect(r.linhas.map((l) => l.linha)).toEqual([3])
  })
})

test('compara com o que já existe', () => {
  const m = { impressoes: 9, cliques: 3, gasto: 100, vendas: 1, receita: 500, margem: 200 }
  expect(comparar(m, undefined)).toBe('nova')
  expect(comparar(m, { ...m })).toBe('igual')
  expect(comparar(m, { ...m, vendas: 2 })).toBe('atualizada')
})
