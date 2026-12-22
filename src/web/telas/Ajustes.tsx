import { useState } from 'react'
import { custoMaximoPorVenda, roasEquilibrioDoProduto } from '../../core/economia.ts'
import { CONFIANCAS, type Confianca } from '../../core/estatistica.ts'
import type { Parametros } from '../../core/recomendar.ts'
import type { Painel } from '../../server/painel.ts'
import { vezes } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { centavos, dinheiro, pct } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Tabela, tentar, Topo } from '../kit/ui.tsx'

export interface Produto { id: number; nome: string; preco: number; margemBps: number; campanhas: number }
type Numerico = Exclude<keyof Parametros, 'confianca'>
const GRUPOS: { titulo: string; campos: { k: Numerico; rotulo: string; un: string }[] }[] = [
  { titulo: 'Período', campos: [{ k: 'janela', rotulo: 'Dias somados', un: 'dias' }, { k: 'maturacao', rotulo: 'Dias finais ignorados', un: 'dias' }, { k: 'carencia', rotulo: 'Espera após mudança', un: 'dias' }] },
  { titulo: 'Amostra', campos: [{ k: 'minCliques', rotulo: 'Cliques', un: 'mín.' }, { k: 'minVendas', rotulo: 'Vendas, feitas ou esperadas', un: 'mín.' }] },
  { titulo: 'Ação', campos: [{ k: 'passoAumentoPct', rotulo: 'Escalar', un: '%' }, { k: 'passoReducaoPct', rotulo: 'Reduzir', un: '%' }, { k: 'corteCoberturaPct', rotulo: 'Pausar se cobrir menos de', un: '%' }] },
]

export function Ajustes({ painel, mudou }: { painel: Painel; mudou: () => Promise<void> }) {
  const [f, setF] = useState<Record<Numerico, string> & { confianca: Confianca }>(() => {
    const { confianca, ...n } = painel.parametros
    return { ...(Object.fromEntries(Object.entries(n).map(([k, v]) => [k, String(v)])) as Record<Numerico, string>), confianca }
  })
  const [editar, setEditar] = useState<Produto | 'novo' | null>(null)
  const produtos = useDados<Produto[]>('/api/produtos')
  const valores = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'number' ? v : /^\d+$/.test(v.trim()) ? Number(v) : null])) as Record<keyof Parametros, number | null>
  const invalido = Object.values(valores).includes(null)
  const igual = (Object.keys(valores) as (keyof Parametros)[]).every((k) => valores[k] === painel.parametros[k])
  const salvar = async () => { if (await tentar(() => api('/api/parametros', 'PUT', valores), 'Ajustes salvos')) await mudou() }
  return <>
    <Topo titulo="Ajustes" />
    <Cartao titulo="Regras de decisão" acao={<Botao tipo="primario" disabled={invalido || igual} onClick={salvar}>Salvar</Botao>}>
      <div className="grade g3 regras">
        {GRUPOS.map((g) => <fieldset key={g.titulo}><legend>{g.titulo}</legend>
          {g.campos.map((c) => <Campo key={c.k} rotulo={c.rotulo}>{(id) => <span className="com-unidade"><input id={id} inputMode="numeric" value={f[c.k]} onChange={(e) => setF({ ...f, [c.k]: e.target.value })} /><i>{c.un}</i></span>}</Campo>)}
          {g.titulo === 'Amostra' && <Campo rotulo="Confiança">{(id) => <select id={id} value={f.confianca} onChange={(e) => setF({ ...f, confianca: Number(e.target.value) as Confianca })}>{CONFIANCAS.map((n) => <option key={n} value={n}>{n}%</option>)}</select>}</Campo>}
        </fieldset>)}
      </div>
    </Cartao>
    <Cartao titulo="Produtos" acao={<Botao pequeno onClick={() => setEditar('novo')}>Novo produto</Botao>}><Estado {...produtos}>
      <Tabela linhas={produtos.dados ?? []} chave={(p) => p.id} aoAbrir={setEditar} colunas={[
        { titulo: 'Produto', ver: (p) => p.nome },
        { titulo: 'Preço', num: true, ver: (p) => dinheiro(p.preco) },
        { titulo: 'Margem', num: true, ver: (p) => pct(p.margemBps / 10_000) },
        { titulo: 'Máximo por venda', num: true, ver: (p) => dinheiro(custoMaximoPorVenda(p)) },
        { titulo: 'ROAS de equilíbrio', num: true, ver: (p) => <b className="cor-eq">{vezes(roasEquilibrioDoProduto(p.margemBps))}</b> },
        { titulo: 'Campanhas', num: true, ver: (p) => p.campanhas },
      ]} /></Estado></Cartao>
    {editar && <EditarProduto p={editar === 'novo' ? null : editar} aoFechar={() => setEditar(null)} mudou={async () => { await Promise.all([produtos.recarregar(), mudou()]) }} />}
  </>
}

function EditarProduto({ p, aoFechar, mudou }: { p: Produto | null; aoFechar: () => void; mudou: () => Promise<void> }) {
  const [nome, setNome] = useState(p?.nome ?? '')
  const [preco, setPreco] = useState(p ? (p.preco / 100).toFixed(2).replace('.', ',') : '')
  const [margem, setMargem] = useState(p ? String(p.margemBps / 100).replace('.', ',') : '')
  const c = centavos(preco)
  // Percentual com até duas casas vira pontos-base pela mesma conta dos centavos.
  const bps = centavos(margem)
  const ok = nome.trim() && c && bps && bps > 0 && bps < 10_000
  const salvar = async () => {
    if (await tentar(() => api(p ? `/api/produtos/${p.id}` : '/api/produtos', p ? 'PUT' : 'POST', { nome, preco: c, margemBps: bps }), 'Produto salvo')) { await mudou(); aoFechar() }
  }
  return <Dialogo titulo={p ? 'Produto' : 'Novo produto'} aoFechar={aoFechar} pe={<><Botao onClick={aoFechar}>Cancelar</Botao><Botao tipo="primario" disabled={!ok} onClick={salvar}>Salvar</Botao></>}>
    <Campo rotulo="Nome">{(id) => <input id={id} value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} />}</Campo>
    <div className="grade g3">
      <Campo rotulo="Preço">{(id) => <input id={id} inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />}</Campo>
      <Campo rotulo="Margem antes da mídia, %">{(id) => <input id={id} inputMode="decimal" value={margem} onChange={(e) => setMargem(e.target.value)} />}</Campo>
    </div>
    {ok ? <p>ROAS de equilíbrio <b className="cor-eq">{vezes(roasEquilibrioDoProduto(bps))}</b></p> : null}
  </Dialogo>
}
