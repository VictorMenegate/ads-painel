import { useEffect, useState } from 'react'
import { COLUNAS } from '../../core/importar.ts'
import type { Conferencia } from '../../server/importacao.ts'
import { curto, semCentavos } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { dataHora, numero } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { avisar, Botao, Cartao, Dialogo, Estado, Tabela, tentar, Topo } from '../kit/ui.tsx'

interface Importacao { id: number; quando: string; arquivo: string; novas: number; atualizadas: number; iguais: number; rejeitadas: number }
const erros = [
  { titulo: 'Linha', num: true, largura: '70px', ver: (e: Conferencia['erros'][number]) => e.linha },
  { titulo: 'Erro', ver: (e: Conferencia['erros'][number]) => <span className="tom-ruim">{e.mensagem}</span> },
  { titulo: 'Conteúdo', ver: (e: Conferencia['erros'][number]) => <code>{e.conteudo}</code> },
]

export function Importar({ exemplo, mudou }: { exemplo: boolean; mudou: () => Promise<void> }) {
  const [arquivo, setArquivo] = useState('colado.csv')
  const [csv, setCsv] = useState('')
  const [r, setR] = useState<Conferencia | null>(null)
  const [aberta, setAberta] = useState<Importacao | null>(null)
  const [sobre, setSobre] = useState(false)
  const [ocupado, setOcupado] = useState(exemplo)
  const historico = useDados<Importacao[]>('/api/importacoes')

  const conferir = async (texto: string, nome: string) => {
    setOcupado(true)
    setCsv(texto); setArquivo(nome); setR(null)
    await tentar(async () => setR(await api<Conferencia>('/api/importacoes/conferir', 'POST', { csv: texto })))
    setOcupado(false)
  }
  useEffect(() => {
    if (exemplo) void api<{ csv: string }>('/api/importacoes/exemplo').then((e) => conferir(e.csv, 'exemplo.csv'), (e: Error) => { avisar(e.message, 'ruim'); setOcupado(false) })
  }, [exemplo])

  const abrir = async (f: File | undefined) => {
    if (!f) return
    if (f.size > 5_000_000) return avisar('O arquivo passa de 5 MB', 'ruim')
    await conferir(await f.text(), f.name.slice(0, 120))
  }
  const gravar = async () => {
    setOcupado(true)
    const ok = await tentar(() => api('/api/importacoes', 'POST', { arquivo, csv }), 'Importado')
    if (ok) { setR(null); setCsv(''); await Promise.all([historico.recarregar(), mudou()]); if (exemplo) ir('/importar') }
    setOcupado(false)
  }
  const muda = r ? r.novas + r.atualizadas : 0

  return <>
    <Topo titulo="Importar">{!exemplo && <Botao onClick={() => ir('/importar?exemplo')}>Usar exemplo</Botao>}</Topo>
    <Cartao>
      <label className={`solta ${sobre ? 'sobre' : ''}`} onDragOver={(e) => { e.preventDefault(); setSobre(true) }} onDragLeave={() => setSobre(false)}
        onDrop={(e) => { e.preventDefault(); setSobre(false); void abrir(e.dataTransfer.files[0]) }}>
        <input type="file" accept=".csv,.tsv,text/csv,text/plain" onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = '' }} />
        <b>{csv && arquivo !== 'colado.csv' ? arquivo : 'Escolher ou soltar um CSV'}</b>
        <small>{COLUNAS.join(', ')}</small>
      </label>
      <textarea className="csv" aria-label="Conteúdo do CSV" placeholder="ou cole aqui" rows={csv ? 6 : 3} spellCheck={false} value={csv} onChange={(e) => { setCsv(e.target.value); setArquivo('colado.csv'); setR(null) }} />
      {!r && <div className="linha-flex"><Botao tipo="primario" disabled={!csv.trim() || ocupado} onClick={() => conferir(csv, arquivo)}>Conferir</Botao></div>}
    </Cartao>

    {r && <Cartao titulo={`${numero(r.total)} linhas`} acao={<div className="linha-flex"><Botao onClick={() => { setR(null); setCsv(''); if (exemplo) ir('/importar') }}>Descartar</Botao><Botao tipo="primario" disabled={ocupado || !muda} onClick={gravar}>{muda ? `Gravar ${numero(muda)}` : 'Nada a gravar'}</Botao></div>}>
      <div className="proporcao" aria-hidden="true">{(['novas', 'atualizadas', 'iguais'] as const).map((k) => r[k] > 0 && <i key={k} className={`d-${k}`} style={{ flexGrow: r[k] }} />)}{r.erros.length > 0 && <i className="d-rejeitadas" style={{ flexGrow: r.erros.length }} />}</div>
      <ul className="destinos">
        <li className="d-novas"><b>{numero(r.novas)}</b> novas</li><li className="d-atualizadas"><b>{numero(r.atualizadas)}</b> atualizadas</li>
        <li className="d-iguais"><b>{numero(r.iguais)}</b> iguais</li><li className="d-rejeitadas"><b>{numero(r.erros.length)}</b> rejeitadas</li>
      </ul>
      {r.erros.length > 0 && <><h3 className="secao">Rejeitadas</h3><div className="sangra"><Tabela linhas={r.erros} chave={(e) => e.linha} colunas={erros} /></div></>}
      {r.mudancas.length > 0 && <><h3 className="secao">Atualizadas</h3><div className="sangra"><Tabela linhas={r.mudancas.slice(0, 50)} chave={(m) => m.linha} colunas={[
        { titulo: 'Linha', num: true, largura: '70px', ver: (m) => m.linha }, { titulo: 'Campanha', ver: (m) => m.codigo }, { titulo: 'Dia', ver: (m) => curto(m.dia) },
        { titulo: 'Gasto', num: true, ver: (m) => <DePara de={semCentavos(m.antes.gasto)} para={semCentavos(m.depois.gasto)} /> },
        { titulo: 'Vendas', num: true, ver: (m) => <DePara de={numero(m.antes.vendas)} para={numero(m.depois.vendas)} /> },
        { titulo: 'Margem', num: true, ver: (m) => <DePara de={semCentavos(m.antes.margem)} para={semCentavos(m.depois.margem)} /> },
      ]} />{r.mudancas.length > 50 && <p className="mudo mais">e mais {numero(r.mudancas.length - 50)}</p>}</div></>}
    </Cartao>}

    <Cartao titulo="Importações"><Estado {...historico}><Tabela linhas={historico.dados ?? []} chave={(i) => i.id} vazio="Nenhuma importação" colunas={[
      { titulo: 'Quando', ver: (i) => dataHora(i.quando) }, { titulo: 'Arquivo', ver: (i) => i.arquivo },
      { titulo: 'Novas', num: true, ver: (i) => numero(i.novas) }, { titulo: 'Atualizadas', num: true, ver: (i) => numero(i.atualizadas) }, { titulo: 'Iguais', num: true, ver: (i) => numero(i.iguais) },
      { titulo: 'Rejeitadas', num: true, ver: (i) => (i.rejeitadas ? <Botao pequeno tipo="perigo" onClick={() => setAberta(i)}>{numero(i.rejeitadas)}</Botao> : 0) },
    ]} /></Estado></Cartao>
    {aberta && <ErrosGravados i={aberta} aoFechar={() => setAberta(null)} />}
  </>
}
const DePara = ({ de, para }: { de: string; para: string }) => (de === para ? <span className="mudo">{de}</span> : <><span className="mudo">{de}</span> → {para}</>)

function ErrosGravados({ i, aoFechar }: { i: Importacao; aoFechar: () => void }) {
  const d = useDados<Conferencia['erros']>(`/api/importacoes/${i.id}/erros`)
  return <Dialogo largo titulo={i.arquivo} aoFechar={aoFechar}><Estado {...d}><Tabela linhas={d.dados ?? []} chave={(e) => e.linha} colunas={erros} /></Estado></Dialogo>
}
