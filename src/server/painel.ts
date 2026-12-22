import { diaLocal, inicioDoMes, somarDias, type Dia } from '../core/datas.ts'
import { somar, type Metrica, type Soma } from '../core/economia.ts'
import { avaliar, caberNoTeto, PADRAO, type Avaliacao, type Parametros } from '../core/recomendar.ts'
import { projetarMes, usoDoOrcamento, type Ritmo } from '../core/ritmo.ts'
import type { Db } from './db.ts'

export interface CampanhaDb {
  id: number; codigo: string; nome: string; ativa: number; orcamento: number; versao: number
  plataformaId: number; plataforma: string; produtoId: number; produto: string; preco: number; margemBps: number
}
export interface AlteracaoDb {
  id: number; campanhaId: number; quando: string; dia: Dia; origem: 'recomendacao' | 'manual' | 'desfazer'
  acao: 'escalar' | 'reduzir' | 'pausar' | 'reativar'
  orcamentoDe: number; orcamentoPara: number; ativaDe: number; ativaPara: number; motivo: string; desfazId: number | null
}
export interface LinhaPainel extends Omit<CampanhaDb, 'ativa'> { ativa: boolean; soma: Soma; uso: number; avaliacao: Avaliacao }
export interface RitmoPlataforma extends Ritmo { id: number; nome: string; ativas: number }
export interface Painel {
  hoje: Dia; ateDia: Dia; janela: { de: Dia; ate: Dia }; parametros: Parametros
  campanhas: LinhaPainel[]; total: Soma; ritmo: RitmoPlataforma[]
}

const SQL_CAMPANHA = `SELECT c.id, c.codigo, c.nome, c.ativa, c.orcamento, c.versao, c.plataforma_id AS plataformaId, f.nome AS plataforma,
  c.produto_id AS produtoId, p.nome AS produto, p.preco, p.margem_bps AS margemBps
  FROM campanha c JOIN plataforma f ON f.id = c.plataforma_id JOIN produto p ON p.id = c.produto_id`
export const SQL_ALTERACAO = `SELECT a.id, a.campanha_id AS campanhaId, a.quando, a.dia, a.origem, a.acao, a.orcamento_de AS orcamentoDe,
  a.orcamento_para AS orcamentoPara, a.ativa_de AS ativaDe, a.ativa_para AS ativaPara, a.motivo, a.desfaz_id AS desfazId FROM alteracao a`

export const lerCampanha = (db: Db, id: number) => db.get<CampanhaDb>(`${SQL_CAMPANHA} WHERE c.id = ?`, id)
export const lerParametros = (db: Db): Parametros => {
  const linha = db.get<{ valores: string }>('SELECT valores FROM parametro WHERE id = 1')
  return linha ? { ...PADRAO, ...(JSON.parse(linha.valores) as Partial<Parametros>) } : PADRAO
}

/** A última mudança que ainda vale. O que foi desfeito não conta: a campanha voltou a ser o que era. */
export function mudancaVigente<T extends Pick<AlteracaoDb, 'id' | 'origem' | 'desfazId'>>(alteracoes: T[]): T | undefined {
  const desfeitas = new Set(alteracoes.map((a) => a.desfazId))
  return alteracoes.filter((a) => a.origem !== 'desfazer' && !desfeitas.has(a.id)).at(-1)
}

export function montarPainel(db: Db, agora: Date): Painel {
  const hoje = diaLocal(agora)
  const parametros = lerParametros(db)
  const ateDia = db.get<{ dia: Dia | null }>('SELECT MAX(dia) AS dia FROM metrica WHERE dia < ?', hoje)?.dia ?? somarDias(hoje, -1)
  const ate = somarDias(ateDia, -parametros.maturacao)
  const de = somarDias(ate, 1 - parametros.janela)
  const mes = inicioDoMes(hoje)
  const desde = [de, mes, somarDias(ateDia, -6)].sort()[0]!

  const metricas = Map.groupBy(
    db.all<Metrica & { dia: Dia; campanhaId: number }>(
      `SELECT campanha_id AS campanhaId, dia, impressoes, cliques, gasto, vendas, receita, margem FROM metrica WHERE dia BETWEEN ? AND ? ORDER BY dia`, desde, ateDia),
    (m) => m.campanhaId)
  const alteracoes = Map.groupBy(db.all<AlteracaoDb>(`${SQL_ALTERACAO} ORDER BY a.id`), (a) => a.campanhaId)

  const campanhas = db.all<CampanhaDb>(`${SQL_CAMPANHA} ORDER BY c.codigo`).map((c): LinhaPainel => {
    const dias = metricas.get(c.id) ?? []
    const historico = alteracoes.get(c.id) ?? []
    const soma = somar(dias.filter((d) => d.dia >= de && d.dia <= ate))
    const uso = usoDoOrcamento(dias.filter((d) => d.dia > somarDias(ateDia, -7)), c.orcamento,
      historico.map((a) => ({ dia: a.dia, de: a.orcamentoDe, para: a.orcamentoPara })))
    const ativa = c.ativa === 1
    const avaliacao = avaliar({
      ativa, orcamento: c.orcamento, soma, uso, hoje,
      produto: { preco: c.preco, margemBps: c.margemBps }, ultimaMudanca: mudancaVigente(historico)?.dia ?? null,
    }, parametros)
    return { ...c, ativa, soma, uso, avaliacao }
  })

  const ritmo = db.all<{ id: number; nome: string; teto: number }>('SELECT id, nome, teto_mes AS teto FROM plataforma ORDER BY id').map((p): RitmoPlataforma => {
    const dela = campanhas.filter((c) => c.plataformaId === p.id)
    const gastoPorDia = new Map<Dia, number>()
    for (const c of dela) for (const m of metricas.get(c.id) ?? []) if (m.dia >= mes) gastoPorDia.set(m.dia, (gastoPorDia.get(m.dia) ?? 0) + m.gasto)
    const ativas = dela.filter((c) => c.ativa)
    return { id: p.id, nome: p.nome, ativas: ativas.length, ...projetarMes({ hoje, ateDia, teto: p.teto, gastoPorDia, campanhas: ativas }) }
  })

  const ajustadas = ritmo.flatMap((r) => caberNoTeto(campanhas.filter((c) => c.plataformaId === r.id), r.folgaDia, r.nome))
  const total = somar(ajustadas.map((c) => c.soma))
  return { hoje, ateDia, janela: { de, ate }, parametros, campanhas: ajustadas, total, ritmo }
}
