import { diasEntre, diasNoMes, inicioDoMes, somarDias, type Dia } from './datas.ts'

export interface Mudanca { dia: Dia; de: number; para: number }

/** Refaz o orçamento de um dia passado. `mudancas` em ordem; a do próprio dia já vale nele. */
export function orcamentoNoDia(atual: number, mudancas: Mudanca[], dia: Dia) {
  return mudancas.find((m) => m.dia > dia)?.de ?? atual
}

/** Parte do orçamento que a plataforma consegue gastar. Sem histórico, supõe que gasta tudo. */
export function usoDoOrcamento(dias: { dia: Dia; gasto: number }[], atual: number, mudancas: Mudanca[]) {
  let gasto = 0
  let orcado = 0
  for (const d of dias) { gasto += d.gasto; orcado += orcamentoNoDia(atual, mudancas, d.dia) }
  return orcado > 0 ? gasto / orcado : 1
}

export type Situacao = 'abaixo' | 'no ritmo' | 'acima'
export interface Ritmo {
  teto: number; gasto: number; esperado: number; projecao: number; gastoDia: number; diasRestantes: number
  /** Quanto o gasto por dia ainda pode subir sem passar do teto. Negativo: precisa descer. */
  folgaDia: number
  situacao: Situacao
  /** Dia em que o acumulado passa do teto, no ritmo atual. */
  estouraEm: Dia | null
  /** Acumulado por dia do mês, medido até `ateDia` e projetado depois. */
  curva: { dia: Dia; medido: number | null; projetado: number | null; ideal: number }[]
}

export function projetarMes(e: {
  hoje: Dia; ateDia: Dia; teto: number; gastoPorDia: Map<Dia, number>; campanhas: { orcamento: number; uso: number }[]
}): Ritmo {
  const inicio = inicioDoMes(e.hoje)
  const total = diasNoMes(e.hoje)
  // Na virada do mês o último dado ainda é do mês anterior: nada medido, tudo a projetar.
  const medidos = Math.max(0, diasEntre(inicio, e.ateDia) + 1)
  const diasRestantes = total - medidos
  const gastoDia = Math.round(e.campanhas.reduce((s, c) => s + c.orcamento * c.uso, 0))
  const curva: Ritmo['curva'] = []
  let gasto = 0
  let estouraEm: Dia | null = null
  for (let i = 0; i < total; i++) {
    const dia = somarDias(inicio, i)
    if (i < medidos) gasto += e.gastoPorDia.get(dia) ?? 0
    const acumulado = gasto + Math.max(0, i + 1 - medidos) * gastoDia
    if (!estouraEm && acumulado > e.teto) estouraEm = dia
    curva.push({
      dia, medido: i < medidos ? acumulado : null,
      projetado: i >= medidos - 1 ? acumulado : null, ideal: Math.round((e.teto * (i + 1)) / total),
    })
  }
  const projecao = gasto + gastoDia * diasRestantes
  const folgaDia = diasRestantes > 0 ? Math.floor((e.teto - gasto) / diasRestantes) - gastoDia : 0
  const razao = projecao / e.teto
  return {
    teto: e.teto, gasto, esperado: Math.round((e.teto * medidos) / total), projecao, gastoDia, diasRestantes, folgaDia,
    situacao: razao > 1.03 ? 'acima' : razao < 0.9 ? 'abaixo' : 'no ritmo', estouraEm, curva,
  }
}
