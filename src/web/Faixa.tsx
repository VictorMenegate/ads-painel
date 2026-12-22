import type { Avaliacao } from '../core/recomendar.ts'
import type { Confianca } from '../core/estatistica.ts'
import { curto, marcas, useLargura } from './comum.tsx'
import { pct } from './kit/formato.ts'

const casas = (n: number) => pct(n, n < 0.1 ? 2 : 1)

/** A conversão provável contra a que paga os cliques. É esta figura que decide. */
export function FaixaConversao({ a, confianca }: { a: Avaliacao; confianca: Confianca }) {
  if (a.conversao === null || a.equilibrio === null) return null
  const max = Math.max(a.faixa.max, Math.min(a.equilibrio, 1)) * 1.12 || 1
  const em = (v: number) => `${Math.min(100, (v / max) * 100)}%`
  const lado = a.faixa.min > a.equilibrio ? 'bom' : a.faixa.max < a.equilibrio ? 'ruim' : 'neutro'
  return (
    <div className="faixa" role="img" aria-label={`Conversão entre ${casas(a.faixa.min)} e ${casas(a.faixa.max)}; equilíbrio ${casas(a.equilibrio)}`}>
      <div className="faixa-trilho">
        <i className={`faixa-barra f-${lado}`} style={{ left: em(a.faixa.min), width: `calc(${em(a.faixa.max)} - ${em(a.faixa.min)})` }} />
        <i className="faixa-meio" style={{ left: em(a.conversao) }} />
        <i className="faixa-eq" style={{ left: em(a.equilibrio) }} />
      </div>
      <dl>
        <div><dt>Conversão, {confianca}%</dt><dd>{casas(a.faixa.min)} a {casas(a.faixa.max)}</dd></div>
        <div><dt className="cor-eq">Equilíbrio</dt><dd>{casas(a.equilibrio)}</dd></div>
      </dl>
    </div>
  )
}

export interface PontoFaixa { dia: string; cliques: number; vendas: number; min: number; max: number }
/** O intervalo se fechando conforme os cliques se somam. */
export function Funil({ pontos, equilibrio }: { pontos: PontoFaixa[]; equilibrio: number }) {
  const [ref, L] = useLargura<HTMLDivElement>(500)
  const A = 236
  const m = { esq: 46, dir: 10, cima: 12, baixo: 26 }
  // Os primeiros dias têm faixa enorme; cortar o topo deixa legível a parte que decide.
  const fim = pontos.at(-1)!
  const teto = Math.min(1, Math.max(fim.max, equilibrio) * 1.9)
  const x = (i: number) => m.esq + (i * (L - m.esq - m.dir)) / Math.max(1, pontos.length - 1)
  const y = (v: number) => m.cima + (1 - Math.min(v, teto) / teto) * (A - m.cima - m.baixo)
  const linha = (f: (p: PontoFaixa) => number) => pontos.map((p, i) => `${x(i)},${y(f(p))}`)
  const passo = Math.max(1, Math.ceil(pontos.length / (L < 400 ? 4 : 7)))
  return (
    <div ref={ref} className="funil">
      <svg width={L} height={A} role="img" aria-label={`Faixa final de ${casas(fim.min)} a ${casas(fim.max)}, equilíbrio ${casas(equilibrio)}`}>
        {marcas(0, teto, 4).map((t) => <g key={t}><line className="grade" x1={m.esq} x2={L - m.dir} y1={y(t)} y2={y(t)} /><text x={m.esq - 7} y={y(t) + 4} textAnchor="end">{pct(t, teto < 0.05 ? 1 : 0)}</text></g>)}
        <polygon className="funil-area" points={[...linha((p) => p.max), ...linha((p) => p.min).reverse()].join(' ')} />
        <polyline className="funil-meio" points={linha((p) => (p.cliques ? p.vendas / p.cliques : 0)).join(' ')} />
        <line className="equilibrio" x1={m.esq} x2={L - m.dir} y1={y(equilibrio)} y2={y(equilibrio)} />
        <text className="equilibrio-nome" x={L - m.dir - 2} y={y(equilibrio) - 6} textAnchor="end">equilíbrio</text>
        {pontos.map((p, i) => i % passo === 0 && <text key={p.dia} x={x(i)} y={A - 6} textAnchor={i ? 'middle' : 'start'}>{curto(p.dia)}</text>)}
      </svg>
    </div>
  )
}
