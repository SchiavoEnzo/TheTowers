# Arquivo de Ária — diagnóstico e proposta arquitetônica

Data: 22/12/2026. Fase 00 concluída para revisão. Implementação estrutural aguardando aprovação do proprietário, conforme as diretrizes 26 e 28 da solicitação.

## 1. Decisão proposta

Construir o Arquivo de Ária dentro dos dois projetos web existentes, com um módulo de domínio próprio no backend e três experiências conectadas no frontend: Exploração, Leitura e Administração. Manter JavaScript ESM/JSX, Next.js, React Router, Zod e MongoDB Atlas. A plataforma continua sendo TheTowers; The Towers é o universo e Ária é um mundo desse universo.

Reutilizar autenticação, contas, componentes visuais, proteção de edições, campanhas e referências às fichas. Separar o conteúdo editorial das regras mecânicas e implementar uma política de autorização comum a todas as consultas do arquivo. Publicação, condição canônica e conhecimento dentro do mundo serão dimensões independentes.

Não reativar os projetos Mobile. A compatibilidade com celulares será entregue no site responsivo. Não cadastrar conteúdo, criar índices, instalar dependências, contratar armazenamento ou publicar mudanças nesta fase.

## 2. Repositórios e estado analisado

| Repositório | Revisão examinada | Diagnóstico |
| --- | --- | --- |
| SchiavoEnzo/TheTowers | `feat/the-architect`, HEAD `30ec3d46b58bdf4ae9864002315f5e9948ea8781`, incluindo alterações locais pendentes de dados | Backend ativo: Next.js Pages API, driver MongoDB 7.10.0, Zod, contas, fichas, campanhas, modelos públicos e The Architect. |
| SchiavoEnzo/TheTowers-frontend | `feat/the-architect`, HEAD `b3feccc8b78859811910683957250b94bdc2f45b`, incluindo alterações locais pendentes | React/JSX, React Router 7 dentro de Next.js, proxy `/api`, navegação de arquivo de campo e interface responsiva. |
| SchiavoEnzo/TheTowers-Mobile | `main`, `ad8d4ccc5773e835d7a236e14adb7b60960c885b` | Cópia anterior do backend, limitada a autenticação e agentes; driver declarado `^6.22.0`, gravações completas sem `If-Match` e sem os limites atuais de contas/sessões. |
| SchiavoEnzo/TheTowers-Mobile-frontend | `main`, `74413019d1c925410e8a1bcfef307b49afe7c687` | Expo 55/React Native, autenticação e CRUD de fichas; sem atlas, editor, grafo ou cronologia reutilizáveis. |

Os dois repositórios Mobile ainda existem no GitHub e não estão marcados como arquivados. Isso não comprova que seus serviços estejam ativos. Se alguma API antiga ainda compartilhar o Atlas, deve-se confirmar seu desligamento, pois seu código não impõe as proteções atuais da API web. Não houve mudança nesses serviços.

Os checkouts web estão atualmente em `/home/djin/Documentos/app/back/`; o caminho anterior informado pela IDE não existe neste computador. Há 12 arquivos alterados/adicionados pela tarefa de rolagem de dados, ainda sem commit. Eles foram preservados. A futura branch do arquivo deve partir de uma base que preserve esse trabalho, sem misturá-lo ao commit do módulo editorial.

Os dados atuais de produção não foram inventariados: o conector do Atlas repetiu a solicitação de autenticação sem concluir a conexão. Portanto, a existência de registros correspondentes aos cinco nomes iniciais ainda precisa ser verificada antes do cadastro. As conclusões de arquitetura abaixo decorrem dos contratos e serviços examinados.

## 3. Arquitetura existente e reutilização

O fluxo HTTP é `pages/api/[...path].js → routes → controllers → services → models Zod`. O backend reutiliza uma conexão MongoDB por processo. `accounts` contém credenciais/perfil; `sessions` contém sessões Bearer com validade de 24 horas. O serviço atual limita o sistema a 12 contas e duas sessões simultâneas por conta. Não há papéis editoriais globais.

`records` guarda registros com `_id`, `kind`, `owner`, `data` e `revision`. Campanhas acrescentam participantes e convites. O serviço permite consultar agentes por participação em campanha; essa permissão mecânica não deve ser interpretada como autorização editorial para publicar suas informações. `public` é um catálogo de modelos de RPG, não um sistema de cânone; suas rotas continuam exigindo autenticação.

