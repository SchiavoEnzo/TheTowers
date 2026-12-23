# The Architect — diagnóstico e plano

Branch: `feat/the-architect`, nos dois repositórios. Sem merge ou publicação em produção. Referências consultadas em 10/12/2026. Testes usam provedores simulados, sem gerações pagas.

## Arquitetura existente

O backend é JavaScript ESM, Next.js Pages API e MongoDB 7.10.0/Atlas. `pages/api/[...path].js` encaminha para routes → controllers → services → models Zod. O frontend é JavaScript/JSX, Next.js e React Router 7, com proxy HTTP da API. Não há TypeScript nem servidor WebSocket persistente; introduzi-los globalmente seria uma migração sem benefício necessário.

`records` armazena Being, Agent, Threat, Campaign, objetos e demais fichas. Being contém identificação, recursos, naturais, atributos, perícias, inventário e extras; Agent acrescenta classe/patente, Threat acrescenta elemento/VD/tamanho/espécie. A campanha já guarda proprietário, contas participantes, agentes e convites com hash/validade. Sessões Bearer ficam em `sessions`; permissões são aplicadas nos services. Edições completas exigem revisão (`If-Match`). Há regras de nível/NEX, origens, classes, recursos derivados e catálogo público.

Conflitos a evitar: alterar a ficha global de um agente por decisão da IA; deixar o CRUD genérico contornar o limite de jogadores; expor segredos pelo detalhe/escudo da campanha; chamar modelos dentro de transações repetíveis; depender de memória do processo/serverless; repetir cobrança após timeout; tratar login OAuth como permissão de consumo. O módulo mantém o estado de jogo da campanha separado das fichas originais e reutiliza contas, campanhas e convites.

## Referência funcional independente

Esta é uma análise das informações públicas do fornecedor, não uma inspeção autenticada nem confirmação de seu código interno.

| Mecânica | Evidência pública / limite da observação |
|---|---|
| Criação | Personagem e mundo escolhido ou descrito; abertura gerada. |
| Ações escritas | Texto do jogador recebe uma resposta do mestre por rodada. |
| Dados | d20 e dificuldade visível em situações incertas. |
| Ficha/progressão | Vida, nível, ouro, equipamento, magias e missões mantidos pelo jogo. |
| Continuidade | Campanhas persistem e podem ser retomadas depois. |
| Multiplayer | Convite por link, até cinco amigos além do anfitrião. |
| Decisões inesperadas | Mundos e consequências ramificados são anunciados. |
| NPCs | Memória de NPCs e reputação são anunciadas. |
| Ritmo | Modos narrativos e acesso sem agenda são anunciados. |
| Recuperação | A página About descreve refazer/remover rodadas. |
| Não confirmado | Ordem coletiva exata, sincronização, banco, modelos, prompts, compactação, validação de regras e transações. |

