import { diaLocal } from '../core/datas.ts'
import type { Acao } from '../core/recomendar.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'
import { lerCampanha, montarPainel, mudancaVigente, SQL_ALTERACAO, type AlteracaoDb } from './painel.ts'

interface Nova { campanhaId: number; versao: number; orcamento: number; ativa: boolean; origem: AlteracaoDb['origem']; motivo: string; desfazId?: number }

/** Único caminho que altera orçamento ou estado de campanha, e sempre junto com o registro. */
export function mudarCampanha(db: Db, agora: Date, m: Nova) {
  return db.tx(() => {
    const c = lerCampanha(db, m.campanhaId)
    if (!c) throw new ErroDeRegra('Campanha não encontrada', 404)
    if (c.versao !== m.versao) throw new ErroDeRegra(`${c.nome} mudou enquanto você olhava`, 409)
    const ativa = m.ativa ? 1 : 0
    if (c.orcamento === m.orcamento && c.ativa === ativa) throw new ErroDeRegra('Nada mudou')
    const acao = c.ativa !== ativa ? (m.ativa ? 'reativar' : 'pausar') : m.orcamento > c.orcamento ? 'escalar' : 'reduzir'
    db.run('UPDATE campanha SET orcamento = ?, ativa = ?, versao = versao + 1 WHERE id = ?', m.orcamento, ativa, c.id)
    return db.run(`INSERT INTO alteracao (campanha_id, quando, dia, origem, acao, orcamento_de, orcamento_para, ativa_de, ativa_para, motivo, desfaz_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      c.id, agora.toISOString(), diaLocal(agora), m.origem, acao, c.orcamento, m.orcamento, c.ativa, ativa, m.motivo, m.desfazId ?? null).id
  })
}

export interface Pedido { campanhaId: number; versao: number; acao: Acao; orcamento: number | null }

/**
 * Aplica o que a pessoa viu, e só isso. O servidor refaz a conta: se um dado novo ou outra mudança
 * alterou a recomendação, nada é gravado, nem as outras do mesmo pedido.
 */
export function aplicarRecomendacoes(db: Db, agora: Date, pedidos: Pedido[]) {
  return db.tx(() => {
    if (new Set(pedidos.map((p) => p.campanhaId)).size !== pedidos.length) throw new ErroDeRegra('Campanha repetida no pedido')
    const { campanhas } = montarPainel(db, agora)
    return pedidos.map((p) => {
      const c = campanhas.find((x) => x.id === p.campanhaId)
      if (!c) throw new ErroDeRegra('Campanha não encontrada', 404)
      const a = c.avaliacao
      if (c.versao !== p.versao || a.acao !== p.acao || a.orcamentoProposto !== p.orcamento) throw new ErroDeRegra(`A recomendação de ${c.nome} mudou`, 409)
      if (a.acao !== 'escalar' && a.acao !== 'reduzir' && a.acao !== 'pausar') throw new ErroDeRegra(`${c.nome} não tem ação a aplicar`)
      return mudarCampanha(db, agora, { campanhaId: c.id, versao: c.versao, orcamento: a.orcamentoProposto ?? c.orcamento, ativa: a.acao !== 'pausar', origem: 'recomendacao', motivo: a.motivo })
    })
  })
}

export function desfazer(db: Db, agora: Date, id: number) {
  return db.tx(() => {
    const alvo = db.get<AlteracaoDb>(`${SQL_ALTERACAO} WHERE a.id = ?`, id)
    if (!alvo) throw new ErroDeRegra('Mudança não encontrada', 404)
    const historico = db.all<AlteracaoDb>(`${SQL_ALTERACAO} WHERE a.campanha_id = ? ORDER BY a.id`, alvo.campanhaId)
    if (mudancaVigente(historico)?.id !== id) throw new ErroDeRegra('Só a última mudança da campanha pode ser desfeita', 409)
    const c = lerCampanha(db, alvo.campanhaId)!
    return mudarCampanha(db, agora, {
      campanhaId: c.id, versao: c.versao, orcamento: alvo.orcamentoDe, ativa: alvo.ativaDe === 1, origem: 'desfazer', desfazId: id, motivo: `Desfaz a mudança ${id}`,
    })
  })
}
