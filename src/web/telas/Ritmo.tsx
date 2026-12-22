import { useState } from 'react'
import type { Painel, RitmoPlataforma } from '../../server/painel.ts'
import { curto, marcas, semCentavos, useLargura } from '../comum.tsx'
import { api } from '../kit/api.ts'
import { centavos, pct } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Dialogo, Numeros, Selo, tentar, Topo } from '../kit/ui.tsx'

const TOM = { acima: 'ruim', abaixo: 'aviso', 'no ritmo': 'bom' } as const
const ROTULO = { acima: 'Vai estourar', abaixo: 'Vai sobrar', 'no ritmo': 'No ritmo' } as const
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

export function Ritmo({ painel, mudou }: { painel: Painel; mudou: () => Promise<void> }) {
  const [editar, setEditar] = useState<RitmoPlataforma | null>(null)
  const soma = (f: (r: RitmoPlataforma) => number) => painel.ritmo.reduce((s, r) => s + f(r), 0)
  const teto = soma((r) => r.teto)
  return <>
    <Topo titulo="Ritmo" sub={`${MESES[Number(painel.hoje.slice(5, 7)) - 1]}, ${painel.ritmo[0]?.diasRestantes ?? 0} dias a gastar`} />
    <Numeros itens={[
      { rotulo: 'Gasto no mês', valor: semCentavos(soma((r) => r.gasto)), nota: `${pct(soma((r) => r.gasto) / teto, 0)} do teto` },
      { rotulo: 'Projeção', valor: semCentavos(soma((r) => r.projecao)), nota: `${pct(soma((r) => r.projecao) / teto, 0)} do teto` },
      { rotulo: 'Teto', valor: semCentavos(teto) },
    ]} />
    {painel.ritmo.map((r) => (
      <Cartao key={r.id} titulo={<>{r.nome} <Selo tom={TOM[r.situacao]}>{r.gasto > r.teto ? 'Estourou' : ROTULO[r.situacao]}</Selo></>} acao={<Botao pequeno onClick={() => setEditar(r)}>Mudar teto</Botao>}>
        <div className="ritmo">
          <Curva r={r} />
          <dl className="pares">
            <div><dt>Gasto</dt><dd>{semCentavos(r.gasto)}</dd></div>
            <div><dt>Projeção</dt><dd className={r.situacao === 'acima' ? 'tom-ruim' : ''}>{semCentavos(r.projecao)}</dd></div>
            <div><dt>Teto</dt><dd>{semCentavos(r.teto)}</dd></div>
            <div><dt>Por dia, hoje</dt><dd>{semCentavos(r.gastoDia)}</dd></div>
            <div><dt>{r.folgaDia < 0 ? 'Cortar por dia' : 'Folga por dia'}</dt><dd>{semCentavos(Math.abs(r.folgaDia))}</dd></div>
            {r.estouraEm && <div><dt>{r.gasto > r.teto ? 'Passou do teto' : 'Passa do teto'}</dt><dd className="tom-ruim">{curto(r.estouraEm)}</dd></div>}
          </dl>
        </div>
      </Cartao>
    ))}
    {editar && <Teto r={editar} aoFechar={() => setEditar(null)} mudou={mudou} />}
  </>
}

function Curva({ r }: { r: RitmoPlataforma }) {
  const [ref, L] = useLargura<HTMLDivElement>(600)
  const A = 170
  const m = { esq: 62, dir: 8, cima: 14, baixo: 22 }
  const max = Math.max(r.teto, r.projecao, r.gasto) * 1.05
  const x = (i: number) => m.esq + (i * (L - m.esq - m.dir)) / (r.curva.length - 1)
  const y = (v: number) => m.cima + (1 - v / max) * (A - m.cima - m.baixo)
  const linha = (k: 'medido' | 'projetado' | 'ideal') => r.curva.flatMap((p, i) => (p[k] === null ? [] : [`${x(i)},${y(p[k])}`])).join(' ')
  const ultimo = r.curva.findLastIndex((p) => p.medido !== null)
  const passo = L < 420 ? 10 : 5
  return (
    <div ref={ref} className="curva">
      <svg width={L} height={A} role="img" aria-label={`${r.nome}: gasto ${semCentavos(r.gasto)}, projeção ${semCentavos(r.projecao)}, teto ${semCentavos(r.teto)}`}>
        {marcas(0, max, 3).map((t) => <g key={t}><line className="grade" x1={m.esq} x2={L - m.dir} y1={y(t)} y2={y(t)} /><text x={m.esq - 7} y={y(t) + 4} textAnchor="end">{semCentavos(t)}</text></g>)}
        <line className="teto" x1={m.esq} x2={L - m.dir} y1={y(r.teto)} y2={y(r.teto)} />
        <text className="teto-nome" x={m.esq + 4} y={y(r.teto) - 5}>teto</text>
        <polyline className="ideal" points={linha('ideal')} />
        {ultimo >= 0 && <polygon className="medido-area" points={`${x(0)},${y(0)} ${linha('medido')} ${x(ultimo)},${y(0)}`} />}
        <polyline className={`projetado p-${r.situacao.replace(' ', '-')}`} points={linha('projetado')} />
        <polyline className="medido" points={linha('medido')} />
        {ultimo >= 0 && <circle className="agora" cx={x(ultimo)} cy={y(r.gasto)} r="4.5" />}
        {r.curva.map((p, i) => (i === 0 || ((i + 1) % passo === 0 && i < r.curva.length - 1)) && <text key={p.dia} x={x(i)} y={A - 5} textAnchor={i ? 'middle' : 'start'}>{i + 1}</text>)}
      </svg>
    </div>
  )
}

function Teto({ r, aoFechar, mudou }: { r: RitmoPlataforma; aoFechar: () => void; mudou: () => Promise<void> }) {
  const [v, setV] = useState((r.teto / 100).toFixed(2).replace('.', ','))
  const teto = centavos(v)
  const salvar = async () => { if (await tentar(() => api(`/api/plataformas/${r.id}/teto`, 'PUT', { teto }), 'Teto salvo')) { await mudou(); aoFechar() } }
  return <Dialogo titulo={`Teto do mês, ${r.nome}`} aoFechar={aoFechar} pe={<><Botao onClick={aoFechar}>Cancelar</Botao><Botao tipo="primario" disabled={!teto || teto < 100} onClick={salvar}>Salvar</Botao></>}>
    <Campo rotulo="Teto">{(id) => <input id={id} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} />}</Campo>
  </Dialogo>
}
