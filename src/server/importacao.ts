import { diaLocal, somarDias } from '../core/datas.ts'
import type { Metrica } from '../core/economia.ts'
import { COLUNAS, comparar, lerMetricas, type CampanhaConhecida, type Destino, type ErroDeLinha, type LinhaLida } from '../core/importar.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'

export interface Conferencia {
  total: number; novas: number; atualizadas: number; iguais: number; erros: ErroDeLinha[]
  mudancas: { linha: number; codigo: string; dia: string; antes: Metrica; depois: Metrica }[]
}

function ler(db: Db, csv: string, agora: Date) {
  const campanhas = new Map(db.all<CampanhaConhecida & { codigo: string }>('SELECT c.id, c.codigo, p.margem_bps AS margemBps FROM campanha c JOIN produto p ON p.id = c.produto_id').map((c) => [c.codigo, c]))
  try {
    return lerMetricas(csv, campanhas, diaLocal(agora))
  } catch (e) {
    throw new ErroDeRegra((e as Error).message)
  }
}

export function conferir(db: Db, csv: string, agora: Date): Conferencia & { gravar: LinhaLida[] } {
  const { linhas, erros, total } = ler(db, csv, agora)
  const conta: Record<Destino, number> = { nova: 0, atualizada: 0, igual: 0 }
  const mudancas: Conferencia['mudancas'] = []
  const gravar: LinhaLida[] = []
  for (const l of linhas) {
    const antes = db.get<Metrica>('SELECT impressoes, cliques, gasto, vendas, receita, margem FROM metrica WHERE campanha_id = ? AND dia = ?', l.campanhaId, l.dia)
    const destino = comparar(l, antes)
    conta[destino]++
    if (destino !== 'igual') gravar.push(l)
    if (antes && destino === 'atualizada') mudancas.push({ linha: l.linha, codigo: l.codigo, dia: l.dia, antes, depois: l })
  }
  return { total, novas: conta.nova, atualizadas: conta.atualizada, iguais: conta.igual, erros, mudancas, gravar }
}

export function importar(db: Db, arquivo: string, csv: string, agora: Date) {
  return db.tx(() => {
    const { gravar, ...r } = conferir(db, csv, agora)
    for (const l of gravar) {
      db.run(`INSERT INTO metrica (campanha_id, dia, impressoes, cliques, gasto, vendas, receita, margem) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (campanha_id, dia) DO UPDATE SET impressoes = excluded.impressoes, cliques = excluded.cliques, gasto = excluded.gasto,
        vendas = excluded.vendas, receita = excluded.receita, margem = excluded.margem`,
        l.campanhaId, l.dia, l.impressoes, l.cliques, l.gasto, l.vendas, l.receita, l.margem)
    }
    const { id } = db.run('INSERT INTO importacao (quando, arquivo, novas, atualizadas, iguais, rejeitadas) VALUES (?, ?, ?, ?, ?, ?)',
      agora.toISOString(), arquivo, r.novas, r.atualizadas, r.iguais, r.erros.length)
    for (const e of r.erros) db.run('INSERT INTO importacao_erro VALUES (?, ?, ?, ?)', id, e.linha, e.mensagem, e.conteudo)
    return { id, ...r }
  })
}

const reais = (c: number) => (c / 100).toFixed(2).replace('.', ',')
type LinhaExemplo = Metrica & { codigo: string; dia: string; margemBps: number }
const linhaCsv = (m: LinhaExemplo) => [m.dia, m.codigo, m.impressoes, m.cliques, reais(m.gasto), m.vendas, reais(m.receita), reais(m.margem)].join(';')

/** Um arquivo como a plataforma mandaria: vendas que chegaram depois, linhas repetidas e alguns defeitos. */
export function exemplo(db: Db, agora: Date) {
  const hoje = diaLocal(agora)
  const linhas = db.all<LinhaExemplo>(`SELECT c.codigo, p.margem_bps AS margemBps, m.* FROM metrica m JOIN campanha c ON c.id = m.campanha_id
    JOIN produto p ON p.id = c.produto_id WHERE m.dia >= ? AND m.dia < ? ORDER BY m.dia, c.codigo`, somarDias(hoje, -2), hoje)
  // Já importado uma vez, repete os mesmos números: a conferência mostra tudo igual.
  const repetido = db.get("SELECT 1 FROM importacao WHERE arquivo = 'exemplo.csv' LIMIT 1")
  const corpo = linhas.map((m, i) => {
    if (repetido || i % 3 || !m.vendas) return linhaCsv(m)
    const receita = m.receita + Math.round(m.receita / m.vendas)
    return linhaCsv({ ...m, vendas: Math.min(m.cliques, m.vendas + 1), receita, margem: Math.round((receita * m.margemBps) / 10_000) })
  })
  const ontem = somarDias(hoje, -1)
  corpo.splice(3, 0, `${ontem};LUP-99;5120;140;182,40;6;539,40;226,55`)
  corpo.splice(9, 0, `${ontem};MUR-01;8000;210;1.234;4;876,00;306,60`)
  corpo.push(`${hoje};VIT-01;900;12;9,80;0;0,00;0,00`)
  return [COLUNAS.join(';'), ...corpo].join('\n')
}
