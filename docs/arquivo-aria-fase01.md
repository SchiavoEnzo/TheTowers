# Arquivo de Ária — Fase 01

Fundação editorial aprovada pelo proprietário. The Towers é o universo; Ária é o mundo. O módulo permanece reservado à conta confirmada `enzoschiavo238@gmail.com`, chamada pelo proprietário de `enzo238`.

## Acesso

Depois de entrar com essa conta, abra **Central → Arquivo de Ária**, em `/aria`. O vínculo de administração usa o ID permanente `6af763cd4c6addf536908684` em `aria/policy.js`. Nomes de perfil, campos enviados pelo navegador e e-mails semelhantes não concedem acesso. A permissão não pode ser editada pelas rotas de perfil.

Outras contas não recebem a capacidade `aria:admin`, não veem o menu e recebem 404 nas rotas do arquivo. Sem sessão, continua valendo a autenticação normal da plataforma. O bloqueio também alcança revisões, prévias de publicação, imagens, miniaturas e upload. Não há leitura anônima, delegação de papéis ou compartilhamento editorial nesta fase, conforme a restrição expressa do proprietário.

Na primeira visita, **Inicializar os cinco cadastros** cria somente The Towers, Ária, Terras Molhadas, A penúltima dívida e Promethia Djanavan. O processo é idempotente e transacional. Não cria fichas mecânicas, campanhas com datas fictícias, biografias, imagens ou geografia. Cadastros homônimos conflitantes exigem revisão; não são sobrescritos.

## Conteúdo entregue

- Entidades independentes das fichas: universos, mundos, reinos, territórios, locais, personagens, espécies, organizações, governos, tecnologias, sistemas mágicos, artigos, documentos, eventos, períodos, calendários, fontes e referências de campanha.
- Dados editoriais de identidade, nomes alternativos, categoria, hierarquia, resumo, capa, autoria real/fictícia, instituição, perspectiva e datas fictícias opcionais de criação da entidade e de acontecimento conhecido. Ambas aceitam texto livre, períodos ou datas aproximadas do calendário do autor, com até 300 caracteres cada. Vínculos a fichas/campanhas existentes são opcionais e autorizados pelo serviço de registros atual.
- Capítulos com títulos, texto formatado, listas, imagens, galerias, citações, tabelas editáveis por células, notas, divisores, avisos, referências, acontecimentos relacionados, referências cartográficas, seções recolhíveis e anexos de imagem.
- Leitura por capítulos e sumário, navegação anterior/próximo e endereço que preserva o capítulo selecionado ao retornar de uma referência.
- Afirmações com os seis estados canônicos, fontes, justificativas, natureza e conhecimento ficcional. Relações direcionadas com tipo personalizado e período descritivo.
- Biblioteca de imagens reutilizáveis, autoria, origem, legenda, alt, condição canônica e consulta de referências atuais/históricas.
- Rascunhos, salvamento explícito, autosave opcional, download de rascunho, comparação de conflitos, histórico, comparação de revisões, restauração e arquivamento.

## Edições e publicação interna

Cada unidade é protegida por ETag/If-Match. O contador da revisão e a gravação são verificados em transação. Uma revisão antiga não pode sobrescrever uma nova; em conflito, o editor conserva o rascunho e oferece comparação e escolha explícita. Reordenação de blocos tem botões de teclado e IDs estáveis. O autosave limita a frequência e preserva texto digitado enquanto uma gravação está pendente.

Publicação e condição canônica são independentes. Publicar um documento não transforma suas afirmações PROPOSED em CONFIRMED. Conhecimento público dentro da ficção também não torna uma página pública na internet. Todas as publicações desta fase continuam exclusivas do administrador.

Antes de publicar, o servidor prepara um manifesto com revisões exatas da entidade, capítulos, afirmações e imagens. A confirmação envia a assinatura desse manifesto; mudanças concorrentes invalidam a operação. O manifesto final aponta para revisões imutáveis. Alterar o rascunho ou substituir uma imagem não muda uma publicação anterior. Restaurar cria um novo rascunho e preserva o histórico e a publicação existente.

## Persistência e mídia

