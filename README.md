# As Torres · API de RPG
Backend Next.js conectado ao MongoDB, dedicado à API HTTP/JSON. A interface foi movida para o repositório independente `TheTowers-frontend`.

## Executar
Use Node.js 24.x, a mesma versão principal configurada na Vercel. Crie um usuário de banco no Atlas com acesso de leitura e escrita à base escolhida e permita o IP do servidor no acesso de rede. Use a URI de conexão do seu cluster e codifique caracteres especiais das credenciais na URI.
```sh
npm ci
cp .env.example .env.local
# Edite MONGODB_URI e MONGODB_DB em .env.local
npm run dev
```
A API fica em http://localhost:3000/api. A raiz `/` não possui interface e retorna 404. Em produção use HTTPS, configure as mesmas variáveis e execute `npm run build && npm start`. O backend usa transações e requer um replica set ou cluster compatível. Os índices são criados na primeira requisição. Execute `npm test` para validar os contratos das fichas, campanhas e perfil.

## Organização do backend

### The Architect

Motor narrativo multiplayer independente, com estado persistente, rodadas solo/síncronas/assíncronas, regras determinísticas e chat sem IA. O padrão `AI_PROVIDER=mock` permite testar sem chave nem cobrança. A integração real usa o SDK oficial e Responses API exclusivamente no backend; o provedor ChatGPT por assinatura fica desativado até aprovação oficial para hospedagem remota, com autorização adicional para multiplayer.

Veja [diagnóstico, referências, instalação, regras, API, segurança, orçamento e limitações](docs/the-architect.md). As variáveis ficam em `.env.example`. O espaço de cânone inicia vazio. `npm test` cobre o módulo com mocks; `npm run test:mongodb` acrescenta transações concorrentes e retomada por novo processo, somente em coleções temporárias. A interface fica em `/architect` no frontend.

### Limites de contas e sessões

São permitidas **12 contas no total**, incluindo a demonstração, e **duas sessões ativas por conta**. O terceiro login recebe 409 (`SESSION_LIMIT_REACHED`) sem revogar as duas sessões anteriores. Logout libera uma vaga imediatamente; sessões vencidas não contam, mesmo que o monitor TTL ainda não tenha removido seus documentos. A sessão expira após **15 minutos de inatividade**, com limite absoluto de **24 horas desde o login**. Somente o sinal autenticado `POST /api/auth/activity`, enviado pelo navegador após interação real, renova a janela; consultas automáticas, polling, downloads e autosave não a renovam. O servidor recusa a sessão vencida mesmo antes da limpeza TTL. Sessões legadas ainda ativas recebem uma única janela de adaptação de até 15 minutos, respeitando seu vencimento anterior. Ao atingir 12 contas, novos cadastros recebem 403 (`ACCOUNT_LIMIT_REACHED`), sem excluir contas existentes.

O cadastro reserva a vaga na mesma transação da criação usando um documento de coordenação na coleção `quotas`. Logins concorrentes são serializados por uma escrita no documento da própria conta antes da contagem e inserção da sessão. A contagem consulta os documentos reais, sem depender de um contador de vagas que possa ficar desatualizado. O seed de demonstração respeita o mesmo limite de criação. Outros processos que criem contas ou sessões devem usar esses serviços para preservar a garantia.

A migração `account-sessions-limit-2-v1`, executada uma vez na inicialização, mantém as duas sessões antigas com vencimento mais distante quando houver excesso. Não exclui contas; se o banco já tiver mais de 12, bloqueia novos cadastros até ficar abaixo do limite. O índice `{user:1, expires:-1, _id:-1}` permite localizar e contar sessões por usuário; o índice TTL de `expires` continua separado.

`npm run test:mongodb` verifica os limites com requisições concorrentes e dados temporários: disputa pela 12ª conta, disputa pela segunda sessão, expiração sem limpeza TTL, logout e migração de sessões antigas.

### Edições concorrentes

