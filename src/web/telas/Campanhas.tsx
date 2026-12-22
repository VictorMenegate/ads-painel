import { useState } from 'react'
import type { Painel } from '../../server/painel.ts'
import { comSinal, SeloAcao, semCentavos, vezes } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { centavos, numero } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Tabela, tentar, Topo } from '../kit/ui.tsx'
import type { Produto } from './Ajustes.tsx'

export function Campanhas({ painel, mudou }: { painel: Painel; mudou: () => Promise<void> }) {
  const [busca, setBusca] = useState('')
  const [nova, setNova] = useState(false)
  const q = busca.trim().toLowerCase()
  const linhas = painel.campanhas.filter((c) => `${c.nome} ${c.codigo} ${c.produto} ${c.plataforma}`.toLowerCase().includes(q))
  return <>
    <Topo titulo="Campanhas"><input type="search" placeholder="Buscar" aria-label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} /><Botao tipo="primario" onClick={() => setNova(true)}>Nova campanha</Botao></Topo>
    <Cartao><Tabela linhas={linhas} chave={(c) => c.id} aoAbrir={(c) => ir(`/campanhas/${c.id}`)} vazio="Nenhuma campanha" colunas={[
      { titulo: 'Campanha', ver: (c) => <>{c.nome}<small>{c.codigo}, {c.plataforma}</small></> },
      { titulo: 'Ação', ver: (c) => <SeloAcao acao={c.avaliacao.acao} /> },
      { titulo: 'Orçamento', num: true, ver: (c) => semCentavos(c.orcamento) },
      { titulo: 'Gasto', num: true, ver: (c) => semCentavos(c.soma.gasto) },
      { titulo: 'Vendas', num: true, ver: (c) => numero(c.soma.vendas) },
      { titulo: 'ROAS', num: true, ver: (c) => <>{vezes(c.avaliacao.roas)}{c.avaliacao.roasEquilibrio !== null && <small>mín. {vezes(c.avaliacao.roasEquilibrio)}</small>}</> },
      { titulo: 'Lucro', num: true, ver: (c) => <span className={c.avaliacao.lucro < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(c.avaliacao.lucro)}</span> },
    ]} /></Cartao>
    {nova && <Nova painel={painel} aoFechar={() => setNova(false)} mudou={mudou} />}
  </>
}

function Nova({ painel, aoFechar, mudou }: { painel: Painel; aoFechar: () => void; mudou: () => Promise<void> }) {
  const produtos = useDados<Produto[]>('/api/produtos')
  const [f, setF] = useState({ codigo: '', nome: '', plataforma: String(painel.ritmo[0]!.id), produto: '', orcamento: '50,00' })
  const muda = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const valor = centavos(f.orcamento)
  const produto = f.produto || String(produtos.dados?.[0]?.id ?? '')
  const salvar = async () => {
    if (await tentar(() => api('/api/campanhas', 'POST', { codigo: f.codigo, nome: f.nome, plataformaId: Number(f.plataforma), produtoId: Number(produto), orcamento: valor }), 'Campanha criada')) { await mudou(); aoFechar() }
  }
  return (
    <Dialogo titulo="Nova campanha" aoFechar={aoFechar} pe={<><Botao onClick={aoFechar}>Cancelar</Botao><Botao tipo="primario" disabled={!f.codigo.trim() || !f.nome.trim() || valor === null || !produto} onClick={salvar}>Criar</Botao></>}>
      <Estado {...produtos}>
        <Campo rotulo="Nome">{(id) => <input id={id} value={f.nome} onChange={muda('nome')} />}</Campo>
        <div className="grade g3">
          <Campo rotulo="Código" dica="O mesmo do CSV">{(id) => <input id={id} value={f.codigo} onChange={muda('codigo')} placeholder="LUP-07" />}</Campo>
          <Campo rotulo="Orçamento por dia">{(id) => <input id={id} inputMode="decimal" value={f.orcamento} onChange={muda('orcamento')} />}</Campo>
        </div>
        <div className="grade g3">
          <Campo rotulo="Plataforma">{(id) => <select id={id} value={f.plataforma} onChange={muda('plataforma')}>{painel.ritmo.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}</select>}</Campo>
          <Campo rotulo="Produto">{(id) => <select id={id} value={produto} onChange={muda('produto')}>{produtos.dados?.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>}</Campo>
        </div>
      </Estado>
    </Dialogo>
  )
}