| Recurso existente | Reutilização | Limite que exige implementação própria |
| --- | --- | --- |
| `utils/revision.js`, ETag e If-Match | Precondições de gravação e resposta 412/428. | O contador de revisão atual não preserva versões anteriores. |
| `EditConflict`, `mergeEdits`, `UnsavedChanges` | Comparação de alterações e proteção do rascunho. | Arrays são tratados como unidades atômicas; capítulos e blocos precisarão de IDs estáveis. |
| Being, Agent e Threat | Vínculo opcional com ficha existente, autorizado no backend. | Being exige atributos mecânicos; não serve como cadastro obrigatório de uma figura histórica. |
| Local | Referência opcional a local já usado em campanha. | Hoje contém somente nome e descrição. |
| Date/Campaign | Integração opcional com registros existentes. | Exigem timestamps reais; não representam calendários fictícios ou datas desconhecidas. |
| Campanhas e The Architect | Pertencimento, contexto de campanha e propostas editoriais. | Sessões e memória narrativa não são publicações canônicas. |
| Interface atual | Cores, tipografia, componentes de feedback e navegação. | Ainda não há editor longo, visualizador cartográfico ou biblioteca de uploads. |

O frontend é uma aplicação cliente: `pages/index.jsx` carrega a interface sem SSR e `ui/FieldArchive.jsx` define o React Router. `ui/api.js` redireciona chamadas sem sessão para login. Leituras públicas opcionais exigirão um transporte específico do arquivo, sem alterar o comportamento das fichas atuais. O proxy em `next.config.mjs` pode continuar atendendo as novas rotas.

## 4. Referências de experiência

As referências orientam funções, não a reprodução de interfaces ou recursos visuais.

