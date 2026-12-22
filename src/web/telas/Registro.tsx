import type { AlteracaoDb } from '../../server/painel.ts'
import { semCentavos } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { dataHora } from '../kit/formato.ts'
import { Botao, Cartao, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'

type Linha = AlteracaoDb & { campanha: string; codigo: string; plataforma: string; podeDesfazer: boolean; desfeita: boolean }
const ORIGEM = { recomendacao: 'Recomendação', manual: 'Manual', desfazer: 'Desfeita' } as const

export function Mudanca({ a }: { a: AlteracaoDb }) {
  if (a.ativaDe !== a.ativaPara) return <Selo tom={a.ativaPara ? 'bom' : 'ruim'}>{a.ativaPara ? 'Reativada' : 'Pausada'}</Selo>
  const subiu = a.orcamentoPara > a.orcamentoDe
  return <span className="valores"><span className="mudo">{semCentavos(a.orcamentoDe)}</span> → <b className={subiu ? 'tom-bom' : 'tom-aviso'}>{semCentavos(a.orcamentoPara)}</b></span>
}

export function Registro({ mudou }: { mudou: () => Promise<void> }) {
  const d = useDados<Linha[]>('/api/alteracoes')
  const desfazer = async (l: Linha) => { await tentar(() => api(`/api/alteracoes/${l.id}/desfazer`, 'POST'), `${l.campanha}: desfeito`); await Promise.all([d.recarregar(), mudou()]) }
  return <>
    <Topo titulo="Registro" />
    <Cartao><Estado {...d}><Tabela linhas={d.dados ?? []} chave={(l) => l.id} vazio="Nenhuma mudança" colunas={[
      { titulo: 'Quando', ver: (l) => <span className="valores">{dataHora(l.quando)}</span> },
      { titulo: 'Campanha', ver: (l) => <a href={`#/campanhas/${l.campanhaId}`}>{l.campanha}</a> },
      { titulo: 'Mudança', ver: (l) => <Mudanca a={l} /> },
      { titulo: 'Origem', ver: (l) => ORIGEM[l.origem] },
      { titulo: 'Motivo', ver: (l) => <span className="motivo">{l.motivo}</span> },
      { titulo: '', ver: (l) => (l.podeDesfazer ? <Botao pequeno onClick={() => desfazer(l)}>Desfazer</Botao> : l.desfeita ? <span className="mudo">desfeita</span> : null) },
    ]} /></Estado></Cartao>
  </>
}