Registros retornam `revision`, iniciando em zero, inclusive para documentos antigos sem esse campo. `GET /api/{tipo}/{id}` também retorna `ETag` com a revisão entre aspas. Envie `If-Match: "0"` (usando a revisão realmente aberta) ao fazer `PUT` ou `DELETE` do registro completo. Sem o cabeçalho a API responde 428 (`REVISION_REQUIRED`); se outra gravação ocorreu, responde 412 (`REVISION_CONFLICT`) sem aplicar a alteração. Uma gravação válida retorna a revisão incrementada. A comparação e a escrita condicional acontecem na mesma transação; operações realizadas antes de um conflito são revertidas.

Os comandos de saldo `PUT/DELETE /api/money/{tipoId}/balance` exigem a revisão do **personagem**, não a do tipo de dinheiro. Alterações pontuais de saldo, agentes e participantes de campanha incrementam a revisão do registro afetado. Ações de referência que só atualizam `refRevision` não mudam os dados editáveis; esse contador interno não é exposto. Scripts/migrações que alterem dados também precisam atualizar a revisão. Não buscar automaticamente a revisão mais recente antes de salvar um payload antigo: isso anularia a proteção.

O frontend mantém o rascunho em caso de conflito, permite baixar uma cópia e comparar com a versão salva. Alterações em campos diferentes podem ser reunidas; alterações no mesmo campo e em listas exigem escolha explícita. A reaplicação prepara um rascunho para revisão, sem salvar automaticamente. Se o registro mudar novamente, a próxima tentativa também será recusada.

Backend e frontend devem ser publicados de forma coordenada: clientes antigos sem `If-Match` terão seus salvamentos recusados. O projeto mobile está fora do escopo; antes de considerar a proteção efetiva em produção, desativar qualquer API antiga ou outro processo que ainda grave no mesmo banco sem incrementar a revisão. Esta mudança não desativa serviços publicados.

### Verificação do driver MongoDB

O backend usa `mongodb` 7.10.0, com Node.js 24.x. Para conferir a integração após atualizar o driver, configure `MONGODB_URI` e `MONGODB_DB` em `.env.local` e execute `npm run test:mongodb`. O teste usa o cluster configurado e cria somente coleções com um prefixo aleatório `drivercheck_`, removendo-as ao terminar, inclusive em caso de falha. A credencial precisa poder criar/remover essas coleções e seus índices. Nenhuma coleção existente da aplicação é usada pelos serviços durante o teste.

A verificação cobre autenticação, CRUD, progressão, referências, commit/rollback de transações, índices, migrações e carga/cópia de modelos públicos. Exige MongoDB com replica set ou mongos. `npm test` continua executando a suíte local sem conexão ao banco.

### Super habilidade e promones

O modelo de personagem aceita `habilities.super-ability-affinity` (`inteligence` ou `wisdom`), `atributes.promone-field` e `atributes.promone-capacity`. A criação web exige a facilidade e começa os dois valores de promone em zero. Fichas anteriores continuam válidas sem os campos e podem escolher a facilidade na personalização. Uma facilidade já escolhida não pode ser trocada.

Cada novo avanço de 5% de NEX concede +1 em Inteligência e +1 em Sabedoria. Os bônus automáticos são `Intelecto = piso(Inteligência / 5) + piso(Sabedoria / 15)` e `Vontade = piso(Sabedoria / 5) + piso(Inteligência / 15)`, somados por diferença aos valores existentes. Baixar o NEX retira somente os pontos ganhos por esta progressão; restaurá-lo repõe esses pontos. A progressão começa no NEX da criação ou, para fichas antigas, no NEX salvo quando passam a usar a regra, sem ganhos retroativos.

No `PUT` da ficha, `promoneBets: [{ nex, target }]` permite resolver uma aposta por marco alcançado após essa base. `target` pode ser `field`, `capacity` ou `none`. Inteligência favorece o campo e Sabedoria favorece a capacidade: a chance é 60% no favorecido e 25% no outro. Sucesso no favorecido concede 4 pontos no alvo; sucesso no outro, 5; falha concede 2 no escolhido e 1 no outro; `none` não concede promones. É permitido decidir mais tarde sobre um marco ainda não resolvido.

