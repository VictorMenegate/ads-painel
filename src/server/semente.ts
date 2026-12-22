import { diaLocal, diasNoMes, somarDias } from '../core/datas.ts'
import { PADRAO } from '../core/recomendar.ts'
import type { Db } from './db.ts'

/** Sorteio com semente fixa: mesma história em toda instalação, só deslocada para a data de hoje. */
function sorteador(semente: number) {
  let s = semente
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// nome, preço, margem em pontos-base
const PRODUTOS: [string, number, number][] = [
  ['Café em grãos 1 kg', 8990, 4200],
  ['Assinatura mensal', 7900, 5500],
  ['Moedor manual', 24900, 3100],
  ['Prensa francesa', 13900, 3800],
  ['Máquina de espresso', 189000, 1300],
  ['Chaleira bico fino', 32900, 2400],
  ['Filtros, 300 un.', 3990, 4800],
  ['Kit coado', 21900, 3500],
]

interface C {
  p: number; prod: number; nome: string
  orc: number; uso: number; cpc: number; ctr: number
  /** Conversão real em relação à de equilíbrio: 1 empata, 2 dobra a margem que paga a mídia. */
  forca: number
  dias?: number
  /** Orçamentos anteriores: [dias atrás, valor de antes, veio de recomendação]. */
  antes?: [number, number, boolean][]
  pausadaHa?: number
}
const CAMPANHAS: C[] = [
  { p: 1, prod: 1, nome: 'Grãos, marca', orc: 14000, uso: 0.95, cpc: 105, ctr: 0.062, forca: 2.1, antes: [[24, 11700, true]] },
  { p: 1, prod: 5, nome: 'Espresso, genérica', orc: 52000, uso: 0.98, cpc: 215, ctr: 0.031, forca: 0.45 },
  { p: 1, prod: 2, nome: 'Assinatura, busca', orc: 21000, uso: 0.93, cpc: 140, ctr: 0.044, forca: 1.55 },
  { p: 1, prod: 3, nome: 'Moedor, comparativo', orc: 16000, uso: 0.9, cpc: 165, ctr: 0.028, forca: 1.08 },
  { p: 1, prod: 6, nome: 'Chaleira, busca', orc: 9000, uso: 0.88, cpc: 190, ctr: 0.025, forca: 1.3 },
  { p: 1, prod: 7, nome: 'Filtros, marca', orc: 12000, uso: 0.41, cpc: 48, ctr: 0.071, forca: 2.3 },
  { p: 2, prod: 8, nome: 'Kit coado, vídeo', orc: 30000, uso: 1, cpc: 92, ctr: 0.012, forca: 0.66, antes: [[33, 25000, false]] },
  { p: 2, prod: 2, nome: 'Assinatura, público parecido', orc: 24000, uso: 0.99, cpc: 88, ctr: 0.014, forca: 1.5 },
  { p: 2, prod: 5, nome: 'Espresso, remarketing', orc: 38000, uso: 0.96, cpc: 130, ctr: 0.018, forca: 1.75, antes: [[3, 31500, true], [19, 26000, true]] },
  { p: 2, prod: 4, nome: 'Prensa, carrossel', orc: 17000, uso: 0.97, cpc: 96, ctr: 0.011, forca: 0.32 },
  { p: 2, prod: 1, nome: 'Grãos, interesse', orc: 15000, uso: 0.98, cpc: 71, ctr: 0.013, forca: 0.97 },
  { p: 2, prod: 3, nome: 'Moedor, vídeo curto', orc: 11000, uso: 0.95, cpc: 78, ctr: 0.009, forca: 1.4, dias: 5 },
  { p: 2, prod: 7, nome: 'Filtros, amplo', orc: 13000, uso: 0.97, cpc: 64, ctr: 0.01, forca: 0.4, pausadaHa: 12 },
  { p: 3, prod: 4, nome: 'Prensa, destaque', orc: 16000, uso: 0.94, cpc: 81, ctr: 0.021, forca: 1.85 },
  { p: 3, prod: 1, nome: 'Grãos, categoria', orc: 19000, uso: 0.92, cpc: 58, ctr: 0.026, forca: 1.62, antes: [[15, 16000, true]] },
  { p: 3, prod: 6, nome: 'Chaleira, destaque', orc: 14000, uso: 0.96, cpc: 98, ctr: 0.017, forca: 0.6, antes: [[28, 20000, true]] },
  { p: 3, prod: 8, nome: 'Kit coado, categoria', orc: 13000, uso: 0.9, cpc: 87, ctr: 0.022, forca: 1.12 },
  { p: 3, prod: 3, nome: 'Moedor, concorrentes', orc: 2500, uso: 0.85, cpc: 135, ctr: 0.015, forca: 0.8 },
]
const HISTORICO = 75

/** Dados fictícios. Só entra com o banco vazio. */
export function semear(db: Db, agora = new Date()) {
  if (db.get('SELECT 1 FROM plataforma LIMIT 1')) return
  const sorte = sorteador(20260)
  const hoje = diaLocal(agora)
  const instante = (diasAtras: number, hora: number) => `${somarDias(hoje, -diasAtras)}T${hora}:${10 + diasAtras % 45}:00.000Z`

  db.tx(() => {
    // O teto acompanha o gasto da semente para o cenário não depender do dia em que se instala.
    const tetos = [1.09, 0.86, 1.4]
    for (const [i, [nome, prefixo]] of ([['Lupa', 'LUP'], ['Mural', 'MUR'], ['Vitrine', 'VIT']] as const).entries()) {
      const porDia = CAMPANHAS.filter((c) => c.p === i + 1 && !c.pausadaHa).reduce((s, c) => s + c.orc * c.uso, 0)
      db.run('INSERT INTO plataforma (nome, prefixo, teto_mes) VALUES (?, ?, ?)', nome, prefixo, Math.round((porDia * diasNoMes(hoje) * tetos[i]!) / 50000) * 50000)
    }
    for (const p of PRODUTOS) db.run('INSERT INTO produto (nome, preco, margem_bps) VALUES (?, ?, ?)', ...p)
    db.run('INSERT INTO parametro (id, valores) VALUES (1, ?)', JSON.stringify(PADRAO))

    const seq = [0, 0, 0]
    const mudancas: { diasAtras: number; gravar: () => void }[] = []
    for (const c of CAMPANHAS) {
      const [, preco, margemBps] = PRODUTOS[c.prod - 1]!
      const codigo = `${['LUP', 'MUR', 'VIT'][c.p - 1]}-${String(++seq[c.p - 1]!).padStart(2, '0')}`
      const { id } = db.run('INSERT INTO campanha (codigo, nome, plataforma_id, produto_id, ativa, orcamento) VALUES (?, ?, ?, ?, ?, ?)',
        codigo, c.nome, c.p, c.prod, c.pausadaHa ? 0 : 1, c.orc)
      const antes = [...(c.antes ?? [])].sort((a, b) => a[0] - b[0])
      const orcamentoHa = (d: number) => antes.filter(([ha]) => d > ha).at(-1)?.[1] ?? c.orc

      const conversao = (c.forca * c.cpc) / ((preco * margemBps) / 10_000)
      for (let d = Math.min(c.dias ?? HISTORICO, HISTORICO); d >= 1; d--) {
        if (c.pausadaHa && d <= c.pausadaHa) continue
        const semana = 1 + 0.09 * Math.sin((d * 2 * Math.PI) / 7)
        const cliques = Math.max(1, Math.round((orcamentoHa(d) * c.uso * semana * (0.92 + sorte() * 0.16)) / c.cpc))
        const gasto = Math.round(cliques * c.cpc * (0.96 + sorte() * 0.08))
        // Nos dois últimos dias parte das vendas ainda não foi atribuída.
        const atraso = d === 1 ? 0.45 : d === 2 ? 0.75 : 1
        let vendas = 0
        for (let k = 0; k < cliques; k++) if (sorte() < conversao * atraso) vendas++
        let receita = 0
        for (let k = 0; k < vendas; k++) receita += Math.round(preco * (0.94 + sorte() * 0.12))
        db.run('INSERT INTO metrica (campanha_id, dia, impressoes, cliques, gasto, vendas, receita, margem) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          id, somarDias(hoje, -d), Math.round(cliques / (c.ctr * (0.93 + sorte() * 0.14))), cliques, gasto, vendas, receita, Math.round((receita * margemBps) / 10_000))
      }

      const registrar = (diasAtras: number, origem: string, acao: string, de: number, para: number, ativaPara: number, motivo: string) => mudancas.push({
        diasAtras, gravar: () => db.run(`INSERT INTO alteracao (campanha_id, quando, dia, origem, acao, orcamento_de, orcamento_para, ativa_de, ativa_para, motivo)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`, id, instante(diasAtras, 13), somarDias(hoje, -diasAtras), origem, acao, de, para, ativaPara, motivo),
      })
      for (const [i, [ha, de, daRegra]] of antes.entries()) {
        const para = antes[i - 1]?.[1] ?? c.orc
        registrar(ha, daRegra ? 'recomendacao' : 'manual', para > de ? 'escalar' : 'reduzir', de, para, 1,
          !daRegra ? 'Lançamento do kit novo' : para > de ? 'Faixa de conversão inteira acima do equilíbrio.' : 'Faixa de conversão inteira abaixo do equilíbrio.')
      }
      if (c.pausadaHa) registrar(c.pausadaHa, 'recomendacao', 'pausar', c.orc, c.orc, 0, 'Faixa de conversão inteira abaixo do equilíbrio.')
    }
    for (const m of mudancas.sort((a, b) => b.diasAtras - a.diasAtras)) m.gravar()

    for (const [ha, arquivo, novas, atualizadas, iguais, rejeitadas] of [[8, 'metricas-semana-1.csv', 112, 0, 0, 0], [2, 'metricas-semana-2.csv', 78, 31, 3, 2]] as const) {
      const { id } = db.run('INSERT INTO importacao (quando, arquivo, novas, atualizadas, iguais, rejeitadas) VALUES (?, ?, ?, ?, ?, ?)', instante(ha, 11), arquivo, novas, atualizadas, iguais, rejeitadas)
      if (!rejeitadas) continue
      const dia = somarDias(hoje, -4)
      db.run('INSERT INTO importacao_erro VALUES (?, ?, ?, ?)', id, 41, 'mais vendas que cliques', `${dia};MUR-04;9120;12;11,40;31;4309,00;1637,42`)
      db.run('INSERT INTO importacao_erro VALUES (?, ?, ?, ?)', id, 87, 'campanha VIT-09 não cadastrada', `${dia};VIT-09;4410;96;77,80;3;269,70;113,27`)
    }
  })
}
