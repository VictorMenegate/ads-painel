# Painel de Ads

Painel de campanhas pagas que decide por lucro depois da mídia, e não por ROAS, e só recomenda mudança quando os números sustentam.

![Decisões: gasto por lucro de cada campanha, com a linha de equilíbrio e a faixa de incerteza](docs/inicio.png)

A loja, os produtos, as campanhas e as plataformas (Lupa, Mural e Vitrine) são fictícios. Não há integração com nenhuma plataforma de anúncios: os números entram por CSV e aplicar uma recomendação muda o orçamento só aqui dentro.

## O que faz

- **Decisões**: cada campanha é um ponto em gasto por lucro, com a haste mostrando o intervalo provável. Haste que cruza a linha de equilíbrio ainda não permite decidir. O mesmo gráfico em ROAS mostra que cada produto tem o próprio mínimo.
- **Recomendações**: escalar, reduzir, pausar, manter ou aguardar dado, com o motivo em uma frase. Aplicar, uma ou todas, muda o orçamento e registra.
- **Campanha**: a certeza se formando dia a dia, a conta do equilíbrio e o histórico. Orçamento e pausa também mudam à mão, com motivo.
- **Ritmo**: gasto acumulado do mês contra o teto de cada plataforma, projeção e o dia em que estoura.
- **Importar**: CSV conferido antes de gravar, com novas, atualizadas, iguais e o erro de cada linha rejeitada. Reenviar o mesmo arquivo não soma nada.
- **Registro** de toda mudança, com desfazer.
- **Ajustes**: janela, amostra mínima, confiança, tamanho dos passos, e preço e margem dos produtos.

![Uma campanha: a faixa de conversão se fechando abaixo do equilíbrio](docs/campanha.png)

![Ritmo do mês por plataforma](docs/ritmo.png)

## Como rodar

Precisa de Node 22.18 ou mais novo e pnpm.

```sh
pnpm install
pnpm build
pnpm start      # http://localhost:3000
```

Para desenvolver, `pnpm dev` abre a interface em http://localhost:5173 com a API na porta 3000. O banco é um arquivo SQLite (`app.db`), criado com dados de exemplo na primeira vez.

### Demo no navegador

`pnpm build:demo` gera `dist-demo/`, uma página estática em que a mesma API roda dentro da página, sobre SQLite em WebAssembly. Recarregar volta aos dados de exemplo.

## Decisões técnicas

**A decisão é sobre conversão, não sobre ROAS.** Um clique custa CPC e uma venda deixa uma margem, então a campanha empata quando a conversão é CPC ÷ margem por venda. Isso troca “o ROAS está bom?” por uma pergunta com resposta estatística: a conversão real está acima ou abaixo desse número? Na semente, uma campanha com ROAS de 4,5 perde dinheiro e outra com 2,4 lucra, porque a margem dos produtos é diferente.

**Só age quando o intervalo inteiro está de um lado.** `src/core/recomendar.ts` usa o intervalo de Wilson, que se comporta bem com poucas vendas e com zero vendas, onde a aproximação normal devolve um intervalo de largura zero. Antes disso há um mínimo de amostra que conta as vendas feitas ou as que deveriam ter acontecido no equilíbrio: zero venda em muitos cliques também é informação. Quando falta dado, o motivo diz quantos cliques faltam, ou que o tráfego não basta para a janela.

**Os últimos dias ficam de fora.** A venda costuma ser atribuída depois do clique, e o dia recente parece pior do que é. A janela termina dois dias antes do último dado. Depois de uma mudança, a campanha espera sete dias antes de receber outra recomendação. Os dois prazos são ajustáveis.

**Aumentos disputam a folga do teto.** Avaliadas uma a uma, várias campanhas boas somariam um aumento que estoura o mês. A folga por dia é repartida da mais lucrativa para a menos, e quem não cabe vira “manter”. A projeção usa o orçamento de agora vezes a parte dele que a campanha costuma gastar, então responde na hora a cada mudança.

**Aplicar grava exatamente o que se viu.** O pedido leva a ação, o valor e a versão da campanha. O servidor refaz a conta e devolve conflito se algo mudou no meio. O lote é uma transação: ou entra inteiro ou não entra.

O que ele não resolve:

- Olhar todo dia e agir no primeiro sinal aumenta a chance de erro além do nível de confiança escolhido. A espera depois de cada mudança atenua, não elimina.
- O intervalo cobre a incerteza da conversão. A margem por venda entra como média fixa, o que subestima o risco quando os valores dos pedidos variam muito.
- O lucro medido é médio. O próximo real investido pode render menos, e por isso os passos são pequenos.
- A venda é a que a plataforma atribui ao clique. Não há medida de incrementalidade, e arquivo com mais vendas que cliques é recusado.
- Mudar a margem de um produto não reescreve as métricas já importadas.
- O leitor de CSV foi testado só com arquivos sintéticos. Não há login, então o registro não diz quem mudou.

## Estrutura

```
src/core/     regras puras: estatística, equilíbrio, recomendação, ritmo e leitura do CSV
src/server/   esquema, semente, painel, mudanças, importação e rotas (Hono + SQLite)
src/web/      telas em React
src/demo/     adaptador de banco para o navegador
tests/        regras e API
```

## Testes

`pnpm check` roda tipos, testes e build. `CHROMIUM=/caminho/do/chromium pnpm captura` refaz as imagens de `docs/` e falha se houver erro no console ou rolagem lateral.

## Licença

MIT