O servidor sorteia com `crypto.randomInt`, grava o resultado na mesma transação da ficha e mantém o histórico em `habilities.extras.dossier.superProgression`. Repetir o comando não repete o sorteio; trocar a escolha de um marco resolvido retorna 409. Baixar e restaurar o NEX desativa e repõe os mesmos ganhos. Valores de promone e histórico enviados pelo cliente não substituem os resultados salvos.

### Progressão de personagens

Ao editar nível ou NEX, o backend compara a ficha enviada com a versão salva dentro da transação. Cada nível acrescenta 2 PV e 1 Defesa; cada avanço de 5% de NEX acrescenta 4 PV e 3 Sanidade. Reduções revertem essas diferenças. Os recursos atuais recebem o mesmo ajuste para preservar o dano já sofrido; Armadura e Determinação acompanham seus atributos-base. Salvar novamente sem alterar nível/NEX não concede novos ganhos. A criação usa os recursos iniciais informados como ponto de partida.

Nível deve ser inteiro positivo. NEX aceita somente 0–100 em passos de 5%; os poderes do catálogo em NEX 99% passam a exigir 100%. `GET /api/agent-progression` fornece os modelos e marcos de progressão das classes predefinidas. As escolhas ficam em `habilities.extras.dossier.classProgression`: `{ classId, track, powers: [{ nex, templateId, choice? }] }`. Há escolhas de poder em 15%, 30%, 45%, 60%, 75% e 90%; em 50%, Versatilidade permite outro poder ou a primeira habilidade de uma trilha diferente. Os pré-requisitos do livro permanecem descritos para conferência na mesa.

Habilidades fixas, de trilha e os poderes escolhidos são sincronizados com o NEX. Ao baixá-lo, apenas as habilidades gerenciadas perdem efeito na lista; as escolhas são guardadas para um novo avanço. Habilidades de origem e manuais são preservadas. Classes personalizadas recebem os recursos de progressão, sem habilidades automáticas; `dossier.classPreset: null` identifica uma classe explicitamente personalizada. O antigo campo `futureNotes` é removido ao salvar a ficha.

### Modelos públicos

A carga de armas em `data/base-weapons.js` contém 49 modelos: as 35 armas e seis munições da Tabela 3.3 fornecida em imagem, além de oito modelos da campanha ausentes dessa tabela. `data/ordem-weapon-table.js` transcreve dano, crítico, alcance, tipo, categoria, espaços, classificação, empunhadura e munição sem calcular médias nem alterar valores separados por barras. Esses dados aparecem nas descrições compatíveis com a API atual e em `source.tableRow`. Categoria 0 ou travessão são preservados no texto, pois o campo nativo atualmente aceita I–VII. Espaços não são convertidos em peso; o peso segue ausente. Benefícios adicionais e efeitos de laser, platiúno, dois tiros e desvio plasmático não são inventados.

Os 29 IDs anteriores são preservados; rifle, escopeta, adaga e facão passam a explicitar os nomes de referência fuzil de caça, espingarda, punhal e machete. A revisão `as-torres-base-weapons-table-3-3-v2` atualiza somente modelos com IDs conhecidos e `source.catalog: base-weapons-v1`, além de completar as armas e munições faltantes. Ela preserva cópias pessoais e publicações de outros catálogos. O contrato `storedObjects` permite ler/copiar os modelos sem peso; o formulário exige completar categoria e peso para editá-los.

A coleção `public` do mesmo banco armazena cópias independentes de modelos de `homebrews` (habilidades, rituais, itens e ameaças), `objects`, `money` e `threats`. Todos os usuários autenticados podem consultá-los. Os registros pessoais continuam na coleção `records`.

- `GET /api/public`: lista modelos com filtros `category`, `q`, `class`, `track` e paginação `before`.
- `GET /api/homebrews?scope=public`: consulta o mesmo catálogo pela área Homebrew; `scope=mine` é o padrão pessoal.
- `GET /api/public/:id`: abre um modelo público.
- `POST /api/public/:id/copy`: cria uma cópia editável na conta atual, com ID próprio.
- `POST /api/public` com `{ "kind": "homebrews", "recordId": "..." }`: publica uma cópia de um registro próprio. A API não permite editar ou excluir diretamente o modelo compartilhado; republicar o mesmo registro preserva o primeiro retrato publicado.