| Referência | Princípio adotado |
| --- | --- |
| [World Anvil](https://www.worldanvil.com/learn/beginner-tutorials/use-world-anvil) | Artigos, mapas e cronologias como portas conectadas para descobrir o mundo. |
| [Obsidian](https://obsidian.md/help/plugins/graph) e [backlinks](https://obsidian.md/help/plugins/backlinks) | Referências explícitas e grafo local expansível, com controle de profundidade. |
| [Google Earth](https://developers.google.com/maps/documentation/earth/quickstart) | Exploração progressiva, seleção espacial e passagem entre pontos de interesse. |
| [Disco Elysium](https://store.steampowered.com/app/632470/Disco_Elysium__The_Final_Cut/) | Referência conceitual para leitura contextual e perspectivas narrativas; sem copiar textos, imagens ou identidade. |
| [Notion](https://www.notion.com/help/writing-and-editing-basics) | Produção modular, ordenação de blocos e organização de documentos. |

## 5. Fronteiras do módulo

Adicionar um domínio `aria/` ao backend, com contratos, política de acesso, serviços e persistência próprios. Registrar `/api/aria` no roteador existente, mantendo os contratos de RPG. No frontend, introduzir rotas e componentes específicos do arquivo, carregando editor, atlas e grafo sob demanda.

```mermaid
flowchart LR
  V[Exploração / Leitura / Administração] --> API[API de Ária]
  API --> P[Autenticação + política de acesso + projeção]
  P --> E[Conteúdo e revisões]
  P --> G[Mapas, relações e cronologia]
  P --> M[Mídia protegida]
  E --> DB[(Atlas existente)]
  G --> DB
  M --> DB
  RPG[Fichas e campanhas existentes] -. vínculos autorizados .-> P
```

Não introduzir banco de grafos, servidor WebSocket, migração para TypeScript, reconstrução de autenticação nem serviço de IA para o cadastro editorial. As coleções e índices novos serão aditivos, após aprovação, e não serão criados durante cada leitura pública.

## 6. Modelagem proposta

Identificadores estáveis em hexadecimal de 24 caracteres mantêm compatibilidade com os utilitários atuais. Slugs são nomes de navegação, nunca a identidade de uma entidade. Cada recurso possui escopo de universo/mundo, revisão, autoria, datas técnicas, política de leitura e ponteiros para revisão de trabalho e revisão publicada.

| Coleção proposta | Conteúdo e justificativa |
| --- | --- |
| `aria_entities` | Universo, mundo, territórios, reinos, localidades, espécies, personagens narrativos, organizações, governos, tecnologias, sistemas mágicos, artigos, documentos, eventos, períodos, calendários, fontes e referências narrativas de campanha. Um discriminador `kind` evita uma coleção por conceito. |
| `aria_chapters` | Capítulos/seções editáveis com blocos identificados, para leitura e gravação progressivas de documentos extensos. |
| `aria_relations` | Relações direcionadas, menções, vínculos com campanhas/fichas e referências documentais; tipos e períodos próprios. |
| `aria_facts` | Afirmações independentes, com condição canônica, fontes, justificativa, perspectiva, conhecimento e visibilidade próprios. |
| `aria_revisions` | Revisões imutáveis de entidades, capítulos, relações, fatos, mídia e objetos cartográficos. Guarda versões de unidades limitadas, sem copiar toda a enciclopédia. |
| `aria_memberships` | Papéis e capacidades por universo/mundo, vinculados às contas existentes. |
| `aria_media` | Metadados, autoria, licença/origem, legenda, alt, vínculos e referência ao arquivo e às suas variantes. |
| `aria_cartography` | Mapas, camadas e elementos, discriminados por tipo; geometria, período, limites e relações com entidades. |
| `aria_search` | Projeção pesquisável por unidade autorizável e revisão publicada; nomes, alternativas e trechos não se misturam com segredos de outra unidade. |
| `aria_imports` | Lotes em preparação, conflitos, correspondências e confirmação idempotente; introduzida na fase de interoperabilidade. |
| `aria_audit` | Registro de concessões de acesso, revisões, publicações, restaurações e decisões canônicas. |

Não é necessário criar todas as coleções na Fase 01. Os tipos de domínio serão contratos Zod estritos; blocos e geometrias terão limites de tamanho, profundidade e quantidade. As datas técnicas de alteração usam UTC; as datas internas do mundo têm outro contrato.

Reino é uma especialização de território. Relações territoriais aceitam hierarquias diferentes e mudanças históricas, com detecção de ciclos. Não haverá uma sequência obrigatória de continente → reino → cidade. Um personagem narrativo pode existir sem ficha e pode vincular Being/Agent/Threat já existente. Consultar esse vínculo nunca publica automaticamente atributos ou campos privados da ficha.

Fontes documentais são entidades referenciáveis. A autoria real e a fictícia são campos distintos. A instituição emissora, a credibilidade e o caráter parcial de um documento não determinam a verdade objetiva do universo.

## 7. Cânone, publicação e autorização

Manter separadamente:

- Condição de cada afirmação: `CONFIRMED`, `PROPOSED`, `INFERRED`, `UNKNOWN`, `DISPUTED`, `DEPRECATED`.
- Estado editorial: rascunho, em revisão, publicado ou arquivado.
- Natureza da afirmação: objetiva, crença, testemunho ou interpretação, incluindo informação incorreta dentro da ficção.
- Conhecimento ficcional: público, regional, individual ou segredo.
- Permissão tecnológica: quem pode ler, escrever, revisar, publicar e aprovar o cânone.

Conhecimento público dentro de Ária não significa publicação anônima na internet. Recomenda-se acesso inicialmente restrito às contas autorizadas. Leitura anônima só será habilitada por decisão explícita e somente para revisões publicadas destinadas a esse público.

| Papel | Autoridade inicial proposta |
| --- | --- |
| Administrador do universo | Designa colaboradores, administra políticas, publica e aprova alterações canônicas. A primeira conta é indicada pelo proprietário; nenhum cadastro recebe esse papel automaticamente. |
| Autor | Produz conteúdo próprio ou delegado e o encaminha para revisão. |
| Editor autorizado | Revisa e edita os conteúdos delegados. Publicação e aprovação canônica são capacidades separadas, concedidas explicitamente. |
| Mestre | Vincula sua campanha e encaminha propostas derivadas dela; não altera o cânone por ser mestre. |
| Jogador | Consulta publicações e conteúdos de campanha/individuais expressamente concedidos. |
| Leitor | Consulta exclusivamente o conteúdo publicado ao qual tem acesso. |

A decisão de leitura considera recurso, bloco/fato, ancestrais, campanha e entidades referenciadas. Uma concessão no filho não amplia uma restrição do pai. Ser administrador editorial não concede automaticamente acesso às informações privadas de uma campanha alheia.

A política será aplicada a detalhe, listas, prévias, busca, sugestões, contagens, grafos, relações, mapas, miniaturas, arquivos, exportações, revisões e recuperação contextual. Recursos inacessíveis retornam resposta indistinguível de inexistentes. Não devolver primeiro todos os dados para escondê-los no React. Um grafo não pode atravessar um nó privado para revelar conexões indiretas.

A publicação verifica referências e audiência: publicar um documento não publica seus anexos, mapas ou entidades privadas. Rótulos de referências são resolvidos por ID e autorização; nomes confidenciais não devem ficar gravados como atalhos públicos. Texto livre continua exigindo revisão humana: não se promete detectar semanticamente todos os segredos escritos sem marcação.

Consultas privadas permanecem `no-store`. Cache público futuro usa somente projeção publicada e inclui revisão e geração da política de acesso na chave; revogação precisa invalidá-lo antes de novas leituras. Projeções desatualizadas de busca nunca substituem a verificação da autorização atual.

## 8. Editor, revisões e documentos extensos

Proposta: Tiptap com núcleo/extensões abertos, interface própria e persistência no Atlas. O [núcleo é MIT e distingue extensões pagas](https://tiptap.dev/docs/editor/getting-started/overview); não ativar Cloud, histórico comercial, conversão comercial ou serviços de IA. O histórico será do próprio domínio.

O formato persistido será JSON de blocos validado pelo sistema, com IDs estáveis, conteúdo inline e marcas permitidas, adaptado ao editor. Incluir títulos, parágrafos, listas, imagens/galerias por ID, citações, tabelas, notas, divisores, informações destacadas, referências, cronologias/mapas incorporados, seções recolhíveis e anexos. Incorporações são visualizadores próprios, não iframes arbitrários. HTML e JavaScript não serão formatos executáveis.

Capítulos têm gravação e paginação independentes. O limite inicial proposto é 80 KiB por unidade gravada, abaixo dos 128 KB atuais da API. Documentos maiores são compostos por várias unidades, sem teto artificial de um único campo `desc`. A publicação fixa um manifesto de IDs de revisões de capítulos e dependências aprovadas; novas edições não alteram esse manifesto.

Toda mutação exige If-Match. Revisões preservam autor, momento, justificativa e versão de schema. Comparar versões e restaurar uma anterior cria um novo rascunho; não apaga o histórico e não publica automaticamente. Restaurar conteúdo não restaura privilégios revogados. Referências a mídia mantidas por revisões antigas também contam como uso.

Autosave salva rascunhos após inatividade e com frequência limitada, sem gerar uma revisão por tecla. Mudanças independentes entre capítulos podem ser salvas separadamente. No mesmo capítulo, conflitos em texto, exclusões e reordenação exigem comparação; não haverá vitória silenciosa da última gravação. Reordenar terá alternativa por botões/teclado. Coedição ao vivo não é necessária para esta entrega.

## 9. Atlas e mídia

### Cartografia

Recomendação para a Fase 02: OpenLayers, com projeção local em unidades do mapa, origem e extensão declaradas pelo autor. A biblioteca demonstra [imagens em projeções próprias](https://openlayers.org/en/latest/examples/static-image.html) e [desenho/modificação vetorial](https://openlayers.org/en/latest/examples/draw-and-modify-features.html). Isso atende raster, pontos, linhas, rotas, polígonos, camadas, zoom e deslocamento sem coordenadas terrestres.

[Leaflet](https://leafletjs.com/reference.html) estável com CRS simples é uma alternativa mais leve para visualização, mas o editor completo exigiria integrações adicionais. Sua referência atual padrão aponta para uma versão beta; qualquer escolha de Leaflet precisa fixar a versão estável e verificar os plugins. Não se recomenda adotar uma beta implicitamente. PMTiles pode ser avaliado para imagens muito grandes; é [formato de leitura, regravado para atualização](https://docs.protomaps.com/pmtiles/), e não substitui a persistência editorial.

O mapa não presume escala física: medições em quilômetros só aparecem se houver escala fornecida pelo autor. Cada mapa tem coordenadas próprias; ligações entre escalas usam entidade/elemento e mapa de destino. Sem referência espacial comprovada, não converter coordenadas automaticamente. Mapas históricos terão validade no calendário informado; ausência de dados não gera fronteiras ou interpolação.

Camadas começam configuráveis e vazias: geografia, política, biomas, água, relevo, cidades, administração, comércio, infraestrutura, organizações, história e fenômenos. Uma feição exige autorização do mapa, da camada, da própria feição e de seu alvo antes de ser exibida. Consulta por área visível e paginação evita carregar o atlas inteiro.

### Armazenamento

Não há upload reutilizável hoje; a imagem de perfil é apenas uma URL HTTPS. A proposta inicial é uma interface `MediaStorage` com adaptador GridFS no Atlas existente. Binários ficam em bucket próprio; registros editoriais guardam IDs e metadados, nunca Base64. Isso evita contratar outro provedor, mas usa armazenamento e transferência do plano Atlas atual, que precisam ser monitorados.

Comparação: arquivos estáticos no repositório só servem a recursos públicos versionados com deploy; não atendem rascunhos privados. Armazenamento de objetos é uma alternativa para mapas grandes e transferência direta, mas depende de conta/contratação aprovada. GridFS permite [leitura por partes e versionamento de arquivos](https://www.mongodb.com/docs/manual/core/gridfs/), porém não participa de transações de múltiplos documentos: upload e publicação precisam de finalização em etapas.

Limites iniciais propostos: imagens PNG/JPEG/WebP até 2 MiB, dimensões/pixels limitados, detecção por assinatura e decodificação; miniaturas e cópia de exibição. Processamento de imagem exigirá uma biblioteca declarada e fixada, como sharp, se não houver alternativa já aprovada. Vetores serão geometrias JSON validadas; SVG/HTML executáveis não entram como imagens confiáveis. Anexos como PDF exigem validação e download protegido, sem execução incorporada.

O upload usará uma rota Pages API própria para binário, com autenticação e a mesma política do módulo, sem aumentar o limite do catch-all atual. A [Vercel limita corpos a 4,5 MB por padrão](https://vercel.com/docs/functions/limitations); a opção maior exige condições de plano e não deve ser habilitada silenciosamente. Uploads maiores, especialmente mapas, serão avaliados por blocos ou adaptador de objetos antes da Fase 02.

Uploads ficam pendentes até validação/finalização; dados incompletos não podem ser publicados. Arquivos privados e suas miniaturas são servidos após autorização. A biblioteca mostra recursos sem referências considerando rascunhos, publicações, importações e histórico; limpeza é administrativa, com prazo de retenção e prévia, sem exclusão automática.

## 10. Grafo, pesquisa e cronologia

O grafo consulta relações no MongoDB, em ambas as direções, com visitas incrementais, conjunto de nós visitados e limites por chamada. Começar com SVG e disposição determinística para subgrafos pequenos, seleção por teclado, painel contextual e lista equivalente. Expansão consulta o servidor; a lista funciona também em telas pequenas. Uma biblioteca de layout só será adicionada se essa solução demonstrar limite real.

Pesquisa inicial: prefixos normalizados e nomes alternativos para sugestões; índice textual ponderado para título, alternativas e texto autorizado. O [MongoDB permite um índice textual por coleção, abrangendo vários campos](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-text/). Atlas Search pode ser avaliado se já estiver disponível no plano e houver necessidade de recursos adicionais; busca vetorial não é necessária. Snippets e contagens são produzidos depois da autorização, sem agregar texto secreto ao trecho público de uma entidade.

A projeção pesquisável aponta para unidade e revisão, com visibilidade própria. Datas, territórios, categorias e relações são filtros estruturados. A pesquisa considera a revisão publicada aprovada, não o rascunho mais recente. Mudanças de permissão e retirada de publicação invalidam a projeção; a leitura revalida sua fonte.

Datas fictícias carregam `calendarId`, expressão de apresentação, precisão e componentes conhecidos. Limites/ordem numérica são opcionais e só existem quando definidos pelo autor. Não ordenar datas desconhecidas como ano zero nem comparar calendários sem equivalência explícita. Eventos sem data aparecem como não datados. Eventos, relações e mapas históricos compartilham o filtro temporal apenas quando seus intervalos são comparáveis.

## 11. Índices e limites propostos

Validar os índices com consultas reais e `explain` depois da aprovação; não criar todos preventivamente. Prefixar consultas pelo universo/mundo e aplicar o filtro de autorização antes de paginação, contagens e agregações.

| Consulta | Índice inicial candidato |
| --- | --- |
| Catálogo de entidades | `{ worldId: 1, kind: 1, publicationState: 1, _id: -1 }` |
| Sugestão por nome | `{ worldId: 1, normalizedName: 1, _id: 1 }`; alternativas em índice separado com um único campo multikey |
| Relações de saída/entrada | `{ worldId: 1, from: 1, type: 1, _id: 1 }` e equivalente para `to` |
| Histórico de recurso | `{ subjectType: 1, subjectId: 1, number: -1 }`, único |
| Colaboração | `{ universeId: 1, worldId: 1, userId: 1 }`, único para o escopo definido |
| Camadas/elementos de mapa | `{ worldId: 1, kind: 1, mapId: 1, layerId: 1, _id: 1 }` |
| Linha temporal ordenável | `{ worldId: 1, calendarId: 1, orderStart: 1, _id: 1 }`, sem inventar `orderStart` ausente |
| Identidades de importação | Identificador externo por namespace e escopo, com unicidade parcial quando presente |

Não usar `2dsphere` para coordenadas locais de Ária. Caixas delimitadoras e intervalos de coordenadas terão limites explícitos; o melhor índice espacial só será escolhido após medir a distribuição real das feições. Não colocar arrays de versões, blocos ou relações indefinidamente dentro de um único documento BSON.

Limites de partida propostos, ainda não benchmarks: 50 resultados por página, máximo 100; prévias com poucos campos; grafo padrão com profundidade 1, máximo 3 e até 150 nós/300 arestas por resposta; mapa com até 200 feições por página e limite de vértices por geometria. Interromper e paginar expansões, em vez de truncar silenciosamente conteúdo do autor.

Meta de validação: consultas quentes paginadas com p95 até 500 ms em uma massa sintética de 10 mil entidades e 50 mil relações, registrando ambiente e custo. Carregamento de leitura ocorre por capítulo; dependências de mapa/editor não entram na página inicial. As metas serão ajustadas por medições, não apresentadas como desempenho já obtido.

## 12. Contratos de API para aprovação

Todas as rotas abaixo pertencem a `/api/aria`. As existentes continuam válidas. Usar no máximo um `:id` por rota evita a limitação atual do roteador, que só reconhece esse nome de parâmetro. Contexto de mundo/mapa vai em query ou payload validado.

| Operação | Contrato proposto |
| --- | --- |
| Entrada e identidade do visitante | `GET /bootstrap` retorna capacidades, acesso e portais permitidos. |
| Catálogo e página | `GET/POST /entities`; `GET/PATCH /entities/:id`. Listagem aceita mundo, tipo, território, período, q e cursor. |
| Capítulos | `GET/POST /chapters`; `GET/PATCH /chapters/:id`; paginação por documento. |
| Cânone | `GET/POST /facts`; `PATCH /facts/:id`; aprovação por operação editorial autorizada. |
| Relações e referências | `GET/POST /relations`; `PATCH /relations/:id`; `GET /entities/:id/backlinks`. |
| Pesquisa e grafo | `GET /search`, `/suggestions`, `/graph?root=...&depth=...`. |
| Cronologia | `GET /timeline?calendarId=...&territoryId=...&entityId=...`. |
| Mapas e editor | `GET/POST /maps`, `/layers`, `/features`; alterações por `/maps/:id`, `/layers/:id`, `/features/:id`. |
| Biblioteca e arquivos | `GET/POST /media`; upload binário dedicado; `GET /media/:id/file` e variante permitida. |
| Revisões | `GET /entities/:id/revisions`; `GET /revisions/:id`; `POST /revisions/:id/restore`. |
| Revisão/publicação | `POST /reviews`, `POST /publications`, `POST /entities/:id/archive`. O payload identifica recurso, revisões aprovadas e justificativa. |
| Permissões | `GET/POST /memberships`, `PATCH /memberships/:id`, restritos à administração do escopo. |
| Campanha e propostas | `POST /campaign-links`, `POST /proposals`; leitura exige também acesso à campanha referenciada. |
| Interoperabilidade | `POST /imports`, `GET /imports/:id`, `POST /imports/:id/commit`, `GET /exports`. |
| Contexto para IA | Serviço interno de leitura filtrada; não oferecer ferramenta genérica de banco ou aprovação canônica. |

Listagens retornam `{ items, nextCursor, hasMore }`; nenhum total global de recursos ocultos. Detalhes retornam DTO autorizado e ETag da unidade editável. Alterações exigem If-Match; operações repetíveis de importação/publicação usam identificador idempotente e validação do mesmo payload. Retornar 412 em conflito de revisão, 428 sem precondição, 422 para conteúdo inválido e 404 para recurso inacessível. Não assumir que a sanitização atual `visible()` é suficiente para Ária.

Importação JSON usa IDs externos/locais estáveis e mapeamento de referências; Markdown usa metadados de identificação e referências explícitas. Primeiro preparar/validar e mostrar duplicidades, vínculos desconhecidos e diferenças. Nome igual é candidato a revisão, não ordem de mesclar. Confirmar somente as escolhas do operador e as revisões esperadas. Um lote grande é dividido e retomável; o resultado deve dizer quais unidades foram confirmadas. Repetir a confirmação não duplica entidades. Exportação contém só as unidades autorizadas e não inclui credenciais ou estados administrativos desnecessários.

## 13. Navegação e apresentação

| Rota de interface proposta | Experiência |
| --- | --- |
| `/aria` | Portal The Towers / mundo Ária: entrada editorial, mapa quando fornecido, reinos, documentos, personagens e atualizações autorizadas. |
| `/aria/atlas/:id` | Exploração cartográfica com camada, seleção e posição preservadas. |
| `/aria/enciclopedia` | Categorias, pesquisa e descobertas por relações. |
| `/aria/entidades/:id` | Página contextual: reino, personagem, organização, local, conceito ou acontecimento. |
| `/aria/documentos/:id` | Leitura por capítulos, sumário, notas, imagens, referências e documentos relacionados. |
| `/aria/cronologia` | Eras, calendários, filtros e acontecimentos sem data. |
| `/aria/relacoes/:id` | Grafo local ou lista equivalente. |
| `/aria/galeria` | Recursos visuais autorizados. |
| `/aria/administracao` | Produção, revisão, mídia, cânone, importações e colaboradores, conforme capacidade. |

Adicionar uma entrada Arquivo de Ária à Central e à navegação principal sem substituir as fichas, campanhas ou The Architect. Exploração e Leitura têm interface editorial; ferramentas administrativas aparecem em área própria. Retorno usa estado/URL com mapa, centro, zoom, camadas, período, entidade e capítulo/âncora; identificadores nessa URL não contornam permissões.

Reino terá módulos editáveis para os campos solicitados: identidade, símbolos, território, história, ambiente, população, espécies, cultura, idiomas, crenças, governo, direito, economia, tecnologia, magia, organizações, infraestrutura, diplomacia, personagens, eventos, conflitos e documentos. Cada reino pode ordenar/ocultar módulos vazios. As mesmas entidades e referências alimentam mapa, artigos e documentos.

Preservar os tokens de cores atuais: fundo escuro, superfícies vinho, texto claro e destaque vermelho; títulos serifados e legendas de arquivo já existentes. Evitar métricas administrativas como abertura do mundo. Sem mapa autoral, mostrar um estado vazio honesto e caminhos de leitura, não desenhar continentes fictícios. Referências contextuais abrem por foco/clique, não apenas hover. Mapas e grafos têm lista alternativa, controles de teclado, rótulos e foco visível; animações respeitam movimento reduzido.

O fluxo ilustrado na solicitação, que menciona Torre do Reator, é um teste de conectividade futura. Não autoriza cadastrá-la como geografia canônica conhecida nesta fase.

## 14. Cadastro inicial e integração com campanhas

Após aprovação, preparar somente os cinco registros/identidades fornecidos: The Towers, Ária, Terras Molhadas, A penúltima dívida e Promethia Djanavan. Registrar a origem dessa informação como determinação do proprietário. Os demais campos permanecem ausentes/desconhecidos, sem textos biográficos, datas, mapas, retratos, espécies ou atributos inventados.

Antes de inserir, verificar IDs/nomes alternativos já existentes no Atlas e apresentar correspondências. Promethia pode começar como personagem narrativo sem ficha. A campanha A penúltima dívida pode ser uma referência narrativa até haver um registro RPG confirmado: o modelo atual de campanha exige datas e outros dados que não foram fornecidos. Não criar uma campanha mecânica com datas falsas apenas para cumprir o cadastro nominal.

Vínculos com campanha podem apontar para personagens, reinos, regiões, eventos, períodos, documentos e organizações. Acontecimentos de sessão são propostas com proveniência e escopo de campanha. A aprovação editorial cria ou revisa a unidade canônica correspondente; a IA e as sessões nunca aprovam essas mudanças automaticamente.

A futura recuperação para IA recebe usuário, campanha, entidade/local/período, limites e classificação permitida; retorna trechos publicados/autorizados e referências às fontes/revisões. A leitura de crenças e depoimentos mantém essa classificação no contexto. O campo canônico do Architect não deve ser substituído automaticamente pelo banco inteiro de Ária, nem receber segredos de outros participantes.

## 15. Plano incremental e testes de aceitação

| Fase | Entrega concreta | Condição de saída |
| --- | --- | --- |
| 00 — esta entrega | Diagnóstico dos quatro repositórios, decisões, modelos, contratos, navegação e riscos. | Aprovação arquitetônica, indicação da conta administradora e confirmação das opções de acesso/mídia. |
| 01 — fundação | Branches isoladas; permissões; identidades iniciais revisadas; entidades/fatos; editor por capítulos; leitura; mídia protegida; revisões e revisão editorial. | Criar um personagem sem ficha; produzir/ler documento com imagem; testar conflito, publicação, restauração e isolamento por campo. |
| 02 — atlas | Importação autoral, projeção local, camadas, pontos, rotas, polígonos, editor e navegação entre mapas. | Abrir ponto e entidade, alternar camadas, editar geometria e voltar mantendo contexto; nenhum dado geográfico inventado. |
| 03 — relações | Pesquisa, sugestões, referências, backlinks e grafo/lista, integrando reinos e documentos. | Percorrer ligações entre páginas sem duplicar a entidade e sem revelar referências restritas. |
| 04 — história | Calendários fictícios, períodos, datas imprecisas, apresentações documentais e mapa histórico quando houver dados. | Filtrar eventos e relações por calendário/território, distinguir testemunho de verdade objetiva e manter datas desconhecidas. |
| 05 — consolidação | Importação/exportação JSON/Markdown, propostas de campanha, recuperação contextual autorizada, medição e manutenção. | Repetir importação sem duplicação; revisar conflitos; aprovar proposta manualmente; confirmar segurança e desempenho com massa de teste. |

O plano preserva os critérios completos solicitados; não considera uma fundação editorial isolada como conclusão do módulo. Cada fase terá revisão do resultado antes de ampliar dependências ou infraestrutura. Merge e deploy dependem de autorização; aprovação arquitetônica não autoriza contratação de serviços pagos.

Testes a implementar nas fases correspondentes:

- Regressão das fichas, progressão/NEX, rolagens, campanhas, catálogo público e Architect; provedores de IA simulados.
- Matriz de papéis e isolamento entre universos, mundos, campanhas e indivíduos; usuário removido e permissão revogada durante uma leitura.
- Segredos em títulos, blocos, fontes, relações, anexos, miniaturas, autocompletar, snippets, contagens, grafos, geometria, histórico e exportações.
- Duas edições simultâneas, capítulos distintos, reordenação concorrente, edição após revisão e restauração sem perda de histórico ou ampliação de ACL.
- Integridade de referências, ciclos territoriais, exclusão/arquivamento de alvos, dependências de publicação e arquivos usados apenas por revisões antigas.
- Upload com MIME incorreto, arquivo ativo, excesso de pixels, interrupção e rejeição de arquivo não finalizado; arquivo privado não acessível por URL direta.
- Calendários sem conversão, datas desconhecidas/aproximadas e lacunas históricas, sem preencher fatos automaticamente.
- Lotes JSON/Markdown inválidos, nomes duplicados, referências ausentes, revisão alterada antes da confirmação e retomada idempotente.
- Navegação por teclado, leitor de tela nos controles, contraste, movimento reduzido, larguras de 360/390/768 px e listas alternativas ao mapa/grafo.
- Consultas paginadas e planos de índices em massa sintética, sem usar dados privados de produção nos testes; medições de tempo e memória com limites de expansão.

## 16. Verificação desta fase e pendências

Em 22/12/2026, `node --test` passou nos checkouts atuais: 14 arquivos de teste no backend e 11 no frontend. Incluem a alteração local de rolagem, que permanece sem commit/deploy. São verificações de regressão da base atual; as funcionalidades propostas de Ária ainda não existem nem foram apresentadas como testadas. Nenhuma geração paga de IA foi feita e nenhuma coleção, índice ou registro de produção foi modificado.

Principais decisões aguardando aprovação: módulo separado com reutilização da infraestrutura; personagens narrativos independentes; revisões publicadas imutáveis; política comum de acesso; leitura inicialmente restrita; GridFS no Atlas existente com limites; Tiptap aberto na Fase 01; OpenLayers na Fase 02. Também falta indicar a conta administradora e reconectar o Atlas para verificar registros correspondentes ao cadastro inicial.

O objetivo imediato após aprovação é a Fase 01, em branches `feat/arquivo-aria` isoladas nos projetos web, preservando o trabalho pendente de dados. A documentação legada que ainda anuncia o aplicativo mobile deverá ser corrigida junto à atualização de documentação aprovada, sem reativar os serviços antigos.
