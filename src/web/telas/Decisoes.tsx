import { useState } from 'react'
import { ACOES } from '../../core/recomendar.ts'
import type { LinhaPainel, Painel } from '../../server/painel.ts'
import { aplicar, comSinal, curto, Marca, NOME_ACAO, plural, SeloAcao, semCentavos, temAcao, vezes } from '../comum.tsx'
import { Dispersao, type Modo } from '../Dispersao.tsx'
import { FaixaConversao } from '../Faixa.tsx'
import { dinheiro } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Abas, Botao, Cartao, Dialogo, Numeros, Tabela, tentar, Topo } from '../kit/ui.tsx'

export const Proposta = ({ c }: { c: LinhaPainel }) => {
  const { acao, orcamentoProposto } = c.avaliacao
  if (acao === 'pausar') return <><s className="mudo">{semCentavos(c.orcamento)}</s> → 0</>
  if (orcamentoProposto === null) return <>{semCentavos(c.orcamento)}</>
  return <><span className="mudo">{semCentavos(c.orcamento)}</span> → <b>{semCentavos(orcamentoProposto)}</b></>
}

export function Decisoes({ painel, mudou }: { painel: Painel; mudou: () => Promise<void> }) {
  const [modo, setModo] = useState<Modo>('lucro')
  const [plataforma, setPlataforma] = useState(0)
  const [escolhida, setEscolhida] = useState<number | null>(null)
  const [aba, setAba] = useState<'decidir' | 'esperar'>('decidir')
  const [lote, setLote] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  const visiveis = painel.campanhas.filter((c) => c.ativa && (!plataforma || c.plataformaId === plataforma))
    .sort((a, b) => Math.abs(b.avaliacao.lucro) - Math.abs(a.avaliacao.lucro))
  const decidir = visiveis.filter(temAcao)
  const esperar = visiveis.filter((c) => !temAcao(c))
  const atual = visiveis.find((c) => c.id === escolhida) ?? decidir[0] ?? visiveis[0]
  const { total, janela } = painel
  const lucro = total.margem - total.gasto

  const executar = async (lista: LinhaPainel[], ok: string) => {
    setOcupado(true)
    if (await tentar(() => aplicar(lista), ok)) setLote(false)
    await mudou()
    setOcupado(false)
  }

  return <>
    <Topo titulo="Decisões" sub={`${curto(janela.de)} a ${curto(janela.ate)}`}>
      <select aria-label="Plataforma" value={plataforma} onChange={(e) => setPlataforma(Number(e.target.value))}>
        <option value={0}>Todas as plataformas</option>
        {painel.ritmo.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
      </select>
      <Botao tipo="primario" disabled={!decidir.length} onClick={() => setLote(true)}>{decidir.length ? `Aplicar ${plural(decidir.length, 'ação', 'ações')}` : 'Nada a aplicar'}</Botao>
    </Topo>

    <Cartao className="palco">
      <div className="palco-grafico">
        <div className="palco-topo">
          <div className="segmento" role="group" aria-label="Eixo vertical">
            {(['lucro', 'roas'] as const).map((m) => <button type="button" key={m} aria-pressed={modo === m} onClick={() => setModo(m)}>{m === 'lucro' ? 'Lucro' : 'ROAS'}</button>)}
          </div>
          <ul className="legenda">
            {ACOES.map((a) => ({ a, n: visiveis.filter((c) => c.avaliacao.acao === a).length })).filter((i) => i.n).map(({ a, n }) => (
              <li key={a}><svg width="14" height="14" viewBox="-8 -8 16 16" aria-hidden="true"><Marca acao={a} r={6} /></svg>{NOME_ACAO[a]} <b>{n}</b></li>
            ))}
            {modo === 'roas' && <li><i className="risco" />Equilíbrio</li>}
          </ul>
        </div>
        <Dispersao campanhas={visiveis} modo={modo} selecionada={atual?.id ?? null} aoSelecionar={setEscolhida} />
      </div>
      {atual && <Ficha c={atual} painel={painel} ocupado={ocupado} aplicar={() => executar([atual], `${atual.nome}: aplicado`)} />}
    </Cartao>

    <Numeros itens={[
      { rotulo: 'Lucro após mídia', valor: dinheiro(lucro) },
      { rotulo: 'Gasto', valor: dinheiro(total.gasto) },
      { rotulo: 'Margem das vendas', valor: dinheiro(total.margem) },
      { rotulo: 'ROAS', valor: vezes(total.gasto ? total.receita / total.gasto : null), nota: total.margem > 0 ? `equilíbrio ${vezes(total.receita / total.margem)}` : undefined },
    ]} />

    <Cartao>
      <Abas atual={aba} aoTrocar={setAba} itens={[{ id: 'decidir', rotulo: 'A decidir', conta: decidir.length }, { id: 'esperar', rotulo: 'Sem mudança', conta: esperar.length }]} />
      <div className="sangra">
        <Tabela linhas={aba === 'decidir' ? decidir : esperar} chave={(c) => c.id} aoAbrir={(c) => ir(`/campanhas/${c.id}`)} vazio="Nenhuma campanha" colunas={[
          { titulo: 'Campanha', ver: (c) => <>{c.nome}<small>{c.plataforma}</small></> },
          { titulo: 'Ação', ver: (c) => <SeloAcao acao={c.avaliacao.acao} /> },
          { titulo: 'Motivo', ver: (c) => <span className="motivo">{c.avaliacao.motivo}</span> },
          { titulo: 'Lucro', num: true, ver: (c) => <span className={c.avaliacao.lucro < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(c.avaliacao.lucro)}</span> },
          { titulo: 'Orçamento/dia', num: true, ver: (c) => <Proposta c={c} /> },
        ]} />
      </div>
    </Cartao>

    {lote && <Dialogo titulo={`Aplicar ${plural(decidir.length, 'ação', 'ações')}`} aoFechar={() => setLote(false)}
      pe={<><Botao onClick={() => setLote(false)}>Cancelar</Botao><Botao tipo="primario" disabled={ocupado} onClick={() => executar(decidir, `${plural(decidir.length, 'ação aplicada', 'ações aplicadas')}`)}>Aplicar</Botao></>}>
      <ul className="lote">{decidir.map((c) => <li key={c.id}><SeloAcao acao={c.avaliacao.acao} /><span>{c.nome}</span><span className="num"><Proposta c={c} /></span></li>)}</ul>
    </Dialogo>}
  </>
}

function Ficha({ c, painel, aplicar, ocupado }: { c: LinhaPainel; painel: Painel; aplicar: () => void; ocupado: boolean }) {
  const a = c.avaliacao
  return (
    <aside className="ficha" aria-live="polite">
      <div><SeloAcao acao={a.acao} /><h2>{c.nome}</h2><p className="mudo">{c.plataforma}, {c.produto}</p></div>
      <p className="ficha-orcamento"><Proposta c={c} /><small>por dia</small></p>
      <p>{a.motivo}</p>
      <FaixaConversao a={a} confianca={painel.parametros.confianca} />
      <dl className="pares">
        <div><dt>Lucro</dt><dd className={a.lucro < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(a.lucro)}</dd></div>
        <div><dt>Gasto</dt><dd>{semCentavos(c.soma.gasto)}</dd></div>
        <div><dt>ROAS</dt><dd>{vezes(a.roas)}</dd></div>
        <div><dt>ROAS de equilíbrio</dt><dd>{a.roasEquilibrio === null ? 'não há' : vezes(a.roasEquilibrio)}</dd></div>
      </dl>
      <div className="ficha-pe">
        {temAcao(c) && <Botao tipo="primario" disabled={ocupado} onClick={aplicar}>Aplicar</Botao>}
        <Botao onClick={() => ir(`/campanhas/${c.id}`)}>Abrir</Botao>
      </div>
    </aside>
  )
}