O seed contém 104 habilidades distintas das páginas **impressas 23–34** do PDF fornecido, com custos, pré-requisitos, classe, trilha, NEX mínimo e referência à página. Poderes comuns a várias classes são compartilhados. O final de Absorver Agonia, iniciado na p. 34, foi completado pela continuação na p. 35; habilidades que começam na p. 35 ficam fora deste recorte.

As páginas **impressas 114–143** acrescentam 82 rituais, 22 poderes paranormais e 11 referências de regras, com resumos e páginas de origem. Os rituais aparecem na categoria Rituais. Os poderes e as referências aparecem em Habilidades.

O catálogo é instalado na primeira conexão ao banco. Também é possível executar `npm run seed:public` para instalar e `node scripts/seed-public.js --validate` para validar sem conectar. As cargas têm marcadores separados e IDs estáveis, podem retomar uma execução parcial e usam `$setOnInsert`, exceto pela revisão explícita das armas acima. Cópias de ameaças são independentes do inventário e dos saldos pessoais.

O catálogo autenticado `GET /api/agent-origins` contém as 26 origens do PDF de Ordem Paranormal (páginas impressas 16–21). No `POST /api/agents`, envie `originSelection: { id, skills: [], choices: {} }` para cadastrar automaticamente a origem, os dois treinamentos de +5 e o poder no dossiê. `skills` é usado apenas pelo Amnésico, com duas perícias definidas pelo mestre. Engenheiro exige `choices.item`, Operário exige `choices.weapon` e Cultista Arrependido exige `choices.paranormalPower` e `choices.powerDescription`.

Quando uma perícia fixa de classe já vier da origem, envie outra em `classSelection.replacementSkills`. As perícias adicionais e substituições devem ser distintas de todas as já treinadas; Perito pode usar perícias da origem como especialidades elegíveis. Bônus em recursos, dano e efeitos condicionais são descritos nas habilidades e têm aplicação manual. Os benefícios são cadastrados na criação e preservados nas edições, sem reaplicação. Fichas existentes e cadastros manuais continuam compatíveis.

```text
controllers/          Entrada HTTP e respostas, com um controller por entidade
  auth.controller.js
  profile.controller.js
  agent.controller.js
  being.controller.js
  campaign.controller.js
  date.controller.js
  homebrew.controller.js
  local.controller.js
  money.controller.js
  object.controller.js
  threat.controller.js
  record.controller.js  Fábrica do CRUD compartilhado pelos controllers
models/               Contratos Zod por entidade e campos compartilhados
routes/               Métodos e caminhos de cada entidade; index.js reúne as rotas
services/             Autenticação, perfil, CRUD e regras das campanhas
database/             Conexão MongoDB e criação de índices
utils/                Erros, criptografia, consultas, acesso e validação de vínculos
pages/api/[...path].js Entrada Next.js que conecta o banco e encaminha a requisição
examples/             Exemplos de dados enviados à API
test/                 Testes dos contratos e dos fluxos da API
```

O fluxo é `pages/api → routes → controllers → services → MongoDB`. Os services validam os dados com os models e aplicam as regras de acesso, os vínculos e as transações. Controllers traduzem as chamadas HTTP em operações dos services. A conexão e os índices ficam em `database/`; as coleções existentes (`accounts`, `sessions`, `records` e `events`) foram preservadas, sem necessidade de migrar dados.

Cada recurso tem seu próprio arquivo em `models/`, `controllers/` e `routes/`. O CRUD comum é implementado em `services/record.service.js` e reutilizado pela fábrica `controllers/record.controller.js`. O controller de campanhas acrescenta convites, participantes, escudo, rolagens e combates, com regras em `services/campaign.service.js`. Cadastro, login e logout ficam em `services/auth.service.js`; consulta e edição de perfil ficam em `services/profile.service.js`.

