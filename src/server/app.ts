import { Hono } from 'hono'
import { z } from 'zod'
import { somarDias } from '../core/datas.ts'
import type { Metrica } from '../core/economia.ts'
import { CONFIANCAS, type Confianca } from '../core/estatistica.ts'
import { ACOES, evolucaoDaFaixa, ORCAMENTO_MINIMO } from '../core/recomendar.ts'
import type { Db } from './db.ts'
import { ErroDeRegra, tratarErros } from './erros.ts'
import { conferir, exemplo, importar } from './importacao.ts'
import { aplicarRecomendacoes, desfazer, mudarCampanha } from './mudancas.ts'
import { lerCampanha, montarPainel, mudancaVigente, SQL_ALTERACAO, type AlteracaoDb } from './painel.ts'

const id = z.coerce.number().int().positive()
const versao = z.number().int().positive()
const orcamento = z.number().int().min(ORCAMENTO_MINIMO, 'mínimo de R$ 5,00').max(100_000_000)
const motivo = z.string().trim().min(3, 'mínimo de 3 letras').max(200)
const texto = z.string().trim().min(1, 'obrigatório').max(80)
const inteiro = (min: number, max: number) => z.number().int().min(min).max(max)
const zCsv = z.string().min(1, 'vazio').max(5_000_000, 'arquivo grande demais')
const zProduto = z.object({ nome: texto, preco: inteiro(1, 100_000_000), margemBps: inteiro(1, 9999) })
const zParametros = z.object({
  janela: inteiro(3, 60), maturacao: inteiro(0, 14), carencia: inteiro(0, 30),
  confianca: z.number().refine((n): n is Confianca => CONFIANCAS.includes(n as Confianca), 'valor não aceito'),
  minCliques: inteiro(30, 100_000), minVendas: inteiro(3, 1000),
  passoAumentoPct: inteiro(5, 100), passoReducaoPct: inteiro(5, 90), corteCoberturaPct: inteiro(0, 100),
})