Fontes: [site](https://www.oldgregstavern.com/), [About](https://www.oldgregstavern.com/about), [Google Play](https://play.google.com/store/apps/details?id=com.oldgregstavern.app). Nenhum código, identidade visual ou material privado foi copiado.

## Plano incremental

1. Contratos estritos, índices e extensão de campanhas existentes; ficha de jogo isolada.
2. Motor determinístico, rodadas, ações idempotentes, leases e snapshots.
3. Context Builder, memória limitada, provedores oficiais/simulado e orçamento atômico.
4. OAuth separado do login, desativado por padrão e condicionado à aprovação de hospedagem/multiplayer.
5. Interface narrativa, chat sem IA, painel administrativo e monitoramento.
6. Testes de isolamento, concorrência, recuperação, falhas e campanhas longas; builds e verificação no navegador.

## OpenAI e elegibilidade

Os modelos solicitados aparecem no [catálogo oficial](https://developers.openai.com/api/docs/models). Isso não comprova acesso da conta: antes da primeira geração o provedor deve descobrir os modelos disponíveis para a credencial. A descoberta não autoriza uma geração de teste paga. O padrão de demonstração é `mock`; o modelo padrão real é econômico e configurável.

O [quickstart SIWC](https://developers.openai.com/siwc/quickstart) separa identidade de autorização de uso do plano. O [guia OSS](https://developers.openai.com/siwc/token-sharing-open-source) e o [cookbook](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) encaminham aplicações remotamente hospedadas para aprovação. TheTowers na Vercel não pode presumir elegibilidade por ser privado. O fluxo OSS publicado usa callback loopback; não o apresentamos como autorização para callback remoto. Um cliente e callback aprovados precisam ser configurados antes de habilitar o adaptador hospedado. Compartilhar o consumo do administrador com ações de outras contas exige autorização adicional explícita; permanece bloqueado por padrão.

Referências técnicas: [Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses), [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [SDK/quickstart](https://developers.openai.com/api/docs/quickstart), [preços](https://developers.openai.com/api/docs/pricing), [limitações OAuth](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations), [registro](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [renovação](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions), [descoberta OAuth](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

Não há chave configurada por esta implementação, teste de assinatura real, aprovação comprovada ou franquia oficial consultável presumida. O cânone inicial fica vazio, conforme solicitado pelo proprietário.

## Instalação e configuração

No backend, use Node 24 e `npm ci`. Copie `.env.example` para `.env.local` e configure o Atlas como já fazia. Execute `npm run dev`. No frontend, execute `npm ci` e `npm run dev`, mantendo `BACKEND_URL=http://localhost:3000`. Abra `http://localhost:3001/architect` depois do login. Crie ou selecione um agente, escolha modalidade/ambientação e crie a sala. Os convites ficam em Administração e consumo; o convidado faz login, seleciona um agente próprio e entra na sala.

O padrão `AI_PROVIDER=mock` funciona sem chave e produz cenas demonstrativas, sem custo e sem alegar geração real. Para habilitar a API, o proprietário deve definir `AI_PROVIDER=openai` e `OPENAI_API_KEY` **no backend**. Não use `NEXT_PUBLIC_`, não copie o ambiente para o frontend e não versione `.env.local`. Nenhuma destas instruções autoriza um deploy de produção; esta entrega permanece na branch dedicada.

`OPENAI_ECONOMY_MODEL` escolhe Economy; quando ausente, usa `AI_DEFAULT_MODEL`. `OPENAI_MODEL` e `OPENAI_ADVANCED_MODEL` escolhem Standard e Advanced. O SDK oficial instalado está fixado em `openai@7.72.0`; JOSE valida os tokens de identidade. O adaptador consulta o catálogo da credencial antes de gerar. A API convencional também usa a contagem oficial de tokens de entrada. Um modelo indisponível ou uma contagem não validável bloqueiam a geração. Um modelo novo exige revisão de compatibilidade e de preços em `AI_PRICE_OVERRIDES_JSON`.

As principais políticas de `.env.example` são: sete jogadores, orçamento global mensal de US$ 10, máximo de 8.000 tokens de entrada e 1.200 de saída, alvo de 4.000/750, 30 gerações por hora do responsável e uma chamada por rodada. A campanha também tem seu orçamento mensal próprio. Há limites separados para chat, ações, comandos administrativos e conexão OAuth. Os limites internos de tokens de cinco horas/sete dias e os percentuais manuais não são cotas oficiais.

O teto de saída por parâmetro vale para a API convencional. O provedor por assinatura usa um payload próprio: streaming, `store: false`, instruções de desenvolvedor e contexto explícito, sem `max_output_tokens` ou continuidade hospedada. Seu tamanho desejado é uma instrução, **não um teto rígido de tokens**. Há interrupção local por tempo/tamanho do texto, que também não garante um limite exato de consumo de raciocínio; as janelas internas são políticas conservadoras e o consumo final é contabilizado quando informado.

Para OAuth hospedado, mantenha `AI_OAUTH_ENABLED=false`, `AI_OAUTH_HOSTED_APPROVED=false` e `AI_OAUTH_MULTIPLAYER_APPROVED=false` até receber as autorizações correspondentes. O adaptador requer cliente público PKCE e callback HTTPS **registrados/aprovados para este serviço**, `AI_OAUTH_REDIRECT_URI` terminando em `/api/architect/oauth/callback`, e chave AES-256 em `AI_CREDENTIAL_ENCRYPTION_KEY`. O callback deve usar a origem pública do frontend, cujo proxy transmite o cookie HttpOnly. Este código não converte o registro dinâmico com loopback do fluxo OSS em um registro remoto. O cadastro/aprovação é externo ao projeto e não foi realizado.

## Fluxo de uma rodada

```mermaid
flowchart TD
  UI[Jogadores na sala] --> AUTH[API: autenticação e pertencimento]
  AUTH --> ACTIONS[Ações persistentes e idempotentes]
  ACTIONS --> READY[Grupo completo ou prazo/política]
  READY --> CLAIM[Transação: lease, orçamento e snapshot]
  CLAIM --> ENGINE[Game Engine: dados e estado preparado]
  ENGINE --> CONTEXT[Context Builder limitado e público]
  CONTEXT --> PROVIDER[Provedor escolhido sem fallback automático]
  PROVIDER --> VALIDATE[Schema estrito e regras de negócio]
  VALIDATE --> COMMIT[Transação: mundo, histórico e próxima rodada]
  COMMIT --> POLL[Clientes consultam o estado persistido]
  PROVIDER --> FAILURE[Falha: manter ações, dados e contabilidade]
  FAILURE --> RECOVER[Administrador recupera sem outra geração]
```

No modo individual, a ação abre a resolução. No síncrono, cada conta envia uma ação e o servidor reúne o grupo. No assíncrono, a primeira ação confirmada pode resolver o próximo acontecimento; outra ação que chegar depois do fechamento precisa se referir à nova rodada. A ordem persistida de acontecimentos é a autoridade, não o relógio do navegador. Cada jogador usa exatamente um agente; o limite inclui o criador. Um convidado removido perde acesso inclusive a páginas de histórico/consumo e precisa de convite válido para retornar. O retorno recupera sua ficha de jogo anterior, evitando renovar vida ou inventário ao sair e entrar.

Os clientes consultam a sala a cada cinco segundos enquanto visíveis. O último envio tenta resolver a rodada; uma sala aberta também verifica prazo/prontidão. Se todos desconectarem, os dados ficam no MongoDB e o próximo acesso continua o processamento necessário. **Não há worker nem cron que avance salas vazias em segundo plano.** Em `wait`, o prazo não descarta ações ausentes; em `skip`, o grupo pode avançar sem os ausentes após o prazo. Chat não passa pelo Context Builder e não chama a OpenAI.

Revisões serializam mudanças da sala. Ações independentes podem concorrer na mesma rodada ainda aberta, mesmo com uma versão de leitura anterior; não podem atravessar o número da rodada. Configurações administrativas exigem versão exata e ausência de ações recebidas. Uma lease de três minutos e um identificador de processamento impedem dois workers de aplicar o mesmo resultado. A chamada externa fica fora de transações que o driver possa repetir. Ações e requisições têm índices únicos, e cada tentativa possui reserva de orçamento própria.

## Regras determinísticas desta versão

As fichas originais continuam funcionando com suas regras existentes de classe/NEX. Ao entrar em The Architect, o agente recebe uma **ficha de jogo isolada nesta campanha**, com recursos, perícias, habilidades e cópias das entradas do inventário. Alterações na campanha não sobrescrevem a ficha original; alterações posteriores na ficha original também não reescrevem silenciosamente uma sessão em andamento.

| Ação | Regra do servidor |
|---|---|
| Narrativa | Registra a intenção; não muda atributos por texto livre. |
| Atributo principal | Força, Agilidade, Intelecto, Carisma e Vontade: um d20 por ponto e somente o maior resultado, sem bônus do atributo. Mínimo de 1d20; máximo de 50d20. |
| Natural/perícia | Inteligência, Sabedoria, Existência e perícias mantêm 1d20 + seu bônus numérico. |
| Teste | Dificuldade = 8 + 2 × dificuldade da campanha. O dado selecionado determina falha natural em 1 e sucesso natural em 20. |
| Ataque | Luta/Pontaria contra Defesa do NPC; dano d6, outro d6 em 20 natural. Atacar um NPC neutro também provoca hostilidade. |
| Defesa | Reduz em 2 o dano bruto recebido nesta rodada. |
| Objeto | Consome uma unidade disponível; não presume cura ou efeito de um texto de item. |
| Habilidade | Exige habilidade cadastrada, perícia válida e 1 de energia. Não automatiza efeitos arbitrários descritos em texto. |
| Descanso | Fora de confronto com NPCs hostis vivos, recupera até 2 PV e 1 energia, respeitando os máximos. |
| Ameaças | Blocos iniciais determinísticos derivados da dificuldade; NPCs hostis ativos retaliam, com limite de sete por rodada. |
| Armadura | Dano recebido = teto(dano bruto / (1 + ln(armadura + 1))), com armadura não negativa. |
| XP | Derrotar ameaça concede 25 XP ao grupo. Missão concluída exige aprovação administrativa para conceder 25 XP uma única vez. |
| Nível | A cada 100 XP ganhos nesta campanha: +1 nível, +2 PV, +1 Defesa e +1,75 Armadura. Não aumenta NEX automaticamente. |

Estes são contratos iniciais explícitos do módulo, não uma alegação de automatizar todos os efeitos do livro ou homebrews. Cura por objetos, efeitos complexos de equipamentos, magia e regras personalizadas exigem expansão determinística própria; a IA não recebe permissão genérica para inventar números. NPCs mantêm nome, personalidade e estado; relações declaradas em respostas válidas ficam ligadas a NPC/agente. Propostas podem iniciar/encerrar a hostilidade de NPCs vivos, mas não os revivem nem alteram seus atributos. A IA pode encerrar um capítulo; o administrador inicia outro arco. Não existe condição obrigatória de final de campanha.

Testes sugeridos pela IA são registrados para a próxima ação. O jogador realiza o teste pelo servidor, e a próxima resposta já recebe o resultado oficial. Assim não é necessária uma chamada auxiliar automática. Sumarização periódica é determinística e gratuita; qualquer futuro provedor auxiliar deverá usar o mesmo mecanismo de reserva/contabilização.

## Memória e privacidade

Imediata: ações da rodada, resultados e até três cenas recentes. Sessão: resumo limitado a 2.000 caracteres, compactado a cada dez rodadas. Permanente: até 40 fatos recentes no estado operacional, com todos os fatos originais preservados em `architect_memories`; o contexto recupera também memórias públicas relacionadas ao local/NPCs por consultas estruturadas. Canônica: campo editável, inicialmente vazio. Privada: eventos e memórias com destinatários explícitos, filtrados no servidor.

O contexto não carrega senhas, sessões, credenciais OAuth, e-mails, campos administrativos ou todo o histórico. Desejos privados da ficha original não entram automaticamente na chamada coletiva. Mensagens do chat ficam fora dela. Memórias privadas anteriores também ficam **fora do contexto coletivo**, inclusive para o administrador que não seja destinatário. Descobertas são reveladas explicitamente pelo comando administrativo, com auditoria. Isso evita depender apenas de uma instrução de prompt para proteger segredos existentes.

Prompts são código do próprio projeto, e mensagens/cânone são dados não confiáveis. O modelo não recebe ferramentas de banco ou administração. JSON inválido, destinatário externo, teste de perícia inexistente ou campo inesperado impedem a aplicação da resposta inteira. A interface usa texto React escapado, sem HTML gerado. Como em qualquer sistema generativo, não se promete impedir toda incoerência semântica de uma narração; a autoridade sobre acesso, dados e números permanece no servidor.

## Armazenamento e índices

| Coleção | Conteúdo / consulta principal |
|---|---|
| `records` existente | Campanha, membros e agentes originais; marcador `architect: true`. |
| `architect_sessions` | Estado operacional, personagens da campanha, configurações e revisão; chave da campanha e índice de proprietário. |
| `architect_rounds` | Estado, prazo, participantes esperados, lease, preparação e recibo validado; único campanha/rodada. |
| `architect_actions` | Ações imutáveis por conta/rodada; índice único campanha/rodada/usuário. |
| `architect_requests` | Idempotência por usuário/chave, com operação e digest do payload. |
| `architect_events` | Narrativa, chat, dados, descobertas e auditoria; índice campanha/ID e campanha/rodada. |
| `architect_memories` | Memórias originais com visibilidade, local e NPCs; índices compostos para recuperação estruturada. |
| `architect_snapshots` | Estado anterior à primeira rodada e a cada dez rodadas por padrão; intervalo configurável em `AI_SNAPSHOT_INTERVAL`. Índice campanha/rodada. |
| `architect_departures` | Ficha de jogo de quem saiu, preservada para retorno; chave campanha/usuário. |
| `architect_usage` | Reservas, consumo informado/indisponível, modelo, rodada e responsável; índices por campanha/data, usuário/data e estado/data. |
| `architect_budgets` | Ledger global e por campanha/mês, em inteiros de milionésimos de dólar. |
| `architect_limits` | Contadores de frequência com TTL. |
| `architect_connections` | Conexão OAuth independente por usuário, credenciais AES-GCM e estado da renovação. |
| `architect_oauth_attempts` | State com hash, nonce/verifier cifrados e TTL de dez minutos. |
| `architect_hosts` | Identificador opaco persistente da instalação hospedada. |
| `architect_calibrations` | Medições manuais de uso para comparação entre sessões. |

Os índices são inicializados no backend. Não há duplicação de contas, autenticação, tipos de agentes ou biblioteca pública. Os testes/migrations existentes foram preservados. O CRUD genérico não pode alterar o elenco de uma campanha Architect nem apagar seu histórico; use convites, saída, participantes e pausa.

## Finanças, limitações e recuperação

Antes da geração, uma transação reserva o pior custo permitido nos limites global e da campanha (mês em UTC). A escrita comum no ledger impede que campanhas concorrentes excedam o saldo por uma contagem fora da transação. Tokens de entrada/saída/cache/raciocínio retornados pela API são registrados; raciocínio já integra a saída e não é somado duas vezes. Custos exibidos são cálculos do TheTowers a partir das tarifas configuradas, não uma fatura oficial. O preço em cache é conservador por padrão; as reservas nunca dependem de um cache hit futuro. O prefixo estável de instruções/schema permite caching automático quando elegível.

O painel oferece consumo por rodada/modelo/responsável, janelas móveis de cinco horas/sete dias, reservas, alertas a 80% e projeção de mais 30 rodadas. A atribuição de uma chamada coletiva é à conta pagadora; não se inventa uma divisão exata de tokens entre jogadores. A comparação detalhada usa os últimos sete dias, e o ledger mensal é independente desse recorte. Medições manuais são datadas e identificadas como observações, sem endpoint fictício de franquia restante. As duas últimas observações permitem comparar variação percentual e tokens informados nesta campanha no intervalo; uma razão experimental por ponto observado não representa cota oficial e pode ser afetada por outros aplicativos/renovações. Há link para as configurações oficiais de uso.

Uma falha comprovadamente anterior à geração libera a reserva financeira. Uma tentativa enviada sem consumo final confiável mantém uma cobrança interna conservadora; não se presume custo zero por timeout. Uma resposta validada é persistida antes de aplicar o mundo. Se a aplicação cair depois do commit e antes da baixa financeira, a reconciliação usa o recibo salvo, sem gerar novamente. Se cair entre a resposta externa e a gravação do recibo, **não é possível garantir exactly-once de cobrança de um serviço externo**: o processamento fica recuperável, sem reenvio automático. O administrador aplica o resultado salvo ou apenas os dados determinísticos. Repetir uma requisição com a mesma chave não repete seus efeitos; usar a chave com outro payload recebe conflito.

Snapshots periódicos restauram estado em uma rodada de número novo, preservando eventos, ações e consumo anteriores. Não podem reincluir participantes removidos. A preparação integral é descartada depois do commit, conservando o recibo e os acontecimentos; isso evita duas cópias integrais do mundo para cada rodada de uma campanha longa. Uma operação em andamento precisa terminar ou ter sua lease expirada antes da recuperação. O orçamento esgotado ou a franquia bloqueada suspendem somente a geração: chat, fichas e histórico continuam acessíveis. A política não inventa horário de renovação. Um bloqueio OAuth exige verificar o uso e reconectar; nunca há fallback automático para a API paga, mesmo que a variável reservada de fallback esteja presente.

OAuth usa state, nonce, PKCE, cookie HttpOnly, validação JOSE de assinatura/issuer/audience/expiração e checagem separada de scopes. Tokens ficam cifrados com AAD do usuário. A renovação é serializada; uma renovação interrompida exige reconexão, em vez de reutilizar silenciosamente um refresh token possivelmente rotacionado. Desconectar desativa primeiro a conexão local e tenta revogar o token pelo endpoint oficial descoberto. Uma revogação remota não confirmada é informada ao usuário. A chave AES deve ser preservada e guardada em um gerenciador de segredos; sua troca exige reconectar as credenciais existentes.

## API do módulo

Todas as rotas usam `/api/architect`, autenticação Bearer do TheTowers e autorização de campanha; somente o callback OAuth usa state/cookie em lugar do Bearer.

| Método/caminho | Finalidade |
|---|---|
| `POST /architect` | Criar campanha com agente próprio, configurações e `requestId`. |
| `GET /architect/:id?before=ID` | Sala autorizada e 50 eventos, com paginação. Sem recibos, leases ou segredos de terceiros. |
| `POST /architect/:id/actions` | Uma intenção por conta/rodada com chave idempotente. |
| `POST /architect/:id/resolve` | Resolver rodada pronta, sem duplicar chamada. |
| `POST /architect/:id/chat` | Chat independente de IA. |
| `POST /architect/:id/commands` | Administrador: pausar, retomar, recuperar, restaurar, revelar, recompensar ou iniciar arco. |
| `PUT /architect/:id/settings` | Configuração com revisão exata. |
| `GET /architect/:id/usage` | Monitoramento apenas para o administrador. |
| `POST /architect/:id/leave` | Saída com revogação de acesso. |
| `GET/POST/DELETE /architect/connection` | Estado seguro, iniciar OAuth e desconectar a própria conta. |
| `POST /architect/usage-observation` | Registrar medição manual. |
| `GET /architect/oauth/callback` | Callback do cliente aprovado; não retorna tokens ao navegador. |

Convites e remoção de convidados reutilizam `/api/campaigns/:id/invites`, `/join` e `/members`. O marcador da campanha redireciona as URLs antigas da mesa para `/architect/:id`.

## Verificação e alcance da entrega

`npm test` nos dois projetos executa testes sem geração de IA ou acesso externo. Para ver os cenários individuais do módulo no backend:

```sh
node --test --test-isolation=none --test-reporter=spec test/architect.test.js test/architect-providers.test.js
```

`npm run test:mongodb` é um teste de integração opt-in com o cluster configurado. Ele força `mock`, cria coleções `drivercheck_<UUID>_*`, testa transações reais e remove/verifica a remoção de todas as coleções tocadas em `finally`. Inclui sete ações concorrentes e leitura da mesma campanha em um **novo processo Node**, comprovando que NPCs, rodada e histórico não dependem de memória do servidor. Nunca aponta os services para coleções existentes durante a execução.

Os cenários cobertos incluem criação solo/sete jogadores, convites/saída/retorno, corrida de ações, idempotência, persistência, NPCs, dados, inventário, energia, isolamento entre campanhas/usuários, JSON inválido, tentativas de enviar instruções como ações, indisponibilidade, orçamento, perda de lease, recuperação e 350 rodadas simuladas com memória limitada. OAuth é testado com transporte simulado e assinaturas locais: concessão/recusa, falta de scopes, falta de aprovação, state/nonce, expiração, rotação concorrente, revogação, limites manuais e ausência de fallback pago. A disponibilidade real e a elegibilidade de uma assinatura só poderão ser validadas após aprovação e autorização do proprietário.

A interface foi verificada com dois jogadores em navegador: criação, convite, rodada coletiva, NPC, consumo mock, pausa/retomada, chat durante pausa, texto HTML inerte, rascunho preservado durante atualização, reconexão, dados, snapshot e largura de 390px. Uma falha de rascunho encontrada nessa verificação foi corrigida antes da conclusão.

Limitações deliberadas: sem worker para salas vazias, sem busca vetorial, sem edição automática da ficha global, sem automação de todos os efeitos de homebrew, sem consulta inventada de franquia oficial e sem habilitar OAuth remoto por presunção. O narrador mock é uma demonstração determinística. O provedor local é uma interface reservada que recusa chamadas até receber implementação. Nenhuma chamada paga, conexão de assinatura real, merge na main ou publicação em produção foi realizada nesta tarefa.

## Relatório de alterações e validação final

O backend recebeu `architect/` (configuração, contratos, motor, contexto, memória, provedores, OAuth, orçamento, persistência e índices), controller/rotas próprios, guardas nos serviços existentes de campanha/CRUD e testes de integração isolados. Foram adicionadas somente as dependências oficiais `openai@7.72.0` e `jose@6.3.1`, mantendo as tecnologias e o banco já usados pelo projeto. O frontend recebeu entrada na Central, lobby/conexão, sala multiplayer, configurações reutilizáveis e estilos alinhados ao tema existente.

| Verificação executada | Resultado |
|---|---|
| `npm test` no backend | 13 arquivos de testes passaram, incluindo a regressão anterior e os cenários do módulo. |
| `npm test` no frontend | 11 arquivos de testes passaram. |
| `npm run build` nos dois projetos | Ambos concluídos. |
| `npm run test:mongodb` | Concorrência, autenticação, autorização e retomada em processo novo passaram; 21 coleções temporárias removidas e remoção verificada. |
| Simulação de 350 rodadas | Histórico original preservado, memória operacional limitada, 36 snapshots periódicos e preparações concluídas descartadas. |
| Navegador com dois jogadores | Criação, convite, narrativa coletiva, NPC, consumo, chat, pausa/retomada, rascunho, dados, reconexão e restauração passaram; zero erros de JavaScript. |
| Layout a 390px | Sem rolagem horizontal da página. |
| Segredos e produção | Nenhuma chave no frontend/Git, nenhum token OAuth no cliente, nenhuma geração paga e nenhuma alteração em produção. |

Os testes de navegador também usaram coleções com prefixo aleatório, descartadas ao encerrar a API de verificação. Builds e testes não publicam o site. A integração real de assinatura continua pendente de aprovação, cliente registrado, configuração e validação autorizada com uma conta elegível.
