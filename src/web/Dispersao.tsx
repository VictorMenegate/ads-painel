import type { LinhaPainel } from '../server/painel.ts'
import { marcas, Marca, semCentavos, temAcao, useLargura, vezes } from './comum.tsx'

export type Modo = 'lucro' | 'roas'
const E = { cima: 18, baixo: 34, esq: 64, dir: 18 }

interface Ponto { c: LinhaPainel; x: number; y: number; topo: number; base: number; eq: number }
interface Caixa { x: number; y: number; l: number; a: number }
const bate = (a: Caixa, b: Caixa) => a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.a && b.y < a.y + a.a

/** Tenta quatro posições por rótulo e desiste do que não couber: o ponto continua lá, com nome ao passar. */
function rotular(pontos: Ponto[], largura: number, altura: number, primeira: number | null) {
  const caixas: Caixa[] = pontos.map((p) => ({ x: p.x - 8, y: p.y - 8, l: 16, a: 16 }))
  const hastes: Caixa[] = pontos.map((p) => ({ x: p.x - 2, y: p.topo, l: 4, a: p.base - p.topo }))
  const saida = new Map<number, { x: number; y: number }>()
  const peso = (p: Ponto) => (p.c.id === primeira ? 0 : temAcao(p.c) ? 1 : 2)
  for (const p of [...pontos].sort((a, b) => peso(a) - peso(b) || Math.abs(b.c.avaliacao.lucro) - Math.abs(a.c.avaliacao.lucro))) {
    const l = p.c.nome.length * 6.3 + 4
    const opcoes = [[p.x + 12, p.y - 8], [p.x - 12 - l, p.y - 8], [p.x + 8, p.y - 24], [p.x + 8, p.y + 9], [p.x - 8 - l, p.y - 24], [p.x - 8 - l, p.y + 9]] as const
    const livre = opcoes.map(([x, y]) => ({ x, y, l, a: 16 })).find((o) =>
      o.x >= E.esq + 2 && o.x + o.l <= largura - 2 && o.y >= 0 && o.y + o.a <= altura - E.baixo && !caixas.some((k) => bate(o, k)) && !hastes.some((k) => bate(o, k)))
    if (!livre) continue
    caixas.push(livre)
    saida.set(p.c.id, { x: livre.x + 2 - p.x, y: livre.y + 12 - p.y })
  }
  return saida
}

export function Dispersao(p: { campanhas: LinhaPainel[]; modo: Modo; selecionada: number | null; aoSelecionar: (id: number) => void }) {
  const [ref, L] = useLargura<HTMLDivElement>(700)
  const A = L < 520 ? 360 : 430
  const lista = p.campanhas.filter((c) => c.avaliacao.acao && c.soma.gasto > 0)
  const valores = lista.map((c) => {
    const a = c.avaliacao
    return p.modo === 'lucro'
      ? { c, v: a.lucro, min: a.lucroFaixa.min, max: a.lucroFaixa.max, eq: 0 }
      : { c, v: a.roas ?? 0, min: a.roasFaixa?.min ?? 0, max: a.roasFaixa?.max ?? 0, eq: a.roasEquilibrio ?? 0 }
  })
  const maxX = Math.max(10_000, ...lista.map((c) => c.soma.gasto)) * 1.06
  const topo = Math.max(1, ...valores.flatMap((v) => [v.v, v.eq, v.max])) * 1.04
  const fundo = Math.min(0, ...valores.flatMap((v) => [v.v, v.min])) * 1.06
  // Raiz: a campanha de R$ 300 e a de R$ 7 mil cabem no mesmo gráfico sem amontoar as pequenas.
  const x = (g: number) => E.esq + Math.sqrt(Math.max(0, g) / maxX) * (L - E.esq - E.dir)
  const y = (v: number) => E.cima + ((topo - v) / (topo - fundo)) * (A - E.cima - E.baixo)
  const pontos: Ponto[] = valores.map((v) => ({ c: v.c, x: x(v.c.soma.gasto), y: y(v.v), topo: y(v.max), base: y(v.min), eq: y(v.eq) }))
  const rotulos = rotular(pontos, L, A, p.selecionada)
  const ticksX = [0, 25_000, 100_000, 200_000, 400_000, 700_000, 1_000_000, 2_000_000, 4_000_000, 10_000_000].filter((t) => t < maxX)
    .reduce<number[]>((lista, t) => (lista.length && (x(t) - x(lista.at(-1)!) < 62 || x(t) > L - 26) ? lista : [...lista, t]), [])
  const ordem = [...pontos].sort((a, b) => Number(a.c.id === p.selecionada) - Number(b.c.id === p.selecionada))

  return (
    <div ref={ref} className="dispersao">
      <svg width={L} height={A} role="group" aria-label={p.modo === 'lucro' ? 'Gasto e lucro após mídia por campanha' : 'Gasto e ROAS por campanha'}>
        {p.modo === 'lucro' && <rect className="prejuizo" x={E.esq} y={y(0)} width={L - E.esq - E.dir} height={Math.max(0, y(fundo) - y(0))} />}
        {marcas(fundo, topo, 6, [1, 2, 2.5, 5, 10]).map((t) => <g key={t}>
          <line className="grade" x1={E.esq} x2={L - E.dir} y1={y(t)} y2={y(t)} />
          <text x={E.esq - 8} y={y(t) + 4} textAnchor="end">{p.modo === 'lucro' ? semCentavos(t) : vezes(t)}</text>
        </g>)}
        {ticksX.map((t, i) => <text key={t} x={x(t)} y={A - 14} textAnchor={i ? 'middle' : 'start'}>{i ? semCentavos(t) : 'Gasto'}</text>)}
        {p.modo === 'lucro' && <><line className="equilibrio" x1={E.esq} x2={L - E.dir} y1={y(0)} y2={y(0)} /><text className="equilibrio-nome" x={L - E.dir - 4} y={y(0) - 6} textAnchor="end">equilíbrio</text></>}
        {ordem.map((q) => {
          const a = q.c.avaliacao
          const r = rotulos.get(q.c.id)
          const atual = q.c.id === p.selecionada
          const medida = p.modo === 'lucro' ? `lucro ${semCentavos(a.lucro)}` : `ROAS ${vezes(a.roas)}, equilíbrio ${vezes(a.roasEquilibrio)}`
          return (
            <g key={q.c.id} className={`ponto a-${a.acao} ${atual ? 'atual' : ''} ${temAcao(q.c) ? '' : 'quieto'}`} style={{ transform: `translate(${q.x}px, ${q.y}px)` }}
              role="button" tabIndex={0} aria-pressed={atual} aria-label={`${q.c.nome}: ${medida}, gasto ${semCentavos(q.c.soma.gasto)}`}
              onClick={() => p.aoSelecionar(q.c.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); p.aoSelecionar(q.c.id) } }}>
              <title>{`${q.c.nome}\n${medida}\ngasto ${semCentavos(q.c.soma.gasto)}`}</title>
              <line className="haste" y1={q.topo - q.y} y2={q.base - q.y} />
              {p.modo === 'roas' && <line className="equilibrio-proprio" x1="-10" x2="10" y1={q.eq - q.y} y2={q.eq - q.y} />}
              <circle className="alvo" r="16" />
              {atual && <circle className="anel" r="13" />}
              <Marca acao={a.acao!} />
              {r && <text className="nome" x={r.x} y={r.y}>{q.c.nome}</text>}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
