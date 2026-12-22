import { useState } from 'react'
import type { Metrica } from '../../core/economia.ts'
import type { Parametros } from '../../core/recomendar.ts'
import type { AlteracaoDb, LinhaPainel } from '../../server/painel.ts'
import { aplicar, comSinal, curto, SeloAcao, semCentavos, temAcao, vezes } from '../comum.tsx'
import { FaixaConversao, Funil, type PontoFaixa } from '../Faixa.tsx'
import { api, useDados } from '../kit/api.ts'
import { centavos, dinheiro, numero, pct } from '../kit/formato.ts'
import { Linhas } from '../kit/graficos.tsx'
import { Botao, Campo, Cartao, Dialogo, Estado, Tabela, tentar, Topo } from '../kit/ui.tsx'
import { Mudanca } from './Registro.tsx'

interface Detalhe {
  campanha: LinhaPainel; janela: { de: string; ate: string }; parametros: Parametros
  serie: (Metrica & { dia: string })[]; evolucao: PontoFaixa[]; alteracoes: AlteracaoDb[]
}
/** Média móvel de 7 dias: tira o sobe e desce da semana. */
const media7 = (vs: number[]) => vs.map((_, i) => { const f = vs.slice(Math.max(0, i - 6), i + 1); return f.reduce((a, b) => a + b, 0) / f.length })

export function Campanha({ id, mudou }: { id: string; mudou: () => Promise<void> }) {
  const d = useDados<Detalhe>(`/api/campanhas/${encodeURIComponent(id)}`)
  const [editar, setEditar] = useState<'orcamento' | 'estado' | null>(null)
  const atualizar = async () => { await Promise.all([d.recarregar(), mudou()]) }
  if (!d.dados) return <Estado {...d}>{null}</Estado>
  const { campanha: c, janela, parametros, serie, evolucao, alteracoes } = d.dados
  const a = c.avaliacao
  // Os últimos dias ainda recebem vendas: no gráfico pareceriam queda.
  const madura = serie.filter((s) => s.dia <= janela.ate)
  return <>
    <Topo titulo={c.nome} sub={<>{c.codigo}, {c.plataforma}, {c.produto}</>}>
      <Botao onClick={() => setEditar('estado')}>{c.ativa ? 'Pausar' : 'Reativar'}</Botao>
      <Botao onClick={() => setEditar('orcamento')}>Mudar orçamento</Botao>
    </Topo>

    <Cartao className="veredito">
      <SeloAcao acao={a.acao} />
      <p>{a.motivo}</p>
      <strong>{a.orcamentoProposto !== null ? `${semCentavos(c.orcamento)} → ${semCentavos(a.orcamentoProposto)}` : semCentavos(c.orcamento)}<small>por dia</small></strong>
      {temAcao(c) && <Botao tipo="primario" onClick={async () => { await tentar(() => aplicar([c]), 'Aplicado'); await atualizar() }}>Aplicar</Botao>}
    </Cartao>

    <div className="grade g2">
      <Cartao titulo="Certeza da conversão" acao={<span className="mudo">{curto(janela.de)} a {curto(janela.ate)}</span>}>
        {evolucao.length > 1 && a.equilibrio ? <Funil pontos={evolucao} equilibrio={a.equilibrio} /> : <p className="mudo">Sem dados no período.</p>}
        <FaixaConversao a={a} confianca={parametros.confianca} />
      </Cartao>
      <Cartao titulo="Conta do equilíbrio">
        <dl className="conta">
          <div><dt>Custo por clique</dt><dd>{a.cpc === null ? 'sem cliques' : dinheiro(a.cpc)}</dd></div>
          <div><dt>Margem por venda<small>{a.margemOrigem === 'campanha' ? 'média da campanha' : 'cadastro do produto'}</small></dt><dd>÷ {dinheiro(a.margemPorVenda)}</dd></div>
          <div className="conta-total"><dt className="cor-eq">Conversão de equilíbrio</dt><dd>{a.equilibrio === null ? 'não há' : pct(a.equilibrio, 2)}</dd></div>
        </dl>
        <dl className="pares">
          <div><dt>Lucro</dt><dd className={a.lucro < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(a.lucro)}</dd></div>
          <div><dt>Gasto</dt><dd>{semCentavos(c.soma.gasto)}</dd></div>
          <div><dt>Cliques</dt><dd>{numero(c.soma.cliques)}</dd></div>
          <div><dt>Vendas</dt><dd>{numero(c.soma.vendas)}</dd></div>
          <div><dt>ROAS</dt><dd>{vezes(a.roas)}</dd></div>
          <div><dt>ROAS de equilíbrio</dt><dd>{a.roasEquilibrio === null ? 'não há' : vezes(a.roasEquilibrio)}</dd></div>
        </dl>
      </Cartao>
    </div>

    {madura.length > 1 && <Cartao titulo="Gasto e margem por dia" acao={<span className="mudo">média de 7 dias</span>}>
      <Linhas rotulos={madura.map((s) => curto(s.dia))} formato={semCentavos} altura={200} series={[
        { nome: 'Margem', valores: media7(madura.map((s) => s.margem)), cor: 'var(--bom)' },
        { nome: 'Gasto', valores: media7(madura.map((s) => s.gasto)), cor: 'var(--marca)' },
      ]} />
    </Cartao>}

    <Cartao titulo="Mudanças">
      <Tabela linhas={alteracoes} chave={(l) => l.id} vazio="Nenhuma mudança" colunas={[
        { titulo: 'Dia', ver: (l) => curto(l.dia) }, { titulo: 'Mudança', ver: (l) => <Mudanca a={l} /> }, { titulo: 'Motivo', ver: (l) => l.motivo },
      ]} />
    </Cartao>
    {editar && <Editar c={c} modo={editar} aoFechar={() => setEditar(null)} atualizar={atualizar} />}
  </>
}

function Editar({ c, modo, aoFechar, atualizar }: { c: LinhaPainel; modo: 'orcamento' | 'estado'; aoFechar: () => void; atualizar: () => Promise<void> }) {
  const [valor, setValor] = useState((c.orcamento / 100).toFixed(2).replace('.', ','))
  const [motivo, setMotivo] = useState('')
  const novo = centavos(valor)
  const estado = modo === 'estado'
  const salvar = async () => {
    const ok = await tentar(() => api(`/api/campanhas/${c.id}`, 'PATCH', { versao: c.versao, motivo, ...(estado ? { ativa: !c.ativa } : { orcamento: novo }) }), 'Salvo')
    await atualizar()
    if (ok) aoFechar()
  }
  return (
    <Dialogo titulo={estado ? (c.ativa ? 'Pausar campanha' : 'Reativar campanha') : 'Mudar orçamento'} aoFechar={aoFechar}
      pe={<><Botao onClick={aoFechar}>Cancelar</Botao><Botao tipo="primario" disabled={motivo.trim().length < 3 || (!estado && (novo === null || novo === c.orcamento))} onClick={salvar}>{estado ? (c.ativa ? 'Pausar' : 'Reativar') : 'Salvar'}</Botao></>}>
      {!estado && <Campo rotulo="Orçamento por dia">{(id) => <input id={id} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />}</Campo>}
      <Campo rotulo="Motivo">{(id) => <input id={id} value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </Dialogo>
  )
}
