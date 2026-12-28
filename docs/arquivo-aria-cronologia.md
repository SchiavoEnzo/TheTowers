# Cronologia do Arquivo de Ária

Acesso: Arquivo de Ária → Explorar a linha cronológica, em `/aria/cronologia`. Mantém a restrição da conta administradora aprovada no backend. A cronologia mostra rascunhos autorais; publicar uma página continua sendo uma decisão editorial separada.

Cada entidade aceita `fictionalEndDate` opcional, com até 300 caracteres. `fictionalDate` é o início ou a data conhecida do acontecimento; `fictionalCreationDate` permanece independente. Os campos são textuais e aceitam calendários fictícios. Nenhum campo recebe datas automaticamente por criação de cadastro.

A interpretação reconhece anos inteiros positivos, negativos e zero, prefixos de aproximação, intervalos explícitos entre anos, “e antes”, “para frente” e o marcador narrativo “hoje”. Um formato desconhecido mantém seu texto e aparece na área sem posição cronológica definida. Não há conversão para calendário gregoriano, inferência de datas pelo título ou uso da data de criação para ordenar acontecimentos. Limites invertidos comparáveis são recusados.

A visualização reúne todos os registros selecionados em um único eixo horizontal por anos: períodos são intervalos proporcionais e acontecimentos são pontos, inclusive quando sua descrição possui uma data de fim. Faixas próximas ao eixo separam legendas e intervalos sobrepostos sem criar escalas independentes. O clique em qualquer intervalo ou ponto exibe os detalhes abaixo, na mesma página. Há limites abertos, zoom e deslocamento horizontal. O fundo vai do vermelho ao branco, e a linha do vermelho ao preto. Uma lista alternativa atende telas pequenas e navegação por teclado. O filtro de mundo continua disponível; os registros selecionados compartilham a mesma escala. “Hoje” não recebe um número de ano; o traço com seta indica que sua extensão permanece indeterminada. Os filtros e o cursor preservam a seleção entre páginas.

A referência funcional é a organização de marcos narrativos contextualizados da [Timeline Reflections de Destiny 2, descrita pela Bungie](https://www.bungie.net/7/en/News/article/destiny-2-new-player-exp). A interface, o código, os recursos visuais e o conteúdo são próprios do The Towers; não são utilizados materiais gráficos ou narrativas do jogo.

## API e persistência

`GET /api/aria/timeline` aceita `kinds=period,event`, `worldId`, `limit` até 100 e cursor `after`. A autorização antecede a validação. Retorna contagem, datas sem posicionamento e cursor opaco. O índice `aria_timeline_order_v1` e os metadados `timeline` são derivados das datas; não são fontes canônicas independentes. Toda edição ou restauração de entidade recalcula os metadados. Leituras de publicação recalculam a partir da revisão fixada, preservando datas históricas.

## Conversão dos registros existentes

1. Carregar as variáveis de ambiente locais do backend, sem publicar credenciais.
2. Executar `node scripts/migrate-aria-timeline.js --plan /caminho/privado/plano.json` para análise somente de leitura.
3. Revisar o plano. Ele contém apenas intervalos explícitos e datas propostas, sem completar informações desconhecidas.
4. Executar `node scripts/migrate-aria-timeline.js --apply /caminho/privado/plano.json` após o backend atualizado estar disponível.

A aplicação verifica proprietário, revisão e datas de origem; registra nova revisão e auditoria por entidade; preserva a informação original no histórico. Conteúdo alterado em paralelo fica em conflito e não é sobrescrito. Publicações existentes não mudam. O comando gera relatório privado ao lado do plano e calcula o índice dos registros sem alteração semântica. Não execute o relatório como código nem o inclua no Git.

`npm run test:timeline:mongodb` verifica transações, índice, cursor e idempotência exclusivamente em três coleções temporárias `timelinecheck_<UUID>_`, removidas ao finalizar. Os testes automatizados usam dados fictícios e não consomem IA. Não foram adicionadas dependências de interface ou banco de grafos. A implantação usa branches e checkouts isolados da fase de atlas.
