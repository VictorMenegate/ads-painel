import type { Db } from './db.ts'

export { semear } from './semente.ts'

const contagem = (c: string) => `${c} INTEGER NOT NULL CHECK (${c} >= 0)`

export function criarTabelas(db: Db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS plataforma (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE, prefixo TEXT NOT NULL UNIQUE,
  teto_mes INTEGER NOT NULL CHECK (teto_mes > 0)
);
CREATE TABLE IF NOT EXISTS produto (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
  preco INTEGER NOT NULL CHECK (preco > 0),
  margem_bps INTEGER NOT NULL CHECK (margem_bps BETWEEN 1 AND 9999)
);
CREATE TABLE IF NOT EXISTS campanha (
  id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, nome TEXT NOT NULL,
  plataforma_id INTEGER NOT NULL REFERENCES plataforma(id),
  produto_id INTEGER NOT NULL REFERENCES produto(id),
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1)),
  orcamento INTEGER NOT NULL CHECK (orcamento >= 500),
  versao INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS campanha_plataforma ON campanha (plataforma_id);
CREATE TABLE IF NOT EXISTS metrica (
  campanha_id INTEGER NOT NULL REFERENCES campanha(id), dia TEXT NOT NULL CHECK (length(dia) = 10),
  ${['impressoes', 'cliques', 'gasto', 'vendas', 'receita'].map(contagem).join(', ')}, margem INTEGER NOT NULL,
  PRIMARY KEY (campanha_id, dia),
  CHECK (cliques <= impressoes AND vendas <= cliques AND margem <= receita)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS metrica_dia ON metrica (dia);
CREATE TABLE IF NOT EXISTS alteracao (
  id INTEGER PRIMARY KEY, campanha_id INTEGER NOT NULL REFERENCES campanha(id),
  quando TEXT NOT NULL, dia TEXT NOT NULL,
  origem TEXT NOT NULL CHECK (origem IN ('recomendacao', 'manual', 'desfazer')),
  acao TEXT NOT NULL CHECK (acao IN ('escalar', 'reduzir', 'pausar', 'reativar')),
  orcamento_de INTEGER NOT NULL, orcamento_para INTEGER NOT NULL,
  ativa_de INTEGER NOT NULL, ativa_para INTEGER NOT NULL,
  motivo TEXT NOT NULL,
  desfaz_id INTEGER UNIQUE REFERENCES alteracao(id),
  CHECK ((origem = 'desfazer') = (desfaz_id IS NOT NULL)),
  CHECK (orcamento_de <> orcamento_para OR ativa_de <> ativa_para)
);
CREATE INDEX IF NOT EXISTS alteracao_campanha ON alteracao (campanha_id, id);
CREATE TABLE IF NOT EXISTS importacao (
  id INTEGER PRIMARY KEY, quando TEXT NOT NULL, arquivo TEXT NOT NULL,
  ${['novas', 'atualizadas', 'iguais', 'rejeitadas'].map(contagem).join(', ')}
);
CREATE TABLE IF NOT EXISTS importacao_erro (
  importacao_id INTEGER NOT NULL REFERENCES importacao(id), linha INTEGER NOT NULL, mensagem TEXT NOT NULL, conteudo TEXT NOT NULL,
  PRIMARY KEY (importacao_id, linha)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS parametro (id INTEGER PRIMARY KEY CHECK (id = 1), valores TEXT NOT NULL);
`)
}