O módulo usa `aria_entities`, `aria_chapters`, `aria_facts`, `aria_relations`, `aria_media`, `aria_revisions` e `aria_audit`. Não reutiliza o catálogo `public` como cânone e não altera os dados de `records`. Índices aditivos são criados durante a inicialização administrativa, sem migração destrutiva.

Binários usam o bucket GridFS `aria_files`, com coleções `.files` e `.chunks`; os registros normais guardam referências, não Base64. Imagens PNG/JPEG/WebP são verificadas pela assinatura e decodificadas pelo sharp, com limite de 2 MiB e 16 milhões de pixels, preservação do original e geração de cópia WebP e miniatura. O original pode ser baixado pelo administrador. EXIF e formatos ativos não são usados para executar conteúdo. O processamento de imagem é carregado apenas quando necessário. Não foi contratado outro serviço de armazenamento.

O upload usa `/api/aria-upload`, com autenticação, If-Match, limitação de frequência e limite de bytes durante a leitura do corpo. Downloads e miniaturas exigem Bearer e são carregados pelo cliente como blobs temporários, com `no-store` e revogação das URLs locais ao desmontar o componente. HTML, SVG e JavaScript não são aceitos como imagens.

Como GridFS não participa da transação dos metadados, os arquivos só ficam vinculados após o original e as duas variantes serem concluídos. Em falha ambígua, não há exclusão automática que possa corromper uma revisão histórica. Imagens sem referências podem ser identificadas na biblioteca; limpeza física e retenção administrativa são etapas futuras. Arquivar preserva dados e arquivos históricos.

## Instalação e testes

Manter Node.js 24 e executar `npm ci` nos dois projetos. As novas dependências diretas são sharp `0.35.5` no backend e o núcleo aberto do Tiptap `3.35.3` no frontend. O frontend também recebeu a correção compatível Next.js `16.4.6`, e o `semver` transitivo foi atualizado para `7.8.6` nos dois projetos após os alertas do build. A auditoria npm final não identificou vulnerabilidades conhecidas em nenhum dos dois lockfiles. Não há Tiptap Cloud, conversão comercial ou chamadas de IA no editor. A configuração Atlas e o proxy `BACKEND_URL` existentes continuam sendo usados.

`npm test` executa os testes sem consumo de IA. Os testes novos cobrem vinculação da conta, negativa de acesso, inicialização, concorrência, revisões, publicação, referências inválidas, ciclos e validação de imagem.

`npm run test:aria:mongodb` é opt-in e usa as credenciais locais já configuradas. Ele cria coleções com prefixo aleatório `ariacheck_<UUID>_`, restringe todos os acessos a esse prefixo e verifica a remoção em `finally`. Valida transações reais, gravações concorrentes, GridFS, arquivos históricos e publicação/restauração. Não recebe coleções reais do aplicativo.

Na validação desta entrega passaram 15 arquivos de teste no backend, 12 no frontend e os builds de ambos. O teste reprodutível no Atlas passou e removeu suas nove coleções temporárias, com zero remanescentes. A verificação de navegador com armazenamento real isolado validou cadastro, editor, HTML inerte, upload/miniatura, publicação, conflito, restauração, autosave com resposta atrasada, bloqueio de outra conta e largura de 390 px; não houve erros de JavaScript.

## Limites e próximas fases

Cada unidade editável aceita até 80 KiB; documentos maiores são divididos em capítulos. A publicação admite até 500 capítulos e 500 afirmações por entidade. Listas usam cursor e limite de 100 por página; seletores oferecem carregamento adicional no painel editorial. Revisões são preservadas e paginadas.

Atlas gráfico/editor cartográfico, grafo visual, pesquisa textual avançada e por nomes alternativos, calendário estruturado, importação/exportação editorial completa e recuperação de contexto para IA continuam nas próximas fases aprovadas no plano. Os blocos de mapa e acontecimentos guardam referências, sem inventar geometria ou datas. A biblioteca desta fase aceita imagens; PDFs e outros anexos ainda não estão disponíveis. O download de rascunho JSON não substitui a importação/exportação validada planejada.

Não houve promoção automática de acontecimentos das campanhas para o cânone, alteração das fichas mecânicas nem chamada paga de IA nesta implementação.
