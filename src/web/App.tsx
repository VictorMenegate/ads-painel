import type { Painel } from '../server/painel.ts'
import { useDados } from './kit/api.ts'
import { data } from './kit/formato.ts'
import { useRota } from './kit/rota.ts'
import { Casca, Estado, Vazio } from './kit/ui.tsx'
import { Ajustes } from './telas/Ajustes.tsx'
import { Campanha } from './telas/Campanha.tsx'
import { Campanhas } from './telas/Campanhas.tsx'
import { Decisoes } from './telas/Decisoes.tsx'
import { Importar } from './telas/Importar.tsx'
import { Registro } from './telas/Registro.tsx'
import { Ritmo } from './telas/Ritmo.tsx'
import { temAcao } from './comum.tsx'

export function App() {
  const { partes, busca } = useRota()
  const painel = useDados<Painel>('/api/painel')
  const [tela = '', id] = partes
  const mudou = painel.recarregar
  const conteudo = (p: Painel) => {
    if (tela === '') return <Decisoes painel={p} mudou={mudou} />
    if (tela === 'campanhas' && id) return <Campanha key={id} id={id} mudou={mudou} />
    if (tela === 'campanhas') return <Campanhas painel={p} mudou={mudou} />
    if (tela === 'ritmo') return <Ritmo painel={p} mudou={mudou} />
    if (tela === 'importar') return <Importar key={String(busca.has('exemplo'))} exemplo={busca.has('exemplo')} mudou={mudou} />
    if (tela === 'registro') return <Registro mudou={mudou} />
    if (tela === 'ajustes') return <Ajustes painel={p} mudou={mudou} />
    return <Vazio><h1>Página não encontrada</h1></Vazio>
  }
  return (
    <Casca nome="Painel de Ads" rodape={painel.dados && <>Dados até {data(painel.dados.ateDia)}</>} itens={[
      { para: '/', rotulo: 'Decisões', conta: painel.dados?.campanhas.filter(temAcao).length },
      { para: '/campanhas', rotulo: 'Campanhas' },
      { para: '/ritmo', rotulo: 'Ritmo' },
      { para: '/importar', rotulo: 'Importar' },
      { para: '/registro', rotulo: 'Registro' },
      { para: '/ajustes', rotulo: 'Ajustes' },
    ]}>
      <Estado {...painel}>{painel.dados && conteudo(painel.dados)}</Estado>
    </Casca>
  )
}
