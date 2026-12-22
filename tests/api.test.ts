import { beforeEach, describe, expect, test } from 'vitest'
import { createApp } from '../src/server/app.ts'
import { abrirNode } from '../src/server/db-node.ts'
import type { Db } from '../src/server/db.ts'
import type { LinhaPainel, Painel } from '../src/server/painel.ts'
import { criarTabelas, semear } from '../src/server/schema.ts'

let db: Db
let app: ReturnType<typeof createApp>
let agora: Date
beforeEach(() => {
  agora = new Date('2026-06-22T15:00:00Z')
  db = abrirNode()
  criarTabelas(db)
  semear(db, agora)
  app = createApp(db, () => agora)
})
const pedir = async <T = Record<string, unknown>>(url: string, metodo = 'GET', corpo?: unknown) => {
  const r = await app.request(url, { method: metodo, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) })
  return { status: r.status, dados: (await r.json()) as T }
}
const painel = async () => (await pedir<Painel>('/api/painel')).dados
const com = async (acao: string) => (await painel()).campanhas.filter((c) => c.avaliacao.acao === acao)
const item = (c: LinhaPainel) => ({ campanhaId: c.id, versao: c.versao, acao: c.avaliacao.acao, orcamento: c.avaliacao.orcamentoProposto })
const aplicar = (...cs: LinhaPainel[]) => pedir<{ ids: number[]; erro?: string }>('/api/recomendacoes/aplicar', 'POST', { itens: cs.map(item) })

describe('painel', () => {
  test('a semente mostra todas as ações, em qualquer dia do mês', async () => {
    for (const dia of ['2026-06-22T15:00:00Z', '2026-07-01T04:00:00Z', '2027-02-28T15:00:00Z']) {
      agora = new Date(dia)
      db = abrirNode(); criarTabelas(db); semear(db, agora); app = createApp(db, () => agora)
      expect(new Set((await painel()).campanhas.map((c) => c.avaliacao.acao)), dia).toEqual(new Set(['escalar', 'reduzir', 'pausar', 'manter', 'aguardar', null]))
    }
  })
  test('a janela ignora os dias que ainda recebem vendas', async () => {
    expect(await painel()).toMatchObject({ hoje: '2026-06-22', ateDia: '2026-06-21', janela: { de: '2026-06-06', ate: '2026-06-19' } })
  })
  test('semear de novo não duplica', () => {
    semear(db, agora)
    expect(db.get('SELECT COUNT(*) AS n FROM campanha')).toEqual({ n: 18 })
  })
  test('banco sem campanha nem métrica responde', async () => {
    const vazio = abrirNode(); criarTabelas(vazio)
    const r = await createApp(vazio, () => agora).request('/api/painel')
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ campanhas: [], total: { gasto: 0 } })
  })
})

describe('aplicar', () => {
  test('muda o orçamento, registra o motivo e entra em carência', async () => {
    const [c] = await com('escalar')
    expect((await aplicar(c!)).status).toBe(200)
    const depois = (await painel()).campanhas.find((x) => x.id === c!.id)!
    expect(depois).toMatchObject({ orcamento: c!.avaliacao.orcamentoProposto, versao: c!.versao + 1, avaliacao: { acao: 'aguardar' } })
    const { dados } = await pedir<Record<string, unknown>[]>('/api/alteracoes')
    expect(dados[0]).toMatchObject({ campanhaId: c!.id, origem: 'recomendacao', orcamentoDe: c!.orcamento, orcamentoPara: c!.avaliacao.orcamentoProposto, motivo: c!.avaliacao.motivo, dia: '2026-06-22', podeDesfazer: true })
  })
  test('repetir o mesmo pedido dá conflito e não aplica duas vezes', async () => {
    const [c] = await com('escalar')
    await aplicar(c!)
    expect((await aplicar(c!)).status).toBe(409)
    expect((await painel()).campanhas.find((x) => x.id === c!.id)!.orcamento).toBe(c!.avaliacao.orcamentoProposto)
  })
  test('lote é tudo ou nada', async () => {
    const [a] = await com('escalar')
    const [b] = await com('reduzir')
    const r = await aplicar(a!, { ...b!, versao: 99 })
    expect(r.status).toBe(409)
    expect((await painel()).campanhas.find((x) => x.id === a!.id)!.orcamento).toBe(a!.orcamento)
  })
  test('aplica todas de uma vez', async () => {
    const todas = (await painel()).campanhas.filter((c) => ['escalar', 'reduzir', 'pausar'].includes(c.avaliacao.acao ?? ''))
    expect((await aplicar(...todas)).dados.ids).toHaveLength(todas.length)
    expect((await painel()).campanhas.filter((c) => c.avaliacao.acao === 'pausar')).toEqual([])
  })
  test('pausar tira o gasto da projeção na hora', async () => {
    const [c] = await com('pausar')
    const antes = (await painel()).ritmo.find((r) => r.id === c!.plataformaId)!
    await aplicar(c!)
    const depois = (await painel()).ritmo.find((r) => r.id === c!.plataformaId)!
    expect(depois.projecao).toBeLessThan(antes.projecao)
    expect(depois.gasto).toBe(antes.gasto)
  })
  test('orçamento forjado, espera e repetida são recusados', async () => {
    const [c] = await com('escalar')
    expect((await pedir('/api/recomendacoes/aplicar', 'POST', { itens: [{ ...item(c!), orcamento: 9_999_900 }] })).status).toBe(409)
    expect((await aplicar((await com('aguardar'))[0]!)).status).toBe(422)
    expect((await aplicar(c!, c!)).status).toBe(422)
    expect((await pedir('/api/recomendacoes/aplicar', 'POST', { itens: [] })).status).toBe(400)
  })
  test('dado novo que muda a recomendação derruba o pedido antigo', async () => {
    const [c] = await com('escalar')
    const csv = `data;campanha;impressoes;cliques;gasto;vendas;receita\n2026-06-19;${c!.codigo};900000;30000;60000,00;0;0,00`
    expect((await pedir('/api/importacoes', 'POST', { arquivo: 'a.csv', csv })).status).toBe(201)
    expect((await aplicar(c!)).status).toBe(409)
  })
})