Para acrescentar uma entidade, crie seu model e registre o contrato em `models/index.js`; crie o controller usando `createRecordController` e suas rotas com `resourceRoutes`; registre as rotas em `routes/index.js`. Ações específicas podem ser acrescentadas ao controller e ao respectivo service. O router aplica autenticação às rotas por padrão; apenas cadastro e login têm `public: true`.

Os módulos importam diretamente das pastas correspondentes; a antiga pasta `lib/` foi substituída pela organização acima. As URLs, os corpos JSON e os nomes dos campos do jogo continuam os mesmos. Métodos não permitidos recebem 405 com o cabeçalho `Allow`; caminhos inexistentes recebem 404.

Os testes exercitam os modelos e os fluxos de rotas, autenticação, permissões e vínculos com substitutos do MongoDB. Não exigem banco configurado. Para executar o servidor, configure o replica set local indicado em `.env.example` ou use a URI de um cluster Atlas.

## Rotas
Prefixo de todas as rotas: `/api`. Autenticação via `Authorization: Bearer TOKEN`, exceto cadastro e login. Sessões expiram em 24 horas. O cadastro cria conta e perfil na mesma gravação. A imagem de perfil é uma URL HTTPS que pode ser alterada ou removida com null.

| Método | Caminho | Entrada / finalidade |
|---|---|---|
| POST | /auth/register, /auth/login | email, password. Login devolve token e validade |
| POST | /auth/logout | Revoga o token utilizado |
| GET, PATCH | /profile | Consultar perfil ou alterar name e image |
| GET, POST | /{recurso} | Listar ou criar com o corpo da entidade |
| GET, PUT, DELETE | /{recurso}/{id} | Consultar, substituir os dados completos ou excluir |
| PUT | /money/{id}/balance | Definir a quantidade de um tipo de dinheiro em um personagem: character, kind e amount |
| DELETE | /money/{id}/balance | Remover esse dinheiro do personagem: character e kind no corpo JSON |
| POST | /campaigns/{id}/invites | Mestre gera código reutilizável válido por 24h. Novo código invalida o anterior |
| POST | /campaigns/{id}/invites/preview | Conta autenticada envia {"code":"..."} para consultar nome, descrição e validade do convite |
| POST | /campaigns/{id}/join | Conta autenticada envia {"code":"...","agent":"ID"}; entrada exige agente próprio |
| GET | /campaigns/{id}/agents | Participante consulta nomes, jogadores, classes e patentes dos agentes vinculados |
| POST | /campaigns/{id}/agents | Participante vincula um agente próprio com {"agent":"ID"} |
| DELETE | /campaigns/{id}/agents | Mestre desvincula um agente com {"agent":"ID"} |
| GET | /campaigns/{id}/members | Mestre consulta nomes das contas convidadas |
| DELETE | /campaigns/{id}/members | Mestre remove um convidado e seus agentes com {"member":"ID"} |
| GET | /campaigns/{id}/shield | Escudo do Mestre com fichas, últimas 30 rolagens e últimos 10 combates |
| GET, POST | /campaigns/{id}/rolls | Histórico ou rolagem com agent, group e key |
| GET, POST | /campaigns/{id}/combats | Histórico ou criação pelo mestre com name e threats (IDs presentes em enemies) |

Recursos CRUD: beings, agents, threats, objects, money, campaigns, dates, locals e homebrews. Os documentos retornam _id e data. POST e PUT recebem apenas o conteúdo de data. As listagens retornam até 100 itens, com busca por nome em q e paginação via before (último _id). Ameaças aceitam element. O histórico da campanha retorna os 100 eventos mais recentes.

O aceite do convite inclui a conta em `members` e vincula o agente em `data.users` na mesma transação. O agente deve pertencer à conta que aceita; uma seleção ausente ou alheia não concede participação parcial. Repetir o aceite com o mesmo agente não duplica os vínculos. Convites expirados ou substituídos são recusados, e somente o hash do código fica no banco. O frontend envia o código no corpo JSON, usando o fragmento do link para evitar expô-lo na URL da requisição.

