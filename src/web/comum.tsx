import { useLayoutEffect, useRef, useState } from 'react'
import type { Acao } from '../core/recomendar.ts'
import type { LinhaPainel } from '../server/painel.ts'
import { api } from './kit/api.ts'
import { dinheiro } from './kit/formato.ts'

export const NOME_ACAO: Record<Acao, string> = { escalar: 'Escalar', reduzir: 'Reduzir', pausar: 'Pausar', manter: 'Manter', aguardar: 'Aguardar' }
export const temAcao = (c: LinhaPainel) => c.avaliacao.acao === 'escalar' || c.avaliacao.acao === 'reduzir' || c.avaliacao.acao === 'pausar'

const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
export const vezes = (n: number | null) => (n === null ? 'sem gasto' : `${decimal.format(n)}×`)
export const curto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
export const semCentavos = (c: number) => dinheiro(Math.round(c / 100) * 100).replace(/,00$/, '')
export const comSinal = (c: number) => (c > 0 ? `+${semCentavos(c)}` : semCentavos(c))
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** Forma além da cor: a ação se lê também sem distinguir verde de vermelho. */
export function Marca({ acao, r = 7 }: { acao: Acao; r?: number }) {
  const classe = `marca-acao m-${acao}`
  if (acao === 'escalar') return <path className={classe} d={`M0,${-r * 1.15}L${r * 1.1},${r * 0.8}H${-r * 1.1}Z`} />
  if (acao === 'reduzir') return <path className={classe} d={`M0,${r * 1.15}L${r * 1.1},${-r * 0.8}H${-r * 1.1}Z`} />
  if (acao === 'pausar') return <rect className={classe} x={-r * 0.9} y={-r * 0.9} width={r * 1.8} height={r * 1.8} rx="1.5" />
  return <circle className={classe} r={r * 0.9} />
}
export const SeloAcao = ({ acao }: { acao: Acao | null }) => (
  <span className={`selo-acao a-${acao ?? 'parada'}`}>
    {acao && <svg width="14" height="14" viewBox="-8 -8 16 16" aria-hidden="true"><Marca acao={acao} r={6} /></svg>}{acao ? NOME_ACAO[acao] : 'Pausada'}
  </span>
)

export function useLargura<T extends HTMLElement>(inicial: number) {
  const ref = useRef<T>(null)
  const [largura, setLargura] = useState(inicial)
  useLayoutEffect(() => {
    const medir = () => setLargura(ref.current!.clientWidth)
    medir()
    const o = new ResizeObserver(medir)
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return [ref, largura] as const
}

/** Passos redondos (por padrão 1, 2 ou 5 vezes potência de dez) que cobrem o intervalo. */
export function marcas(min: number, max: number, quantas: number, passos = [1, 2, 5, 10]) {
  const bruto = (max - min) / quantas || 1
  const base = 10 ** Math.floor(Math.log10(bruto))
  const passo = passos.find((m) => m * base >= bruto)! * base
  const saida: number[] = []
  for (let v = Math.ceil(min / passo) * passo; v <= max + passo * 1e-6; v += passo) saida.push(Math.abs(v) < passo * 1e-6 ? 0 : v)
  return saida
}

export const aplicar = (campanhas: LinhaPainel[]) => api('/api/recomendacoes/aplicar', 'POST', {
  itens: campanhas.map((c) => ({ campanhaId: c.id, versao: c.versao, acao: c.avaliacao.acao, orcamento: c.avaliacao.orcamentoProposto })),
})