describe('desfazer', () => {
  test('volta o orçamento, libera a carência e só vale uma vez', async () => {
    const [c] = await com('escalar')
    const id = (await aplicar(c!)).dados.ids[0]
    expect((await pedir(`/api/alteracoes/${id}/desfazer`, 'POST')).status).toBe(200)
    expect((await painel()).campanhas.find((x) => x.id === c!.id)).toMatchObject({ orcamento: c!.orcamento, avaliacao: { acao: 'escalar' } })
    expect((await pedir(`/api/alteracoes/${id}/desfazer`, 'POST')).status).toBe(409)
  })
  test('só a última mudança que ainda vale', async () => {
    const lista = (await pedir<{ id: number; campanhaId: number; podeDesfazer: boolean }[]>('/api/alteracoes')).dados
    const velha = lista.find((l) => !l.podeDesfazer)!
    expect((await pedir(`/api/alteracoes/${velha.id}/desfazer`, 'POST')).status).toBe(409)
    const nova = lista.find((l) => l.campanhaId === velha.campanhaId && l.podeDesfazer)!
    await pedir(`/api/alteracoes/${nova.id}/desfazer`, 'POST')
    expect((await pedir(`/api/alteracoes/${velha.id}/desfazer`, 'POST')).status).toBe(200)
    expect((await pedir('/api/alteracoes/9999/desfazer', 'POST')).status).toBe(404)
  })
})

describe('campanhas', () => {
  test('mudança manual exige motivo, versão certa e valor diferente', async () => {
    const url = '/api/campanhas/1'
    const { campanha } = (await pedir<{ campanha: LinhaPainel }>(url)).dados
    const base = { versao: campanha.versao, motivo: 'Teste de verba' }
    expect((await pedir(url, 'PATCH', { ...base, orcamento: 5555, motivo: '' })).status).toBe(400)
    expect((await pedir(url, 'PATCH', { ...base, orcamento: 100 })).status).toBe(400)
    expect((await pedir(url, 'PATCH', { ...base, orcamento: campanha.orcamento })).status).toBe(422)
    expect((await pedir(url, 'PATCH', { ...base, orcamento: 5555 })).status).toBe(200)
    expect((await pedir(url, 'PATCH', { ...base, orcamento: 6666 })).status).toBe(409)
    expect((await pedir(url, 'PATCH', { ...base, versao: campanha.versao + 1, ativa: false })).status).toBe(200)
    expect((await pedir<{ campanha: LinhaPainel }>(url)).dados.campanha).toMatchObject({ ativa: false, orcamento: 5555, avaliacao: { acao: null } })
  })
  test('campanha nova espera dados; código não repete', async () => {
    const nova = { codigo: 'lup-77', nome: 'Teste', plataformaId: 1, produtoId: 1, orcamento: 5000 }
    const { status, dados } = await pedir<{ id: number }>('/api/campanhas', 'POST', nova)
    expect(status).toBe(201)
    const d = (await pedir<{ campanha: LinhaPainel; serie: unknown[] }>(`/api/campanhas/${dados.id}`)).dados
    expect(d.campanha).toMatchObject({ codigo: 'LUP-77', avaliacao: { acao: 'aguardar', motivo: 'Sem cliques no período.' } })
    expect((await pedir('/api/campanhas', 'POST', nova)).status).toBe(409)
    expect((await pedir('/api/campanhas', 'POST', { ...nova, codigo: 'X-1', produtoId: 99 })).status).toBe(404)
  })
  test('id inexistente ou torto', async () => {
    expect((await pedir('/api/campanhas/999')).status).toBe(404)
    expect((await pedir('/api/campanhas/abc')).status).toBe(400)
  })
})