O resumo dos agentes exige participação na campanha e não retorna fichas completas. Remover um convidado também desvincula seus agentes e revoga seu acesso compartilhado. Os testes locais e `npm run test:mongodb` cobrem seleção obrigatória, propriedade, aceite idempotente, substituição de convite, transação e revogação de acesso.

A consulta de Homebrew reúne registros dos tipos `homebrews`, `objects` e `money`, preservando seus IDs e vínculos. `GET /api/homebrews` retorna todos esses registros do proprietário, com busca por nome nos dois formatos de identificação e paginação global por `_id`. Use `category=object` para objetos, `category=money` para tipos de dinheiro, ou `category=threat|ability|ritual|item` para as categorias tradicionais. O campo `kind` de cada resultado identifica sua rota de leitura e gravação; objetos continuam usando `/objects`, tipos de dinheiro usam `/money`, e os demais usam `/homebrews`. O controller de Homebrew delega essa consulta a `services/homebrew.service.js`; não há cópia ou migração de registros.

### Rituais

Rituais usam o CRUD de `/homebrews`, com `category: "ritual"`. O controller de homebrew reutiliza o service de registros, que valida os campos de `models/ritual.model.js` antes de gravar, preservando autenticação, propriedade e transações. Para listar somente rituais, use `GET /api/homebrews?category=ritual`.

```json
{
  "name": "Chama",
  "desc": "Descrição do ritual",
  "category": "ritual",
  "elements": ["Fogo", "Medo"],
  "area": "Esfera de 3 m",
  "circle": 2,
  "execution": "Uma ação",
  "range": "9 m",
  "effect": "Efeito do ritual",
  "resistances": "Reflexos reduz à metade",
  "baseDice": 2,
  "maxFinalDice": 6,
  "extras": {}
}
```

`circle`, `baseDice` e `maxFinalDice` são inteiros não negativos. Os dois últimos representam quantidades de dados; `maxFinalDice` deve ser maior ou igual a `baseDice`. Elementos são textos livres (até 50), sem uma lista de elementos fixa. Os novos campos são opcionais para compatibilidade: ao salvar homebrews antigos, textos iniciam vazios, elementos em `[]` e quantidades em `0`. As outras categorias de homebrew mantêm seus contratos.

Nas fichas de beings, agentes e ameaças, os mesmos detalhes são validados em `habilities.extras.dossier.rituals`. Cada entrada mantém `name` e `description`, e pode conter os novos campos. Propriedades adicionais de entradas antigas e os demais extras são preservados. Os controllers de fichas usam os mesmos contratos nas rotas PUT existentes.

### Objetos de inventário

O CRUD de `/api/objects` usa o modelo base de `models/object.model.js`. A identificação (`caractheristics`) inclui `name`, `desc`, `age` e `formation` obrigatórios e `origin`, `personality` e `history` opcionais. Os atributos (`atributes`) incluem `status`, recursos opcionais `level`, `dp`, `sanity` e `pv`, danos opcionais em `damage` (`physical`, `mental`, `ethereal`, `type`, `desc`) e benefícios obrigatórios em `benefits` (`desc`, `status`). Os campos numéricos aceitam números finitos, inclusive zero, valores negativos e frações; danos não são expressões de dados.

Os controllers de objetos e fichas reutilizam a validação dos models pelo service de registros. Entradas completas em `habilities.extras.dossier.inventory` usam os mesmos campos do objeto, mantendo `name` e `description` como identificação da entrada. Notas antigas com apenas nome e descrição e suas propriedades adicionais são preservadas. Os rituais e o inventário são validados por `models/character-extras.model.js`.

Objetos do catálogo podem ser vinculados a uma ficha por `habilities.atained-objects`. Apenas o proprietário pode criar, editar e excluir seus objetos. A API rejeita referências inexistentes, alheias ou repetidas e responde 409 ao tentar excluir um objeto ainda vinculado. Desvincular um objeto de uma ficha mantém o registro no catálogo.

### Dinheiro dos personagens