export function createApp(db: Db, relogio: () => Date = () => new Date()) {
  const app = new Hono()
  tratarErros(app)

  app.get('/api/painel', (c) => c.json(montarPainel(db, relogio())))

  app.get('/api/campanhas/:id', (c) => {
    const n = id.parse(c.req.param('id'))
    const painel = montarPainel(db, relogio())
    const campanha = painel.campanhas.find((x) => x.id === n)
    if (!campanha) throw new ErroDeRegra('Campanha não encontrada', 404)
    const serie = db.all<Metrica & { dia: string }>('SELECT dia, impressoes, cliques, gasto, vendas, receita, margem FROM metrica WHERE campanha_id = ? AND dia BETWEEN ? AND ? ORDER BY dia', n, somarDias(painel.ateDia, -65), painel.ateDia)
    const { de, ate } = painel.janela
    return c.json({
      campanha, janela: painel.janela, parametros: painel.parametros, serie,
      evolucao: evolucaoDaFaixa(serie.filter((d) => d.dia >= de && d.dia <= ate), painel.parametros.confianca),
      alteracoes: db.all<AlteracaoDb>(`${SQL_ALTERACAO} WHERE a.campanha_id = ? ORDER BY a.id DESC`, n),
    })
  })
  app.post('/api/campanhas', async (c) => {
    const e = z.object({
      codigo: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/, 'use letras, números, hífen'),
      nome: texto, plataformaId: id, produtoId: id, orcamento,
    }).parse(await c.req.json())
    if (!db.get('SELECT 1 FROM plataforma WHERE id = ?', e.plataformaId)) throw new ErroDeRegra('Plataforma não encontrada', 404)
    if (!db.get('SELECT 1 FROM produto WHERE id = ?', e.produtoId)) throw new ErroDeRegra('Produto não encontrado', 404)
    if (db.get('SELECT 1 FROM campanha WHERE codigo = ?', e.codigo)) throw new ErroDeRegra(`O código ${e.codigo} já existe`, 409)
    const r = db.run('INSERT INTO campanha (codigo, nome, plataforma_id, produto_id, orcamento) VALUES (?, ?, ?, ?, ?)', e.codigo, e.nome, e.plataformaId, e.produtoId, e.orcamento)
    return c.json({ id: r.id }, 201)
  })
  app.patch('/api/campanhas/:id', async (c) => {
    const n = id.parse(c.req.param('id'))
    const e = z.object({ versao, orcamento: orcamento.optional(), ativa: z.boolean().optional(), motivo }).parse(await c.req.json())
    const atual = lerCampanha(db, n)
    if (!atual) throw new ErroDeRegra('Campanha não encontrada', 404)
    mudarCampanha(db, relogio(), { campanhaId: n, versao: e.versao, orcamento: e.orcamento ?? atual.orcamento, ativa: e.ativa ?? atual.ativa === 1, origem: 'manual', motivo: e.motivo })
    return c.json({ ok: true })
  })

  app.post('/api/recomendacoes/aplicar', async (c) => {
    const { itens } = z.object({
      itens: z.array(z.object({ campanhaId: id, versao, acao: z.enum(ACOES), orcamento: z.number().int().nullable() })).min(1).max(500),
    }).parse(await c.req.json())
    return c.json({ ids: aplicarRecomendacoes(db, relogio(), itens) })
  })

  app.get('/api/alteracoes', (c) => {
    const linhas = db.all<AlteracaoDb & { campanha: string; codigo: string; plataforma: string }>(`${SQL_ALTERACAO.replace(' FROM alteracao a', '')},
      c.nome AS campanha, c.codigo, f.nome AS plataforma FROM alteracao a JOIN campanha c ON c.id = a.campanha_id JOIN plataforma f ON f.id = c.plataforma_id ORDER BY a.id`)
    const vigentes = new Set([...Map.groupBy(linhas, (l) => l.campanhaId).values()].map((l) => mudancaVigente(l)?.id))
    const desfeitas = new Set(linhas.map((l) => l.desfazId))
    return c.json(linhas.map((l) => ({ ...l, podeDesfazer: vigentes.has(l.id), desfeita: desfeitas.has(l.id) })).reverse())
  })
  app.post('/api/alteracoes/:id/desfazer', (c) => c.json({ id: desfazer(db, relogio(), id.parse(c.req.param('id'))) }))

  app.put('/api/plataformas/:id/teto', async (c) => {
    const { teto } = z.object({ teto: inteiro(100, 10_000_000_000) }).parse(await c.req.json())
    if (!db.run('UPDATE plataforma SET teto_mes = ? WHERE id = ?', teto, id.parse(c.req.param('id'))).mudou) throw new ErroDeRegra('Plataforma não encontrada', 404)
    return c.json({ ok: true })
  })

  app.get('/api/produtos', (c) => c.json(db.all<{ nome: string }>(`SELECT p.id, p.nome, p.preco, p.margem_bps AS margemBps, COUNT(c.id) AS campanhas
    FROM produto p LEFT JOIN campanha c ON c.produto_id = p.id GROUP BY p.id`).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))))
  const nomeLivre = (nome: string, exceto = 0) => {
    if (db.get('SELECT 1 FROM produto WHERE nome = ? AND id <> ?', nome, exceto)) throw new ErroDeRegra('Já existe um produto com esse nome', 409)
  }
  app.post('/api/produtos', async (c) => {
    const e = zProduto.parse(await c.req.json())
    nomeLivre(e.nome)
    return c.json({ id: db.run('INSERT INTO produto (nome, preco, margem_bps) VALUES (?, ?, ?)', e.nome, e.preco, e.margemBps).id }, 201)
  })
  app.put('/api/produtos/:id', async (c) => {
    const n = id.parse(c.req.param('id'))
    const e = zProduto.parse(await c.req.json())
    nomeLivre(e.nome, n)
    if (!db.run('UPDATE produto SET nome = ?, preco = ?, margem_bps = ? WHERE id = ?', e.nome, e.preco, e.margemBps, n).mudou) throw new ErroDeRegra('Produto não encontrado', 404)
    return c.json({ ok: true })
  })

  app.put('/api/parametros', async (c) => {
    db.run('INSERT INTO parametro (id, valores) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET valores = excluded.valores', JSON.stringify(zParametros.parse(await c.req.json())))
    return c.json({ ok: true })
  })

  app.get('/api/importacoes', (c) => c.json(db.all('SELECT * FROM importacao ORDER BY id DESC LIMIT 100')))
  app.get('/api/importacoes/exemplo', (c) => c.json({ csv: exemplo(db, relogio()) }))
  app.get('/api/importacoes/:id/erros', (c) => c.json(db.all('SELECT linha, mensagem, conteudo FROM importacao_erro WHERE importacao_id = ? ORDER BY linha', id.parse(c.req.param('id')))))
  app.post('/api/importacoes/conferir', async (c) => {
    const { csv } = z.object({ csv: zCsv }).parse(await c.req.json())
    const { gravar: _, ...r } = conferir(db, csv, relogio())
    return c.json(r)
  })
  app.post('/api/importacoes', async (c) => {
    const { arquivo, csv } = z.object({ arquivo: z.string().trim().min(1).max(120), csv: zCsv }).parse(await c.req.json())
    return c.json(importar(db, arquivo, csv, relogio()), 201)
  })
  return app
}