describe('importação', () => {
  test('conferir não grava; gravar duas vezes não soma', async () => {
    const { csv } = (await pedir<{ csv: string }>('/api/importacoes/exemplo')).dados
    const antes = db.get('SELECT SUM(gasto) AS g, SUM(vendas) AS v FROM metrica')
    const c = (await pedir<{ novas: number; atualizadas: number; iguais: number; erros: unknown[]; mudancas: unknown[] }>('/api/importacoes/conferir', 'POST', { csv })).dados
    expect(db.get('SELECT SUM(gasto) AS g, SUM(vendas) AS v FROM metrica')).toEqual(antes)
    expect(c.atualizadas).toBeGreaterThan(0)
    expect(c.mudancas).toHaveLength(c.atualizadas)
    expect(c.erros).toHaveLength(3)

    expect((await pedir('/api/importacoes', 'POST', { arquivo: 'e.csv', csv })).dados).toMatchObject({ atualizadas: c.atualizadas, iguais: c.iguais })
    const gravado = db.get('SELECT SUM(gasto) AS g, SUM(vendas) AS v FROM metrica')
    const segunda = (await pedir<{ id: number }>('/api/importacoes', 'POST', { arquivo: 'e.csv', csv })).dados
    expect(segunda).toMatchObject({ novas: 0, atualizadas: 0, iguais: c.iguais + c.atualizadas })
    expect(db.get('SELECT SUM(gasto) AS g, SUM(vendas) AS v FROM metrica')).toEqual(gravado)
    expect((await pedir(`/api/importacoes/${segunda.id}/erros`)).dados).toEqual(c.erros)
  })
  test('o exemplo, depois de importado, não traz novidade', async () => {
    const csv = async () => (await pedir<{ csv: string }>('/api/importacoes/exemplo')).dados.csv
    await pedir('/api/importacoes', 'POST', { arquivo: 'exemplo.csv', csv: await csv() })
    expect((await pedir('/api/importacoes/conferir', 'POST', { csv: await csv() })).dados).toMatchObject({ novas: 0, atualizadas: 0 })
  })
  test('cabeçalho errado e arquivo vazio', async () => {
    expect(await pedir('/api/importacoes', 'POST', { arquivo: 'x', csv: 'a;b\n1;2' })).toMatchObject({ status: 422, dados: { erro: expect.stringContaining('Faltam colunas') } })
    expect((await pedir('/api/importacoes/conferir', 'POST', { csv: '' })).status).toBe(400)
  })
})

describe('ajustes', () => {
  test('mais confiança decide menos', async () => {
    const p = await painel()
    const decididas = (x: Painel) => x.campanhas.filter((c) => ['escalar', 'reduzir', 'pausar', 'manter'].includes(c.avaliacao.acao ?? '')).length
    expect((await pedir('/api/parametros', 'PUT', { ...p.parametros, confianca: 80 })).status).toBe(200)
    const frouxo = decididas(await painel())
    await pedir('/api/parametros', 'PUT', { ...p.parametros, confianca: 99 })
    expect(decididas(await painel())).toBeLessThan(frouxo)
    expect((await pedir('/api/parametros', 'PUT', { ...p.parametros, confianca: 50 })).status).toBe(400)
    expect((await pedir('/api/parametros', 'PUT', { ...p.parametros, minCliques: 0 })).status).toBe(400)
  })
  test('teto menor segura os aumentos', async () => {
    const [c] = await com('escalar')
    expect((await pedir(`/api/plataformas/${c!.plataformaId}/teto`, 'PUT', { teto: 100_000 })).status).toBe(200)
    expect((await painel()).campanhas.find((x) => x.id === c!.id)!.avaliacao.acao).toBe('manter')
    expect((await pedir('/api/plataformas/99/teto', 'PUT', { teto: 100_000 })).status).toBe(404)
  })
  test('produto: cria, edita, não repete nome', async () => {
    const novo = { nome: 'Balança de precisão', preco: 15_900, margemBps: 3000 }
    const { dados, status } = await pedir<{ id: number }>('/api/produtos', 'POST', novo)
    expect(status).toBe(201)
    expect((await pedir('/api/produtos', 'POST', novo)).status).toBe(409)
    expect((await pedir(`/api/produtos/${dados.id}`, 'PUT', { ...novo, margemBps: 3500 })).status).toBe(200)
    expect((await pedir(`/api/produtos/${dados.id}`, 'PUT', { ...novo, margemBps: 0 })).status).toBe(400)
    expect((await pedir('/api/produtos/999', 'PUT', { ...novo, nome: 'Outro' })).status).toBe(404)
  })
  test('JSON quebrado', async () => {
    expect((await app.request('/api/produtos', { method: 'POST', body: '{' })).status).toBe(400)
  })
})