`/api/money` cadastra tipos de dinheiro com `name` obrigatório e `desc` opcional. O tipo é consultado, editado e excluído pelo CRUD existente; registros antigos continuam disponíveis para consulta, mesmo quando não possuem nome. O tipo não guarda a quantidade de um personagem.

Cada ficha mantém os IDs dos tipos em `habilities.money` e suas quantidades em `habilities["money-balances"]`, um mapa opcional de ID para número. Valores devem ser finitos, não negativos e menores ou iguais a `Number.MAX_SAFE_INTEGER`; zero e frações são aceitos. Chaves de saldo devem corresponder a tipos vinculados à ficha. Fichas antigas sem o mapa mantêm seus vínculos e não recebem quantidades presumidas.

Para definir uma quantidade, envie `PUT /api/money/{tipoId}/balance` com `{"character":"ID_DO_PERSONAGEM","kind":"agents","amount":12.5}`. `kind` aceita `beings`, `agents` ou `threats`. O controller de dinheiro delega ao service que valida a entrada e exige propriedade tanto do tipo quanto da ficha. A operação transacional altera apenas os vínculos e quantidades desse personagem, preservando os outros campos e os demais personagens. A gravação no tipo impede conflito com a exclusão simultânea. A resposta contém `_id` e `data` da ficha atualizada.

Para remover o vínculo e a quantidade, use `DELETE /api/money/{tipoId}/balance` com `{"character":"ID_DO_PERSONAGEM","kind":"agents"}`. O tipo permanece no Homebrew. Enquanto qualquer ficha o referenciar, excluir o tipo retorna 409, inclusive quando a quantidade for zero. A Personalização também pode enviar vínculos e quantidades juntos pela rota PUT da ficha, com as mesmas validações de tipos e referências.

## Modelo e regras adotadas
- Campos e grafias seguem o contrato enviado, incluindo caractheristics, atributes, habilities, dificulty e chaves com hífen. Os contratos executáveis ficam em models/, reunidos em models/index.js.
- Em personagens, `atributes` inclui `current-pv` (vida), `current-dp` (determinação), `current-shield` (armadura), `current-defense` (defesa), `current-sanity` (sanidade) e `current-ammo` (munição). Quando omitidos, os atuais recebem os respectivos máximos (`pv`, `dp`, `shield`, `defense`, `sanity`, `ammo`); valores atuais explícitos são preservados. O máximo `defense` inicia em 0 quando omitido.
- Agente e ameaça recebem fichas independentes com a estrutura integral de being. Agentes acrescentam class e rank. Ameaças acrescentam element, vd, size e species. A lista de ameaças é o catálogo cadastrado pelo usuário.
- Inventário referencia objects e money. Na campanha, users referencia agentes, enemies referencia ameaças, allies referencia beings, locals referencia locais e dates referencia eventos de calendário. Os arrays obrigatórios podem iniciar vazios. Datas usam ISO 8601 com fuso.
- O criador é o mestre da campanha. As contas participantes ficam em members. Os membros consultam a campanha, suas fichas de agentes e o histórico comum. Apenas o proprietário altera uma ficha. Um jogador rola pelo próprio agente vinculado e o mestre pode rolar por qualquer agente do grupo.
- Regra inicial de dados: 1d20 + valor da habilidade. Para ataque, use group igual a attack e key igual a fight ou acuracy. Os parâmetros de dificuldade são metadados da campanha; não alteram o dado. O histórico guarda dado, bônus, total, agente e responsável.
- O combate registra uma cópia das ameaças selecionadas para preservar os valores do encontro. Os endpoints de campanha, fichas e histórico fornecem os dados para uma futura interface de Escudo do Mestre.
- Excluir um recurso ainda vinculado retorna 409. A exclusão de uma campanha remove também seus eventos. Os limites de quantidade observados na conta de referência não foram adotados como regra universal.
- Erros de validação usam 422, credenciais inválidas 401, ação sem permissão 403, recurso ausente ou privado 404 e conflito 409.

A verificação `npm run test:session:mongodb` testa a expiração e renovação no Atlas em três coleções temporárias com prefixo `idlecheck_<UUID>_`, removidas ao concluir. Não lê nem modifica sessões reais.
