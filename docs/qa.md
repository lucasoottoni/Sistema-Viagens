# QA do Partiu

Este documento separa o que foi realmente validado do que ainda não deve ser
considerado pronto.

## Estado atual — 27/09/2026

A implementação incremental foi retomada. Não publicar, aplicar migrations
remotas nem gravar na base de produção sem autorização explícita. As mudanças
atuais são locais e ainda não passaram por uma validação final de ponta a ponta.

- Validação mais recente em 27/09: `npm run test:unit` passou **576/576**
  (36,2 s). A bateria focada dos scripts de backup/verificação passou **30/30**;
  o planejador offline de restore, **21/21**; e anexos/reservas/confiabilidade,
  **84/84**. O typecheck foi iniciado após a rodada, mas ficou 1m28 sem saída e
  em 0% de CPU, lendo `undici-types/env-http-proxy-agent.d.ts`; foi interrompido
  com Ctrl-C, sem erro de tipos confirmado. A matriz local RLS/Storage não foi
  repetida porque o daemon Docker está indisponível (`~/.docker/run/docker.sock`);
  o resultado anterior **18/18 grupos** continua como evidência histórica, não
  como validação nova desta rodada. Nenhum dado remoto foi acessado.

- Hardening local dos pacotes 0 e 1: scripts de backup agora higienizam erros e
  metadados Auth, rejeitam symlinks estáticos em payload/migrations, impedem
  sobrescrita do destino e bloqueiam `SET ROLE`/`SET SESSION AUTHORIZATION` para
  roles gerenciadas; mutations de viagem/reserva recuperam updates pós-commit
  quando o payload já está persistido. Na exclusão de reserva, erros explícitos
  do banco são propagados; após exceção de transporte, a confirmação fecha de
  forma conservadora sob RLS: tanto timeout de transporte quanto DELETE sem
  erro seguido por SELECT sem erro e sem linha são inconclusivos, sem tratar
  `data:null,error:null` como prova de exclusão. O último caso ganhou regressão
  explícita; ambos preservam a operação como pendente quando o estado é ambíguo.
  Toda a suíte unitária passou, mas ainda não houve backup/restauração real,
  build, servidor navegável, login real ou QA visual autenticado. Nenhuma
  migration, chamada de produção, GitHub Actions, commit, push ou deploy foi
  executado nesta etapa.

- Atualização de acompanhamento: o plano não define pesos nem um contador
  global de conclusão; percentuais como “60%” são estimativas, não métricas
  verificadas. O estado por pacote está registrado em
  `docs/plano-arquitetural-e-melhorias.md`. Nesta rodada, conferi localmente
  `tests/session-form-draft.test.mjs`,
  `tests/session-form-draft-password-restore.test.mjs`,
  `tests/versioned-form-draft.test.mjs` e
  `tests/versioned-form-draft-wiring.test.mjs`: **23/23** passaram. Também
  repeti `tests/maps.test.mjs` e `tests/itinerary-item-card.test.mjs`: **24/24**
  passaram, incluindo a conversão de links antigos com origem fixa para busca
  pelo destino. Em uma rodada anterior, a frente de backup reportou **16/16**
  testes sintéticos; isso
  não substitui restore operacional, ainda sem CLI de remapeamento Auth e
  reupload de Storage. Nada foi publicado nem aplicado remotamente.

- Validação incremental anterior em 27/09: após as extrações de diálogos de compras e
  roteiro, retentativas de anexos, orçamento e smoke helper, rodei
  `npm run test:unit` independentemente: **503/503** (4,1 s). As regressões
  focadas também passaram: reservas **51/51**, compras **50/50**, roteiro
  **59/59**, anexos/confiabilidade **53/53** e financeiro/dashboard **27/27**.
  `npm run typecheck` também passou em aproximadamente **1,3 s** após as
  alterações anteriores; ele será repetido depois que as frentes paralelas
  atuais terminarem. Nesta retomada, extraí o cartão de resumo por moeda para
  `features/shopping/currency-summary.tsx`; os testes focados da nova extração,
  da tela e do card de compras passaram **15/15**. O smoke test focado ainda
  será repetido após a rodada paralela. Não houve build nem login real.

- Runtime local em 27/09: Vinext/Node 25, Vinext no modo Vercel e Next 16/Node
  24 não abriram porta. O novo `npm run dev:smoke -- --json` confirmou duas
  vezes `timeout_no_listener` em 20,2 s, sem resposta HTTP e sem processo
  restante. Uma terceira tentativa, feita com o Mac conectado à tomada e a
  prevenção temporária de repouso ativa, repetiu o mesmo resultado em 20,2 s;
  a porta 3000 continuou sem listener e nenhum processo Vinext/smoke ficou
  ativo. A sondagem local confirma `SF_DATALESS` (`0x40000060`) em dois
  arquivos de dependência; o Gemini também reporta amostra de pilha bloqueada
  em `uv_fs_read` e mais de 65 mil arquivos evictados em `node_modules` no
  iCloud Drive. Um lock Vinext órfão de 22/09 (PID ausente) foi preservado por
  renomeação como `.vinext/dev/lock.json.stale-20260922-50779`; a segunda
  sondagem sem esse lock repetiu o mesmo timeout, descartando-o como causa.
  Nenhuma hidratação em massa de arquivos foi iniciada. Não houve smoke test
  visual; execução navegável aguarda uma forma segura de manter as dependências
  locais fora do estado evictado pelo iCloud. Sem dados remotos, commit, push,
  deploy ou GitHub Actions.

- Revalidação independente do pacote de anexos em 27/09, após o Gemini encerrar
  essa frente: `tests/booking-attachment-delete-retry.test.mjs` e
  `tests/reliability.test.mjs` passaram **53/53**. Cobrem retry após remoção
  parcial do Storage, metadata pendente, 404, perda de resposta, negação RLS
  silenciosa e limpeza de órfãos. Esses cenários também passaram na suíte
  completa **503/503**.

- Nesta continuação, filtros de reservas (busca sem acentos, status e período)
  e a interface de revogação de convites foram validados: **52/52** testes
  focados passaram, mais o contrato focado de composição da tela. A permissão
  visual agora falha fechada sem confirmação explícita de `owner_id`; a
  revogação permanece protegida pelo RPC owner-only e idempotente.
  `npm run test:rls` passou localmente em **18 grupos**, incluindo uma corrida
  real `Promise.all` entre aceitar e revogar: somente `accepted` com membership
  ou `revoked` sem membership foi permitido. A migration `202609230009` está
  aplicada na instância local. O typecheck integral ficou 5m38s sem saída, com
  CPU em 0% e leitura de declarações de dependências; foi interrompido com
  `SIGINT` (código 130), portanto é inconclusivo, não uma falha de tipos.
  Validação visual autenticada continua pendente. Nada foi publicado ou
  aplicado remotamente.
- Reteste incremental de confiabilidade em 23/09: `tests/trip-delete-recovery.test.mjs`
  passou **7/7**. A matriz de integração foi repetida contra o Supabase local em
  `http://127.0.0.1:54321` e passou **18/18 grupos**. Acrescentei à matriz um
  caso real de limpeza parcial: depois de remover o comprovante, mas antes de
  remover a imagem de compras, o RPC recusa finalizar e mantém o manifesto; a
  limpeza termina somente depois que o segundo objeto também foi removido.
  As migrations locais `202609230001`–`202609230009` estão aplicadas. O comando
  `supabase status --local` terminou com código 137 nesta sessão; validei que a
  stack Docker local estava saudável e executei o teste diretamente contra o
  endereço loopback, sem acesso remoto. Nenhuma migration foi aplicada agora.
- Correção de enumeração de contas na autenticação: cadastro concluído sem
  sessão e resposta conhecida de e-mail já registrado agora produzem o mesmo
  aviso informativo e a mesma opção de reenvio; erros de credencial inválida e
  e-mail não confirmado também recebem uma resposta indistinguível no login.
  A suíte focalizada de Auth/SSR e confiabilidade passou **34/34**. Isso é
  cobertura estática/lógica, não homologação do formulário interativo no
  navegador nem teste de entrega de e-mail.
- Atualização financeira posterior, ainda somente local: o cálculo de custo
  retido rejeita reembolso/total negativos; a validação da viagem rejeita
  orçamento não inteiro ou fora do limite seguro; `formatMoneyCents` e
  `centsToInputValue` preservam centavos inclusive em `Number.MAX_SAFE_INTEGER`
  sem arredondamento via reais em ponto flutuante. Testes focados de finanças,
  validação e compras: **56/56**; suíte completa após essas mudanças: **321/321**.
  A auditoria também levantou duas decisões de semântica ainda abertas
  (`12,345` ambíguo entre milhares e fração de centavo; contagem de reembolso
  igual a zero). Não alterei essas regras. Uma proposta de exibição de totais
  de compras separados por BRL/USD foi revertida antes de homologação, pois
  precisava ser apresentada para aprovação. Sem migration, commit, deploy ou
  escrita na produção.
- Atualização desta rodada: a recuperação de formulários agora detecta rascunhos
  criados sobre uma versão antiga da viagem/reserva, preserva o conteúdo antigo
  em chave separada e impede salvar até o usuário reconhecer o conflito. Foram
  adicionados o aviso acessível `VersionedDraftNotice` e testes para resolução,
  descarte seletivo e renderização segura: **14/14 focados**. A regressão de
  retry de comprovante passou **13/13**: cobre tanto a resposta perdida após o
  commit da metadata quanto o commit do objeto no Storage seguido de 503 e 409
  no retry, mantendo a mesma chave, uma metadata e um objeto sem sobrescrita.
  A exclusão recuperável agora trata um Storage 404 explícito como retry
  idempotente, mas mantém o manifesto se a verificação final no banco detectar
  arquivo remanescente; `tests/trip-delete-recovery.test.mjs` passou **7/7**.
  Exclusões de compras e de itens/cidades do roteiro agora exigem que PostgREST
  devolva o ID removido; sem erro mas sem linha não é tratado como sucesso. O
  rollback de item parcial e metadados de imagem também confere todas as linhas
  removidas. A cobertura focada anterior passou **55/55**. Nesta rodada, o
  Gemini adicionou em `tests/shopping.test.mjs` casos para falha no upload de
  nova imagem ao editar item existente: verificam limpeza no Storage, remoção
  confirmada dos metadados recém-criados, preservação do item original e erro
  explícito quando o rollback dos metadados não é confirmado. Ambos passaram na
  validação local. Também acrescentei uma regressão de upload em lote de duas
  imagens, com resposta perdida após commit da segunda, confirmando a limpeza
  de ambos os caminhos antes da remoção do item pai. A suíte completa passou
  **300/300**, com `tests/shopping.test.mjs` **21/21** e
  `tests/reliability.test.mjs` **25/25**. `git diff --check` passou nos arquivos
  rastreados de teste e documentação revisados. A auditoria do Gemini não
  encontrou outro defeito concreto nas mutações. O Mac bloqueou antes da
  confirmação final pela interface, mas as alterações do Gemini apareceram no
  workspace compartilhado e passaram nos testes locais. A transpilação sintática
  focada anterior também passou. ESLint foi tentado por cerca de 66 s, ficou
  preso ao carregar a análise de fluxo de código e foi encerrado com `SIGINT`;
  não conta como aprovação. O typecheck global permanece inconclusivo pela
  leitura travada de declarações `.d.ts`. Nenhuma alteração foi publicada ou
  aplicada remotamente.
- A bateria focada de roteiro, confiabilidade e auditoria passou **48/48**; a
  matriz local de RLS/Storage foi repetida com usuários sintéticos e passou
  **18/18 grupos**.
- O build Vercel continua inconclusivo: uma nova execução parou antes da
  primeira etapa de build; após cerca de 50 s, a amostragem mostrou o processo
  Node em leituras de arquivos/dependências (`uv_fs_read`/`pread`) e CPU ociosa.
  O processo criado para a tentativa foi interrompido; nenhum build ou servidor
  foi deixado rodando. Isso não é resultado de falha de compilação.
  Atualização desta rodada: `npm run build:vercel` chegou a imprimir os tempos
  dos hooks de plugins (7,4 s), mas depois ficou aproximadamente nove minutos
  com o processo Vite em leitura de arquivos, CPU ociosa e sem novos logs.
  `Ctrl-C` e `SIGTERM` não encerraram a tentativa; foram terminados apenas os
  PIDs exatos do build iniciado nesta sessão com `SIGKILL` e confirmados
  ausentes. Não houve
  diagnóstico de compilação, e nenhum build permanece ativo.
- Nova tentativa de iniciar `npm run dev` também não abriu a porta 3000:
  `vinext dev` permaneceu sem saída/CPU e a amostragem mostrou o Node esperando
  em `uv_fs_read`, com o descritor em
  `node_modules/vinext/dist/routing/file-matcher.js`. O processo iniciado nesta
  rodada foi interrompido pelo próprio terminal após confirmar que não havia
  listener; isso reforça o bloqueio de leitura local, sem indicar falha do
  código da aplicação. Nenhum servidor local ficou ativo.
- Nesta rodada foram adicionadas regressões de conflito otimista para edição de
  viagem e reserva: quando a versão enviada está obsoleta, a falha é propagada,
  nenhuma segunda gravação é tentada e o rascunho permanece intacto. Os testes
  focados de viagens e reservas passaram **20/20**. A correção mais recente
  distingue convites expirados/revogados e estados desconhecidos; o teste focado
  passou 9/9. Uma rodada anterior teve
  leitura estrutural do shell SSR de 45,6 s, compatível com a lentidão de I/O
  observada, mas sem provar sua causa.
  Foi acrescentado um cenário real à matriz local: duas sessões autenticadas
  editam a mesma viagem com o mesmo `updated_at`; a primeira gravação avança a
  versão, a segunda recebe `PGRST116` e o valor da primeira permanece. `npm run
  test:rls` passou **18/18 grupos** com identidades sintéticas. A integração também confirma que upload de imagem de compras sem
  metadados prévios e durante exclusão preparada é negado. Também confirma rejeição de importação de roteiro
  quando a reserva de origem pertence a outra viagem ou não é hospedagem, e
  confirma que um usuário externo não lista nem assina URLs de arquivos
  preservados no manifesto de exclusão. Foram aplicadas apenas localmente as
  migrations `202609230002` (expansão de período ao importar hospedagens),
  `202609230003` (leitura dos objetos de limpeza somente pelo dono do manifesto)
  e `202609230004` (o banco não finaliza a limpeza enquanto restar objeto nos
  buckets privados) e `202609230005` (serialização de upload de imagens de
  compras com a exclusão recuperável e exigência de metadados antes do upload).
  Foram acrescentadas e aplicadas somente localmente as migrations
  `202609230006` (RPC restrito que confirma a ausência real do objeto de um
  comprovante antes de apagar metadados/reserva) e `202609230007` (permite que
  owner/editor resolvam no Storage um anexo `pending_delete` para concluir a
  limpeza; viewer e não membro continuam sem acesso). A nova migration
  `202609230008` serializa uploads de comprovantes com a exclusão da viagem e
  rejeita objetos sem metadados pendentes. Todas foram aplicadas apenas ao
  Supabase local; nenhuma foi aplicada remotamente. O typecheck integral iniciado após este patch segue
  inconclusivo: ficou cinco minutos vivo sem diagnósticos e sem CPU observável;
  a tentativa foi encerrada. A tentativa mais recente de `npm run build:vercel`
  permaneceu por 6m40s sem CPU observável; ao interrompê-la, o processo reportou
  `ECANCELED` durante leitura de `vite.config.ts`. Em reprodução posterior,
  `npm run build:vercel` iniciou e imprimiu os tempos de plugins, mas ficou mais
  de cinco minutos sem saída e com CPU ociosa, então foi encerrado sem concluir.
  Um diagnóstico local encontrou placeholders `dataless` em `.openai/hosting.json`
  e em dependências de `node_modules`; isso é uma hipótese consistente com
  espera do provedor de arquivos, ainda sem correção nem confirmação causal.
  Buscas do Antigravity por `externalize-deps` travaram lendo `node_modules`
  por períodos superiores a 19 minutos com CPU zerada. O coordenador encerrou
  apenas o subprocesso da busca mais recente, preservando o Antigravity. Naquela
  rodada, a tarefa Gemini de revisão somente-leitura da migration `202609230008`
  ultrapassou o escopo; depois foi encerrada e concluída sem achados concretos.
  O Mac bloqueou uma tentativa de controle, por isso o próximo prompt só deve
  ser considerado enviado quando aparecer no log da conversa.
  Nenhum build está ativo.
  Nesta rodada, uma tentativa de `npm run typecheck` permaneceu 8m48 sem
  diagnóstico, com CPU em 0,3%; `lsof` ainda mostrava leitura em declarações
  `.d.ts` do Next. A tentativa foi encerrada com `SIGINT` somente no processo
  `tsc` (código 130), sem erro de tipos confirmado. Isso é inconclusivo, não uma
  falha funcional nem aprovação. O build pós-alterações e o smoke test local
  continuam pendentes; não publicar. A tarefa Gemini atual ainda não produziu
  diagnóstico confirmado do build.
- A limpeza de arquivos após exclusão recuperável agora tem ação explícita para
  tentar novamente na sessão atual. Ela usa apenas o manifesto persistente e
  não reinicia a exclusão da viagem; fica desabilitada na visualização local
  somente-leitura. Os avisos não prometem uma tentativa automática inexistente.
  SSR/integração do aviso, retry e fluxo de exclusão passaram **20/20**; a suíte
  completa passou **277/277** nesta rodada. A matriz RLS/Storage local passou
  **17/17 grupos** nesta rodada. Typecheck e build ainda não foram repetidos após esse ajuste;
  permanecem pendentes pelo bloqueio anterior de I/O em dependências.
- O ensaio `npm run test:backup:local` concluiu nesta rodada: restaurou banco,
  migrations, perfis e vínculos de colaboração, convite pendente, reservas e
  comprovante com checksum em uma segunda stack Supabase local descartável;
  conferiu as permissões RLS e o acesso esperado dos papéis após o restore.
  Após a limpeza, a origem foi verificada com **0** usuários, **0** viagens e
  **0** objetos em Storage, sem stack ou artefato temporário remanescente. As
  tentativas anteriores inconclusivas foram superadas por este resultado.
  `npm run typecheck` com Node 25 e `tsc`
  executado pelo Node 24 empacotado também ficaram sem diagnósticos; amostragem
  identificou leitura bloqueada em arquivo de `node_modules/@types/node`, e a
  tentativa com Node 24 foi encerrada. A nova tentativa com
  `UV_THREADPOOL_SIZE=32 npm run typecheck` percorreu declarações de tipos por
  10 minutos sem emitir diagnóstico, então foi interrompida; continua
  inconclusiva, não é aprovação nem erro de tipos. Uma tentativa de subir `vinext dev` em
  `127.0.0.1:3000` também foi interrompida após bloqueio de leitura em
  dependências, primeiro com Node 25 e depois com Node 24; a porta não chegou a
  abrir. A configuração local aponta para o Supabase hospedado, mas o modo
  `development` bloqueia gravações; nenhuma mutação foi enviada. Build e servidor
  local continuam sem validação.
- `explainAppError` agora orienta, no conflito otimista `PGRST116`, que o
  salvamento não foi confirmado e que o viajante preserve o rascunho,
  recarregue/compare antes de tentar de novo. `node --test
  tests/validation.test.mjs` passou **16/16**, repetido localmente; a suíte
  completa de **277/277** agora também inclui esse caso.
- O verificador do backup valida caminhos do manifesto contra absoluto,
  traversal, campos vazios/inválidos e rejeita symlinks/hardlinks e demais tipos
  TAR não suportados antes da extração temporária. As regressões cobrem cada
  campo de caminho, um backup válido e um arquivo com symlink; `node --test
  tests/backup-tool.test.mjs tests/validation.test.mjs` passou **27/27**.
- Nesta rodada, a tela principal deixou de fazer coerções `as unknown as` para
  linhas de viagens, compras e convites: cada adaptador de dados agora declara
  um contrato `SupabaseReadResult<Row>` na fronteira da feature, mantendo a
  flexibilidade dos `select`s dinâmicos para schemas hospedados antigos. Os
  testes focados de viagens, convites e compras passaram **15/15** e
  `git diff --check` passou nos arquivos alterados. Uma nova tentativa de
  `npm run typecheck` ficou sem CPU/diagnósticos por 39 segundos e foi
  interrompida; segue inconclusiva. A suíte completa e o build não foram
  repetidos nesta fatia.
- A senha agora é omitida também ao restaurar rascunhos antigos, independente
  do nome do campo; o teste de regressão está incluído na suíte completa.
- O teste de importação de hospedagens agora cobre a ampliação das datas de uma
  cidade já existente, além de várias acomodações independentes.

- Registro anterior (22/09): `node --test --test-reporter=tap
  --test-isolation=none --test-concurrency=1 tests/*.test.mjs` passou
  **231/231 testes** (código 0; nenhum cancelado ou ignorado). As fatias SSR
  passaram localmente: agenda diária 4/4, diálogo de exclusão 8/8, telas de
  autenticação 7/7, formulário de convite 9/9, painel de convites 8/8 e
  importação de hospedagens 8/8. Os testes focados
  de escopo/cancelamento e adaptadores passaram **26/26**.
  `tests/session-form-draft.test.mjs` passou **5/5** cobrindo sobrevivência a
  reload, isolamento por usuário/entidade, expiração, limpeza e exclusão de
  senhas/tokens/arquivos dos rascunhos, inclusive a restauração segura de
  rascunhos legados. O formulário de compras avisa que fotos escolhidas não
  sobrevivem ao rascunho; o teste de regressão confirma a mensagem (**1/1**).
  `tests/reliability.test.mjs` passou **22/22**; dois casos recém-adicionados
  confirmam recuperação idempotente após rejeição da Promise pós-commit e
  preservação da falha original quando a consulta de recuperação não encontra
  uma gravação confirmada.
  `tests/collaboration-data.test.mjs` passou **6/6** localmente com cliente
  Supabase falso, sem tráfego de rede, cobrindo consulta, RPC, erros e abort.
  `SUPABASE_TELEMETRY_DISABLED=1 npm run test:rls` passou **14 grupos** na stack
  local, com identidades sintéticas; a cobertura inclui role `anon` sem acesso
  às tabelas privadas, RPCs de colaboração nem download de comprovante privado.
  Também confirma download de imagem de compras por membro autorizado e nega
  o acesso a anônimo e usuário externo.
  `tests/itinerary-item-card.test.mjs` passou **4/4**, validando ícones
  semânticos por categoria, localização e links seguros, check-in/check-out
  como eventos separados e ações conforme permissão.
  `git diff --check` passou após essa alteração. Após a mudança TypeScript em
  `lib/session-form-draft.ts`, `npm run typecheck` foi interrompido após mais de
  seis minutos sem CPU ou diagnósticos; o resultado integral é inconclusivo. As
  checagens focadas de `lib/session-form-draft.ts` e
  `lib/idempotent-mutation.ts` passaram sem diagnósticos.
- A recarga após salvar viagem/reserva agora busca somente as viagens afetadas;
  convites são atualizados isoladamente, exceto ao aceitar um convite, quando
  a viagem recém-compartilhada requer carregamento completo. O merge preserva
  no estado os dados de outras viagens. Os testes da camada de escopo e do
  adaptador Supabase passaram dentro da suíte completa.
- `npm run build:vercel` após as mudanças de cancelamento terminou com código 0
  (cliente, SSR e Nitro/Vercel; configuração v3 com três rotas). Permaneceu com
  avisos informativos `INEFFECTIVE_DYNAMIC_IMPORT` do Vinext. O artefato foi
  servido localmente em `127.0.0.1:4175`; `GET /` respondeu 200, com HTML e o
  shell de autenticação esperado. O servidor foi encerrado após o smoke test;
  não foi realizado login nem escrita em serviço remoto.
- A última execução de `npm run build:vercel` que terminou com código 0 gerou
  `.vercel/output/config.json` Vercel v3 com três rotas. O handler Nitro gerado
  respondeu diretamente a `GET /` com HTTP 200, HTML de 10.851 bytes e o shell
  `auth-loading` esperado. `vite preview` não abriu sua porta após cinco minutos
  bloqueado ao ler `vite.config.ts`; foi encerrado e o smoke usou o handler
  gerado. Essa aprovação antecede as alterações mais recentes. A tentativa de
  build mais recente ficou bloqueada lendo `vite.config.ts` por cerca de 15
  minutos e foi interrompida; terminou com `ECANCELED`, portanto não é sucesso
  nem evidência de defeito do produto. Permanecem avisos informativos
  `INEFFECTIVE_DYNAMIC_IMPORT` do Vinext.
- O Antigravity/Gemini criou `tests/confirm-delete-trip-dialog.test.mjs`; o
  teste focado foi repetido localmente e passou 8/8. Uma segunda tarefa SSR de
  autenticação (`tests/auth-screens-view.test.mjs`) também foi criada e
  repetida localmente: 7/7. O teste novo de restauração de rascunhos legados
  passou 5/5 no total do arquivo. O typecheck integral mais recente foi
  interrompido após seis minutos sem CPU/diagnósticos; a checagem focada
  `tsc ... lib/session-form-draft.ts` passou sem diagnósticos. O ESLint
  direcionado aos arquivos alterados também ficou sem CPU/saída por mais de um
  minuto e foi interrompido; resultado inconclusivo, não uma aprovação.

- Nesta rodada, `node --test --test-isolation=none --test-concurrency=1`
  passou 28/28 nos testes de backup, navegação, leitura somente-leitura,
  compatibilidade de dados de viagem e validação. O typecheck direcionado dos
  módulos de compras e dashboard reportou zero diagnósticos, e
  `git diff --check` terminou limpo nos arquivos de roteiro, compras, dashboard
  e respectivos testes. Isso não substitui o typecheck/build integral; a
  bateria local de roteiro e compras passou 23/23. A
  extração de anexos de reserva concluiu depois, com 32/32 testes reportados
  pelo Antigravity/Gemini, e também foi coberta pela suíte local completa
  134/134 registrada abaixo.
  A checagem TypeScript semântica isolada desse módulo não produziu resultado
  após mais de três minutos e foi interrompida; a transpilação de sintaxe dos
  componentes de anexos e exclusão passou, mas isso não substitui typecheck.
- O diálogo `ConfirmDeleteTripDialog` foi extraído para
  `features/trips/confirm-delete-dialog.tsx`; a confirmação de exclusão, o
  foco/tecla Escape e os estados continuam fornecidos pela tela principal. A
  revisão encontrou que o botão X permanecia habilitado durante uma exclusão;
  ele agora é desabilitado enquanto `busy`, com asserção estrutural. O Gemini
  reportou 11/11 em `tests/rendered-html.test.mjs` e `tests/trips.test.mjs`.
  A suíte local completa passou 134/134, cobrindo a integração das extrações,
  os anexos e a asserção do botão X. A correção estrutural identificada na
  primeira execução foi atualizada e passou na suíte final.
- O formulário de importação de hospedagens do roteiro foi extraído para
  `features/itinerary/import-form.tsx`; `app/itinerary.tsx` continua dona dos
  dados de rascunho e submissão e fornece estado/callbacks estreitos ao
  componente. `node --test tests/itinerary.test.mjs` passou 12/12 e
  `git diff --check` e transpilação de sintaxe passaram. O typecheck direcionado
  foi cancelado após mais de três minutos sem saída; portanto permanece
  inconclusivo e não conta como validação aprovada. A suíte completa local
  passou 134/134 após atualizar a asserção estrutural que ainda esperava o
  markup no arquivo antigo.
- O formulário de compartilhamento de viagem foi extraído para
  `features/collaboration/invite-form.tsx`, mantendo em `app/page.tsx` o
  rascunho, a submissão e o controle do diálogo. O componente recebe viagens,
  estado e callbacks explícitos; permissões de visualização/edição e o aviso de
  aceite continuam intactos. As verificações focadas de convite/listagem
  passaram 12/12. `tests/trip-dashboard-view.test.mjs` renderiza o Dashboard
  com o modelo financeiro real e confirma custo líquido, pagamentos, milhas,
  custo desconhecido e reembolso pendente (1/1). `tests/booking-row-view.test.mjs`
  também cobre o SSR de `ReservationRow` (9/9). O Gemini acrescentou
  `tests/bookings-view.test.mjs` (8/8), que foi executado novamente localmente;
  naquela etapa a suíte completa passou 159/159. Depois, o teste do cartão de
  compras foi adicionado ao worktree e a suíte passou 167/167, conforme a
  revalidação atual no topo deste documento.
  Após a extração, `npm run typecheck` ficou sem saída por quase quatro minutos,
  com CPU praticamente zerada, e foi interrompido; o resultado é inconclusivo.
  A transpilação de sintaxe isolada de `app/page.tsx` e
  `features/collaboration/invite-form.tsx` passou, mas não substitui o
  typecheck semântico. A verificação semântica isolada de
  `InviteForm` reportou zero erros; incluir `app/page.tsx` fez o processo
  estacionar durante a leitura de declarações do SDK Supabase e também foi
  interrompido sem resultado. O ESLint direcionado aos dois arquivos novos
  também permaneceu sem CPU/saída por mais de um minuto, preso na leitura de
  `eslint/lib/languages/js/source-code/source-code.js`; foi interrompido e não
  conta como aprovação de lint.
- A execução longa anterior de `npm run build:vercel` concluiu com sucesso
  (cliente: 1.773 módulos; SSR: 160; Nitro: 137), porém antecede as alterações
  recentes e não as valida. A tentativa atual foi interrompida por
  `ECANCELED`; não declarar build atual aprovado. A suíte completa de 215 testes
  passou depois, mas isso não substitui um build limpo.

- Para investigar por que a viagem de produção não aparecia no ambiente local,
  uma consulta de schema sem linhas retornadas identificou que o banco
  hospedado ainda não tem `booking_attachments.lifecycle_status` (as migrations
  novas também não foram aplicadas remotamente). `features/trips/data.ts` agora
  tenta novamente sem colunas opcionais apenas quando o erro identifica a
  coluna ausente; o modelo trata os campos antigos com defaults compatíveis.
- Como o ambiente local usa um Supabase hospedado, foi criado
  `lib/supabase-read-only.ts`: a aplicação local permite leituras, autenticação
  e geração de URL assinada para leitura, mas bloqueia gravações Postgres/RPC e
  alterações no Storage. A interface mostra aviso e desabilita ações de
  alteração. O objetivo é permitir conferir os próprios dados sem gravar
  acidentalmente na produção.
- Os seis testes focados de compatibilidade e bloqueio de escrita passaram; a
  execução completa mais recente de `node --test tests/*.test.mjs` passou
  126/126. A projeção do modelo/dashboard e os filtros por viagem, categoria e
  pagamento passaram nos seis testes de `tests/booking-model.test.mjs`; o teste
  estrutural que liga a tela ao modelo e `git diff --check` também passaram. A
  fatia de agenda diária e o limite global das chamadas ao Supabase haviam
  passado em conjunto (30/30). O typecheck runtime atual continua sem resultado
  terminal; o typecheck de ferramentas foi interrompido porque era anterior à
  alteração e precisa ser refeito. Uma execução de build mais antiga segue
  aberta, sem resultado e sem comprovar a alteração atual.
- Com assistência do Antigravity/Gemini 3.8 Flash High, `ReservationRow` e o
  ícone de categoria foram extraídos para `features/bookings/row.tsx`; `BookingsView`
  e sua apresentação de filtros/lista foram movidos para
  `features/bookings/view.tsx`. A tela segue como fonte única dos componentes
  de comprovante, passados à linha por render prop. Os testes focados de reservas
  e renderização passaram 21/21.
- Em paralelo, o cartão de atividade e seu mapa de ícones foram extraídos de
  `app/itinerary.tsx` para `features/itinerary/item-card.tsx`, preservando as
  chamadas da agenda por props. `node --test tests/itinerary.test.mjs` passou
  12/12. Em seguida, a suíte completa local passou 125/125 e os diffs dos
  arquivos editados ficaram limpos. `npm run typecheck` foi tentado antes das
  duas extrações desta rodada, permaneceu sem saída por mais de dois minutos e
  foi interrompido; tipagem e build destas alterações ainda não foram validados.
- O cartão de compras, a visualização de imagens privadas e as opções de compra
  foram extraídos para `features/shopping/item-card.tsx`; os formulários e
  rascunhos continuam em `app/shopping.tsx`. `node --test tests/shopping.test.mjs`
  passou 11/11, e a verificação conjunta com `tests/reliability.test.mjs` passou
  29/29. A checagem TypeScript isolada do novo cartão retornou 0 diagnósticos;
  a checagem do módulo `app/shopping.tsx` junto ao cartão ficou sem saída por
  60 segundos e foi interrompida, então isso não valida o typecheck completo.
- Com assistência do Antigravity/Gemini 3.8 Flash High, o Dashboard foi extraído
  para `features/trips/dashboard.tsx`; `app/page.tsx` continua responsável pela
  orquestração e fornece o cartão canônico de comprovante por render prop. Os
  testes focados do Dashboard, viagens, reservas e renderização passaram 27/27.
  A extração deixou três testes estruturais apontando para a antiga composição;
  após atualizá-los para verificar as novas fronteiras, os testes focados de
  renderização e segurança passaram 16/16 e a suíte completa passou 126/126.
  `git diff --check` nos arquivos alterados do shell/testes terminou limpo.
- O `typecheck` runtime e o `typecheck:tools` foram tentados novamente, mas
  ficaram sem saída e foram interrompidos após mais de 60 segundos. A checagem
  isolada do Dashboard também não chegou a um resultado terminal; o typecheck
  completo e o build após estas extrações permanecem pendentes.
- Nesta retomada, `node --test tests/*.test.mjs` passou 126/126. Uma nova
  tentativa de `npm run build:vercel` permaneceu sem saída por cerca de dois
  minutos e foi interrompida; isso é inconclusivo, não uma aprovação nem uma
  falha de compilação. Não há build em execução agora, então o build local após
  as extrações continua pendente.
- A geração de URL assinada para comprovantes foi movida para
  `features/bookings/data.ts`; `mutations.ts` fica responsável pelas gravações.
  A tela solicita miniaturas por esse adaptador e preserva URLs curtas para
  visualizar/baixar. Os 16 testes focados de modelo, mutações e anexos, além do
  teste focado de segurança do ciclo do anexo, passaram após a mudança; a suíte
  completa acima confirma 125/125 na mesma versão.
- Em validação anterior à extração do modelo do dashboard registrada acima, o
  typecheck foi separado entre runtime e arquivos de configuração/build.
  Depois da migration financeira, `npm run build:vercel` concluiu novamente com
  preset Nitro/Vercel e gerou `.vercel/output/config.json` (versão 3, três
  rotas). Permanecem apenas os avisos informativos
  `INEFFECTIVE_DYNAMIC_IMPORT` do Vinext, sem falha de build. A lentidão da
  primeira execução vem do provider de arquivos local; não é erro do artefato.
- A camada financeira agora usa o mesmo agregador no dashboard, no painel de
  reservas e no resumo de viagem: reembolsos conhecidos reduzem o custo líquido;
  cancelamentos sem valor de reembolso ficam fora do total e exibem a exposição
  pelo custo original conhecido; custos desconhecidos aparecem em contagens e
  não viram zero. Desembolso e reembolso são exibidos como fluxos históricos,
  orçamento compara centavos e mostra saldo/excesso, e valores do painel usam
  duas casas decimais. Prazos e pendências operacionais de reservas canceladas
  não aparecem como ações futuras. Os 10 testes financeiros passaram; não foi
  necessária migration.
- Após esta fatia, a suíte completa `node --test tests/*.test.mjs` passou
  119/119, `npm run typecheck` passou e `npm run build:vercel` passou para o
  preset Vercel. O build manteve apenas avisos informativos
  `INEFFECTIVE_DYNAMIC_IMPORT`. Não foi rodada nova matriz RLS nesta fatia,
  pois ela não altera autorização ou schema.
- A agenda diária agora possui filtros por categoria e data, ordenação por
  horário (mais cedo/mais tarde) e estado controlado pela tela principal. Os
  parâmetros `agenda-category`, `agenda-date` e `agenda-order` são preservados
  na URL junto de `agenda=days`, sem alterar as regras de autorização. A regra
  pura de filtragem/ordenação e o teste estrutural dos controles foram cobertos;
  a suíte completa continuou passando 116/116.
- A migration local `202609220001_itinerary_planning_metadata.sql` acrescenta
  duração estimada, deslocamento anterior e prioridade à atividade do roteiro,
  com limites no banco. A agenda mostra esses metadados e avisa sobre
  sobreposição ou tempo insuficiente de deslocamento quando há horários e
  estimativas suficientes. A leitura e gravação recuam para o schema legado se
  as colunas opcionais ainda não existirem; a migration não foi aplicada fora
  da stack local.
- A migration local `202609220002_itinerary_location_provenance.sql` acrescenta
  a precisão (`exact`, `approximate` ou `unverified`) e a fonte da localização
  de cada atividade. A tela exibe essa confiança e exige um link de mapa antes
  de permitir marcar o ponto como verificado. A leitura e a gravação têm
  fallback por camadas para schemas que ainda não possuem as colunas; a
  migration não foi aplicada fora da stack local.
- A migration local `202609220003_exact_location_requires_map.sql` adiciona a
  garantia no banco de que uma localização marcada como exata tenha um link de
  mapa não vazio. Ela é aditiva e ainda não foi aplicada remotamente.
- A migration local `202609220004_booking_payment_and_refunds.sql` separa o
  ciclo operacional da reserva do status financeiro (`unknown`, `pending`,
  `paid`) e acrescenta `refunded_amount_cents`, sem alterar o custo original.
  O dashboard e a lista usam o status financeiro; cancelamento não é tratado
  como reembolso. O cliente recua para schemas antigos que ainda não possuem
  as colunas e a validação recusa reembolso acima do custo equivalente. A
  migration foi aplicada somente no Supabase local.
- A migration local `202609220005_booking_disbursement.sql` acrescenta o
  desembolso efetivo opcional em centavos. O formulário e o dashboard o exibem
  separadamente do custo equivalente; valores históricos não são inferidos.
  A leitura e a gravação recuam para schemas legados sem a coluna. Ela foi
  aplicada somente no Supabase local.
- A migration local `202609220006_booking_unknown_cost.sql` permite marcar o
  custo como `unknown` sem preencher valores artificiais. A reserva continua
  listada, mas é excluída dos totais conhecidos e mostra “Valor não informado”;
  custos conhecidos continuam protegidos pela constraint original. A migration
  foi aplicada somente no Supabase local.
- Reservas agora preservam fornecedor, código de confirmação, política de
  cancelamento e observações no rascunho e no banco. A lista exibe esses dados
  sem exigir a abertura do PDF; a leitura e a gravação recuam juntas se as
  colunas ainda não estiverem no schema hospedado.
- Uma execução anterior de `npm run lint` passou após eliminar atualizações de
  estado síncronas em efeitos de inicialização e remover um tipo de banco não
  usado. Nesta retomada, porém, o import de `eslint-config-next/core-web-vitals`
  fica preso no provider de arquivos local antes de produzir resultado; os
  processos foram interrompidos e não foi feita uma nova afirmação de lint.
  O build Vercel anterior concluiu com os avisos informativos de importação
  dinâmica; uma nova execução do lint continuou bloqueada no mesmo provider e
  foi interrompida, portanto não há nova afirmação de lint nesta rodada.
- Com a stack local reiniciada após a reconstrução das dependências,
  `SUPABASE_TELEMETRY_DISABLED=1 npm run test:rls` passou novamente os 12
  grupos; `npm run test:backup:local` concluiu o restore em uma segunda stack,
  conferiu os cinco papéis, o checksum do anexo e limpou as fixtures; e
  `supabase db lint --local --schema public` terminou sem erros. Nada disso
  acessou o projeto hospedado.
- `tsconfig.json` cobre o runtime da aplicação e passou no typecheck após a
  migration financeira. `tsconfig.tools.json` cobre Vite, worker, banco e
  exemplos; sua última validação bem-sucedida permanece registrada na rodada
  anterior, pois a execução atual ficou presa no provider de arquivos.
- A navegação agora também preserva `agenda=days`, `agenda-category`,
  `agenda-date` e `agenda-order` na URL, e o roteiro oferece uma agenda diária
  unificada entre cidades com filtros e ordenação, mantendo a visão por cidade.
  Próximos passos: entrar no preview/local com a conta do usuário para
  confirmar que a viagem real aparece e completar a homologação autenticada
  em desktop/mobile. A confirmação de viagem visível ainda não foi feita pelo
  usuário; não considerar o problema fechado até isso ocorrer.
- A tentativa de conferência visual autenticada desta fatia não foi concluída:
  `npm run dev` e o preview Vite não disponibilizaram `localhost:3000` durante
  a janela de verificação, e a conexão local foi recusada. Testes de lógica,
  typecheck e build passaram, mas falta abrir a tela em uma sessão local para
  validar visualmente o painel financeiro e seus estados.
- Não houve alteração de dados remotos, migration remota, deploy ou execução
  do GitHub Actions neste ciclo.

## Navegação endereçável — retomada local

- `lib/navigation.ts` agora lê e serializa a visão, a viagem selecionada e o
  modo/filtros da agenda em `?view=`, `?trip=`, `?agenda=days`,
  `?agenda-category=`, `?agenda-date=` e `?agenda-order=desc`. Parâmetros não
  relacionados, como `recovery=1`, e o fragmento da URL são preservados.
- A aplicação sincroniza navegação, recarga e `popstate` (voltar/avançar) sem
  usar os parâmetros para autorizar dados. Um ID inexistente é corrigido pela
  seleção normal da primeira viagem disponível.
- A tela de roteiro mantém a visão anterior por cidade e acrescenta uma agenda
  diária cronológica, com a cidade-base identificada em cada atividade. Ideias
  sem data ficam separadas; hospedagens aparecem nos eventos de check-in e
  check-out, sem transformar checkout em uma segunda hospedagem. A agenda pode
  ser filtrada por categoria/data e ordenada nos dois sentidos sem perder o
  contexto ao recarregar a tela.
- `node --test tests/navigation.test.mjs` passou 3/3; o teste de roteiro passou
  10/10. O teste de renderização do shell também passou 5/5 após a alteração.
- `components/app-error-boundary.tsx` agora envolve o shell no layout e exibe
  uma recuperação amigável quando uma falha de renderização não tratada chega
  à interface, sem enviar stack trace ou dados da sessão para terceiros.
- A renderização do shell continuou passando após a adição do limite de erro.
- Os tipos de linhas brutas de viagens/reservas, convites e compras foram
  extraídos para `features/trips/data.ts`, `features/collaboration/data.ts` e
  `features/shopping/data.ts`; os testes de cada adapter continuam passando.
- A migration aditiva `202609210002_atomic_lodging_import.sql` acrescenta a
  operação transacional `import_lodging_items`: valida viagem/editora,
  serializa importações concorrentes, mantém várias hospedagens na mesma
  cidade como itens independentes e é idempotente por reserva de origem. A
  aplicação tenta essa RPC e recua para o fluxo compatível quando a função não
  existe no schema hospedado. A migration ainda não foi aplicada remotamente;
  no ambiente local, as migrations `202609210002` a `202609210005`,
  `202609220001_itinerary_planning_metadata.sql`,
  `202609220002_itinerary_location_provenance.sql` e
  `202609220003_exact_location_requires_map.sql` e
  `202609220004_booking_payment_and_refunds.sql` e
  `202609220005_booking_disbursement.sql` e
  `202609220006_booking_unknown_cost.sql` foram aplicadas, o lint do
  schema passou e a matriz RLS/backup foi repetida com sucesso após essas
  migrations.
- Ainda falta validar esse fluxo visualmente autenticado em desktop/mobile e
  confirmar a viagem real em local; a mudança não foi publicada.

## Revalidação de confiabilidade e isolamento — 21/09/2026

- Naquela rodada, `node --test tests/*.test.mjs` passou 85/85 após extrair o
  bootstrap da sessão para a feature de Auth. A execução mais recente registrada
  (acima) passou 91/91.
- As telas de login/cadastro e recuperação de senha foram extraídas para
  `features/auth/screens.tsx`; o logotipo compartilhado está em
  `components/brand-mark.tsx`. `app/page.tsx` mantém a composição e o estado de
  sessão, e o teste estrutural confirma que as telas e os caminhos de Auth
  continuam conectados.
- `features/auth/session.ts` agora registra o único listener de Auth e coordena
  a consulta inicial da sessão. Eventos do SDK prevalecem sobre uma resposta ou
  falha tardia de `getSession`, `TOKEN_REFRESHED` atualiza a sessão sem recarregar
  dados, e cleanup cancela callbacks após desmontagem. Testes cobrem evento
  inicial, refresh, recuperação de senha, bootstrap alternativo, falha e
  unsubscribe; a composição da aplicação mantém as ações de limpar e carregar
  dados específicos do usuário.
- Envio, aceite e recusa de convites agora passam por
  `features/collaboration/mutations.ts`; a tela principal não chama diretamente
  os RPCs. Testes verificam os nomes/argumentos das funções protegidas e a
  propagação de erros de convite expirado. As funções e políticas no banco não
  foram alteradas nesta extração.
- A lista de convites e o modelo usado por ela foram extraídos para
  `features/collaboration/view.tsx`; a tela principal fornece callbacks estreitos
  para convidar, aceitar e recusar. Um teste mantém ações e rótulos acessíveis
  ligados à feature após a separação.
- A listagem de viagens foi extraída para `features/trips/view.tsx`, com os
  tipos de leitura/edição em `features/trips/model.ts`. A interface recebe
  callbacks específicos para criar, editar, abrir e pedir confirmação de
  exclusão; filtros, navegação por teclado, ações condicionadas ao papel e
  estado visual permanecem cobertos por testes estruturais. Nenhum fluxo de
  escrita ou regra de negócio foi alterado nesta extração.
- `npm run typecheck`: passou após esta alteração seletiva.
- `git -c core.fsmonitor=false diff --check`: passou.
- Consultas de leitura de viagens/reservas, roteiro, compras/imagens e convites
  agora ficam em módulos de suas funcionalidades. Testes com cliente Supabase
  simulado cobrem filtro por viagem, ordenação, fallback de schema antigo e
  geração de URLs temporárias, sem chamadas externas. Persistência e remoção
  simples de cidades/atividades também foram extraídas para
  `features/itinerary/mutations.ts`, preservando o filtro otimista por
  `updated_at` e normalização de campos opcionais. A UI só troca a mensagem por
  sucesso quando a recarga termina corretamente; se falhar, conserva o aviso de
  leitura sem sugerir que a lista atualizou.
- A importação de hospedagens também foi extraída para
  `importLodgingItems`, com fallback compatível para schemas antigos. A nova
  RPC transacional valida o editor, serializa a viagem, evita duplicidade por
  reserva de origem e permite várias hospedagens como itens independentes na
  mesma cidade. A matriz local exercita owner/editor/viewer/externo e repetição
  da importação.
- O caso de uso de itens de compras e imagens foi movido para
  `features/shopping/mutations.ts`, incluindo a criação de listas. Testes
  simulados verificam compressão antes
  de gravar, upload antes dos metadados, rollback do Storage antes do item
  parcial e a regra de não excluir o registro quando a limpeza do arquivo falha.
  A gravação/edição de uma opção de compra e a troca da opção preferida foram
  extraídas para a mesma fronteira. A migration aditiva
  `202609210001_atomic_shopping_source_save.sql` faz a troca em uma única
  transação, serializa edições por item e mantém a política de editor no banco;
  a confirmação de compra e a exclusão de opções também detectam atualizações
  obsoletas em vez de exibir falso sucesso.
- Persistência de reservas e ciclo dos comprovantes agora ficam em
  `features/bookings/mutations.ts`, separados da composição da tela. Testes com
  cliente Supabase simulado cobrem recuperação idempotente após resposta
  perdida, edição com versão capturada, ordem metadado → upload → estado
  `ready`, upload pendente recuperável, remoção com estado `pending_delete`,
  preservação da reserva se a limpeza do Storage falhar e URLs assinadas de
  curta duração. Nenhum teste toca em conta ou endpoint remoto.
- Persistência de viagens também foi extraída para
  `features/trips/mutations.ts`; as verificações de permissão e conflitos com
  datas de reservas/roteiro permanecem na camada de aplicação. Testes simulam
  resposta perdida após commit, conflito por reutilização de chave com outro
  conteúdo e edição otimista condicionada ao `updated_at`. A exclusão de viagem
  também ficou nessa fronteira: deduplica caminhos, remove os dois buckets
  privados antes do cascade, aborta a exclusão do banco se a limpeza falhar e
  detecta alvo obsoleto.
- O recarregamento após mutação agora pode ser limitado a `itinerary` ou
  `shopping` e às viagens afetadas. A mesclagem substitui somente os registros
  dessas viagens e preserva os dados já carregados das demais. Salvar uma
  atividade do roteiro não consulta reservas/anexos, compras/imagens ou
  convites; o carregamento completo continua reservado à inicialização e às
  mutações que realmente afetam esses domínios. Cada área também possui uma
  sequência de requisição independente: a atualização do roteiro não invalida
  uma atualização simultânea de compras; uma recarga completa invalida leituras
  anteriores dos recursos. Política, sequência e mesclagem estão em
  `lib/trip-data-scope.ts` e têm cobertura unitária.
- `SUPABASE_TELEMETRY_DISABLED=1 npm run test:rls`: 12 grupos passaram no
  Supabase local, com contas e dados sintéticos. A matriz agora cobre falha
  antes do commit, resposta perdida após commit para reserva e metadados,
  repetição idempotente, upload confirmado com resposta perdida, retry de
  exclusão após falha de Storage, rejeição de edição com versão obsoleta e
  troca concorrente de opção preferida de compras com owner/editor, recusa de
  viewer/externo e rollback integral quando o ID da opção não existe. Também
  valida leitura e CRUD de etapas/atividades do roteiro para owner/editor e
  nega gravações por viewer, usuário externo e convite pendente. Também valida
  a importação atômica de hospedagens, idempotência, múltiplos itens na mesma
  cidade e autorização da RPC.
  O script limpou os fixtures ao concluir; nenhuma migration foi aplicada fora
  da stack local.
- As migrations `202609210001_atomic_shopping_source_save.sql`,
  `202609210002_atomic_lodging_import.sql`,
  `202609210003_fix_atomic_lodging_import.sql`,
  `202609210004_fix_atomic_lodging_import_city_fields.sql` e
  `202609210005_itinerary_delete_cascade_fix.sql`,
  `202609220001_itinerary_planning_metadata.sql`,
  `202609220002_itinerary_location_provenance.sql` e
  `202609220003_exact_location_requires_map.sql` foram aplicadas somente no
  Supabase local para essa matriz; o lint final não encontrou erros. Não houve
  reset do banco nem aplicação remota.
- O mesmo helper idempotente é usado na criação de viagens, reservas e
  metadados de anexos. Uma resposta perdida é recuperada por consulta do ID de
  solicitação; se o ID tiver sido reutilizado com conteúdo diferente, a UI
  recebe conflito explícito em vez de sucesso enganoso.
- `node --check tests/integration/rls.mjs` passou.
- `SUPABASE_TELEMETRY_DISABLED=1 npm run test:backup:local` passou novamente com
  cinco contas sintéticas, duas reservas, membros editor/viewer, externo e
  convite pendente; o preflight confirmou a origem sem dados antes de criar
  fixtures. Foi repetido após a nova migration e concluiu restore e limpeza das
  fixtures, além de descartar a stack temporária de destino. A repetição após
  as migrations da importação de hospedagens e da correção de cascata também
  concluiu com sucesso; a origem terminou sem viagens nem usuários.
- A execução anterior de `npm run build:vercel` passou após as extrações de Auth, colaboração e das
  telas/modelos de viagem; a compilação usou apenas URL e chave anônima
  temporárias do Supabase local. O `.vercel/output/config.json` foi parseado e
  contém três rotas. Persistem avisos Vinext
  `INEFFECTIVE_DYNAMIC_IMPORT`, registrados para revisão separada; não houve
  mudança de runtime para suprimi-los.
- `eslint --version` responde com 9.39.4, mas `npm run lint` e ESLint direto
  ficam presos ao carregar a configuração. Com `DEBUG=eslint:*`, a interrupção
  ocorre durante o import do `eslint.config.mjs`; a importação isolada de
  `eslint-config-next/core-web-vitals` também para ao carregar
  `eslint-plugin-react`. Os processos foram interrompidos sem resultado de
  lint. A configuração não foi enfraquecida para contornar isso.
- O preview validado na rodada anterior abriu em `127.0.0.1:4174` e renderizou a
  tela de acesso. Após extrair as telas de Auth, a tela também foi verificada
  em 1440×900 e 390×844; em ambos, `documentElement.scrollWidth` e
  `body.scrollWidth` coincidiram com a largura do viewport; console sem
  erros/avisos. Uma conta sintética temporária foi
  confirmada no Auth local, recebeu o perfil esperado e autenticou com sucesso
  via SDK; ela foi removida ao concluir. Não foi possível completar o login
  pelo formulário: a automação do navegador focava os campos, mas não alterava
  seus valores, e a tentativa mostrou mensagem de credenciais inválidas. Isso
  fica como divergência de QA a investigar, não como bug confirmado nem como
  fluxo validado. O wrapper Playwright CLI também ficou sem resposta durante a
  inicialização e foi interrompido; o preview final está limpo, sem conta local
  nem sessão de QA.
- A falha anterior do `npm run dev` no worker `workers/runner-worker` continua
  sem causa determinada; o smoke atual usou o build de Vercel em preview, não
  o servidor de desenvolvimento `:3000`. Build local passou, mas lint e QA
  autenticado seguem pendentes.
- Nenhum deploy, chamada remota, migration de produção ou workflow do GitHub
  Actions foi executado.

Os testes de concorrência são de banco: uma edição obsoleta não sobrescreve a
versão mais recente e duas trocas simultâneas mantêm uma única opção preferida.
A jornada visual autenticada, o teste de duas abas e a revisão do lint ainda
estão pendentes antes de qualquer publicação.

## Ciclo incremental — 20/09/2026

Primeira entrega de confiabilidade do plano arquitetural:

- `npm run typecheck` passou;
- `npm run lint` passou;
- `node --test tests/*.test.mjs` passou com 53 testes;
- `npm run build:vercel` gerou o artefato Nitro/Vercel com sucesso;
- checagem Playwright sem autenticação: tela de acesso e alternância para
  cadastro renderizaram em 390 × 844 px, sem overflow horizontal e sem erros ou
  avisos no console;
- novas mensagens diferenciam falha de credenciais de indisponibilidade do
  Supabase e o bootstrap oferece tentativa novamente;
- rascunhos de viagem, reserva, roteiro e compras agora têm escopo por usuário,
  data de expiração, limpeza no logout/troca de conta, reset ao mudar o escopo
  do formulário e não incluem o conteúdo de campos de arquivo;
- estado privado/dialogs são limpos ao sair ou trocar de conta, e respostas de
  carregamento obsoletas não podem repovoar os dados da sessão anterior;
- edições de viagem e reserva mantêm a versão capturada ao abrir o formulário;
- foi criada a migration aditiva
  `202609200001_mutation_idempotency.sql` para chaves idempotentes de criação e
  anexo;
- foi criada a migration aditiva
  `202609200002_attachment_lifecycle.sql` com estados persistidos de envio e
  remoção, transições autorizadas no Postgres e políticas de Storage ligadas ao
  estado do metadado. As duas migrations foram aplicadas ao Supabase local
  isolado para a matriz; nenhuma foi aplicada ao Supabase remoto/produção.
- foi acrescentado `npm run test:rls`, uma matriz de integração com contas e
  dados sintéticos para proprietário, editor, visualizador, usuário externo e
  convite pendente; o script recusa qualquer URL que não seja HTTP local e
  remove os dados/arquivos criados ao terminar. Os cinco grupos da matriz
  passaram no Supabase local e o teste confirmou a remoção dos fixtures. A
  verificação `supabase db lint --local --schema public` também passou.

Limites deste ciclo: não houve login/OAuth com provedor externo, uso de conta
real, restauração de backup ou aplicação de migration remota. O fluxo de
retomada de anexos foi codificado e exercitado em Storage local privado; ainda
faltam simulações de perda de resposta entre Storage e metadado, de timeout
antes/depois do commit e de edição concorrente em duas abas. Para repetir a
matriz, inicie Docker, rode `npx supabase start` e depois `npm run test:rls`.
O executor lê as chaves temporárias do comando local em memória, desativa
telemetria e recusa hosts remotos; nunca use chaves de produção.

Este ciclo não substitui a homologação em navegador e banco autenticados, nem
autoriza deploy. O artefato de Vercel foi compilado localmente, não publicado.

## Ensaio de backup/restauração — 21/09/2026

- Criado `npm run test:backup:local`, um ensaio local com preflight estrito:
  aborta se encontrar qualquer registro em tabelas `public`, contas/identidades
  em Auth ou arquivos em qualquer bucket da stack de origem.
- O ensaio cria cinco contas e papéis sintéticos (owner, editor, viewer, usuário
  externo e destinatário pendente), uma viagem, reservas criadas por owner e
  editor, um anexo, os vínculos de colaboração e um convite pendente. Gera dump
  PostgreSQL, cópia das migrations, snapshot de memberships com SHA-256,
  manifesto e comprovante em diretório temporário privado; restaura tudo em uma
  segunda stack Supabase local com portas e projeto separados.
- As cinco contas são reprovisionadas pela API suportada de Auth; nenhum
  password/hash, identidade OAuth, sessão ou token é exportado. Todos os IDs de
  usuário referenciados pelos dados SQL e caminho do Storage são remapeados.
  O owner membership é recriado pelo trigger de viagem e os demais vínculos são
  restaurados via API Admin local a partir do snapshot verificado. Migrations
  recriam o schema/buckets; bytes de arquivos são copiados separadamente e
  reenviados pelo Storage API.
- Verificados após restore: login das cinco contas, leitura de owner/editor/
  viewer, isolamento do externo e convite pendente, aceitação do convite sem
  elevar viewer, gravação permitida ao editor e negada ao viewer, profile
  reprovisionado, URL assinada de anexo negada a externo/pendente e permitida
  a membro, download e checksum idêntico. O comando terminou com sucesso; a
  limpeza de fixtures e da stack descartável foi concluída. Depois da limpeza,
  o teste recontou todas as tabelas públicas, usuários/identidades Auth e
  buckets/objetos da origem e confirmou o estado vazio.
- Nenhum workflow/artifact do GitHub Actions foi executado ou publicado. Não
  houve acesso remoto, migration remota ou deploy.

Este ensaio agora cobre relacionamentos representativos de vários usuários,
mas continua sendo sintético/local, não um backup operacional de produção.
Identidades Google, configuração OAuth/SMTP, profiles editados manualmente,
volume/consistência durante escritas concorrentes, cifragem/offsite, agenda e
restauração remota não foram validados. O preflight continua recusando uma
origem local com qualquer dado existente; não use este script como comando de
backup de produção.

## Ferramenta de backup operacional — 22/09/2026

- Criados `npm run backup:create` e `npm run backup:verify`. A captura é um
  comando Node executado fora da aplicação: usa `pg_dump` para um dump custom
  do PostgreSQL, inventaria usuários Auth sem senhas/hashes/sessões/tokens,
  copia as migrations versionadas e percorre/downloads todos os objetos dos
  buckets do Storage. O manifesto registra formato, host, contagens e SHA-256.
- O arquivo final é cifrado com AES-256-GCM, com chave derivada por scrypt de
  uma passphrase de no mínimo 16 caracteres. A passphrase pode vir de um
  arquivo protegido ou de variável de ambiente; nunca deve ser passada como
  argumento. O destino não é sobrescrito, backups são ignorados pelo Git e o
  comando exige `--confirm CREATE_ENCRYPTED_BACKUP`.
- Para evitar captura acidental, hosts Supabase remotos exigem
  `PARTIU_BACKUP_ALLOW_REMOTE=1`; o script não faz upload offsite, não inicia
  GitHub Actions e não restaura nada. `backup:verify` descriptografa e extrai
  apenas em diretório temporário, rejeita entradas inseguras de tar, valida os
  checksums do banco, Auth, migrations e Storage e remove o conteúdo ao final.
- Validação automatizada: `tests/backup-tool.test.mjs` passou 2/2 cobrindo
  round-trip cifrado, passphrase curta e detecção de alteração autenticada.

Limites: ainda não foi feita captura com credenciais reais, cópia offsite,
ensaio de restauração do dump em uma instância remota/isolada ou configuração
de retenção diária. Antes de confiar no artefato, copiar para um destino
cifrado fora do projeto e repetir a restauração primeiro em ambiente isolado.

## Verificação automatizada anterior — 20/09/2026

Executada com `npm run lint` e `npm test`:

- build de produção e renderização inicial;
- presença das integrações de autenticação, banco, RLS e Storage;
- período válido e inválido de viagens;
- orçamento ausente, inválido e negativo;
- período válido e inválido de reservas;
- pagamento em reais e milhas;
- parser monetário com vírgula e ponto decimal;
- equivalente de 160.000 milhas a R$ 12,50 por milheiro mais R$ 600 em taxas;
- taxas negativas;
- tipo e limite de 10 MB dos comprovantes;
- tradução de erros técnicos do banco para mensagens úteis.
- períodos de cidades limitados pelas datas da viagem;
- datas de itens limitadas pelo período da cidade;
- links externos do roteiro;
- ordenação cronológica das cidades e dos itens, com ideias sem data ao final;
- presença das políticas RLS do roteiro e do vínculo seguro com hospedagens.
- edição de nome, destino, descrição, período, orçamento e estado da viagem;
- proteção da propriedade e de `updated_at` durante atualizações de viagem;
- bloqueio de redução de período que deixaria cidades do roteiro fora da viagem;
- todas as categorias previstas no banco disponíveis no formulário de reserva;
- distinção visual e textual entre viagem concluída e cancelada;
- seletor de horário sem violação das regras de efeitos do React.
- typecheck integral do cliente, compatibilidade Cloudflare/Vinext e build Nitro
  para Vercel;
- auditoria de dependências com zero vulnerabilidades conhecidas;
- `npm audit` após a atualização de segurança do runtime: zero vulnerabilidades
  conhecidas no grafo de produção e desenvolvimento;
- privilégios mínimos do Postgres, proteção contra alteração de papel em
  convites e bloqueio de escrita direta em participantes;
- compensação de falhas parciais no upload de imagens e ordem segura de remoção
  no Storage privado;
- foco inicial, confinamento de Tab e retorno de foco nos diálogos;
- validação de valores fora da precisão segura do JavaScript e imagens de origem
  de até 20 MB.

## Auditoria no navegador — 23/08/2026

Executada em navegador real com sessão e respostas do Supabase isoladas por
fixtures, sem gravar ou apagar dados do usuário:

- todas as seis áreas em 320, 390, 768 e 1440 px, sem overflow horizontal;
- dashboard com 160.000 milhas × R$ 12,50/milheiro + R$ 600 = R$ 2.600;
- abertura e edição de reserva existente sem erro de execução;
- preservação do rascunho de nova reserva após fechar e recarregar, com descarte
  somente pelo botão Cancelar;
- roteiro com categoria supermercado e link de pesquisa do local no Google Maps,
  sem origem/rota pré-montada;
- edição e validação dos formulários da lista de compras;
- foco de teclado dentro dos diálogos e retorno ao acionador;
- nenhuma exceção de página ou erro de console durante a matriz final.

Na auditoria daquela data, as migrations então existentes ficaram alinhadas com
o Supabase remoto e `db lint --linked --schema public` não encontrou erro de
schema. Esse registro antecede a migration aditiva listada no ciclo de
20/09/2026 e não certifica o estado remoto atual.

## Registros manuais de ciclos anteriores

Os itens abaixo foram registrados em execuções anteriores e não substituem a
revalidação após mudanças de configuração em Auth, SMTP ou Storage:

- login e recuperação de senha com entrega real de e-mail;
- retorno do link de recuperação;
- carregamento das viagens do usuário autenticado;
- criação de viagem válida já persistida no Supabase;
- bloqueio de viagem com chegada anterior à saída, sem gravação;
- bloqueio de reserva com período invertido, sem gravação;
- bloqueio de valor negativo e zero milhas;
- repetição das validações em viewport móvel de 390 × 844;
- ausência de overflow horizontal nos formulários testados.
- edição de reserva existente com recálculo e persistência no Supabase;
- navegação de uma viagem para suas reservas já filtradas;
- exibição simultânea do equivalente em reais, milhas, custo do milheiro e taxas.
- seleção de comprovante com nome, tamanho, miniatura e estado pronto para envio;
- upload real de PNG no Storage privado e persistência do metadado no banco;
- persistência do comprovante após recarregar a aplicação;
- pré-visualização por URL assinada e download com o nome original;
- exibição do comprovante na linha da reserva e na edição;
- remoção na edição com confirmação em duas etapas e persistência após recarregar;
- preservação de outro comprovante durante a remoção do arquivo usado no QA.
- ordenação cronológica das reservas, com itens sem data ao final;
- ordenação alternativa por data inversa, tipo, maior valor e menor valor.
- criação real de uma cidade de QA no Supabase;
- criação de item com localização, link de mapa, link externo e detalhes;
- persistência da cidade e do item após recarregar a aplicação;
- edição e exclusão do item;
- exclusão da cidade, com confirmação de que as tabelas voltaram a zero
  registros de QA;
- leitura das dez hospedagens reais como sugestões, com períodos preservados e
  normalização de `Hotel Austin` para `Austin`;
- importação das hospedagens como itens `Hospedagem`, com check-in às 15:00,
  check-out às 11:00, vínculo à reserva original e link de localização;
- RLS habilitado e quatro políticas ativas em cada tabela do roteiro.

## Validação parcial A12 — 23/09/2026

- `node --test tests/validation.test.mjs tests/booking-finance.test.mjs
  tests/shopping.test.mjs tests/shopping-data.test.mjs
  tests/shopping-view.test.mjs`: **69/69** passaram. Cobrem orçamento omitido,
  normalização de custos inválidos, totais segregados BRL/USD, ausência de
  preço sem conversão silenciosa para zero, estouro de inteiro seguro e SSR dos
  cartões financeiros.
- `git diff --check -- app/shopping.tsx app/globals.css
  tests/shopping-view.test.mjs`: passou.
- O typecheck integral não teve resultado observável. Um processo de
  `npm run typecheck` do Antigravity permaneceu ativo por mais de 11 minutos,
  lendo declarações do Next, sem saída acessível enquanto o Mac estava
  bloqueado. O reprocessamento diagnóstico local também ficou sem conclusão e
  foi interrompido; não declarar typecheck aprovado.
- Não houve smoke test visual: `vinext dev` não abriu `localhost:3000` após
  cerca de três minutos e foi encerrado. O workspace tem 65.472 arquivos
  `dataless` em `node_modules` (1,7 GB aparente) e 7,6 GB livres; hidratação em
  massa não foi feita. Confirmar semântica de preço vs. quantidade antes de
  homologar os totais.
- Sem migration, acesso remoto, publicação, commit ou uso de GitHub Actions.

## Validações desta etapa do plano — 20/09/2026

- Supabase CLI `2.117.0` como dependência de desenvolvimento exata; stack local
  Supabase/Postgres `17.6.1.147` com 19 migrations aplicadas somente ao ambiente
  local isolado.
- `supabase db lint --local --schema public`: passou, sem erros de schema.
- `npm run test:rls`: cinco grupos passaram, cobrindo proprietário, editor,
  viewer, não membro, convite pendente e Storage privado; fixtures sintéticos
  foram removidos pelo teste.
- `npm audit`: zero vulnerabilidades após atualizar Next.js, integração
  Cloudflare, Wrangler e `@cloudflare/workers-types` compatível.
- Após reconstruir `node_modules` do lockfile, `npm test` passou com typecheck,
  build Vinext e 53 testes; `npm run lint` também passou.
- `npm run build:vercel` gerou `.vercel/output` com preset Vercel/Node 24.
  Permanecem avisos não fatais do Vinext sobre imports estáticos/dinâmicos
  ineficazes e classificação estática de rota desconhecida; o build local não
  substitui smoke test no Preview da Vercel.
- Fontes Geist dataless no armazenamento local impediram a cópia nativa de
  finalizar os primeiros builds. As cópias locais geradas foram materializadas
  byte a byte; as fontes versionadas mantiveram conteúdo idêntico (sem diff no
  Git), e os builds seguintes passaram.

## Ainda não homologado como pronto

- aplicar migrations em qualquer ambiente remoto;
- smoke test do Preview Vercel para OAuth, deep links, upload e isolamento;
- retentativas após timeout antes/depois do commit e testes simultâneos em duas abas;
- falhas parciais e retomadas de upload, metadado e exclusão após fechar/recarregar;
- login/OAuth e gravações reais na versão deste ciclo;
- restauração de backup representativo em ambiente isolado, com múltiplos
  participantes/roles, perfil alterado e inventário completo de Storage;
- edição de viagens com persistência real em uma sessão autenticada no navegador;
- exclusão de reservas;
- fluxo positivo completo de convite com uma segunda conta;
- filtros de viagens encerradas e compartilhadas em sessão autenticada;
- busca e notificações;
- homologação visual autenticada do comparativo entre orçamento inicial e custo
  líquido conhecido (regra implementada; falta conferência na tela);
- campos complementares de reserva: fornecedor, código de confirmação,
  observações e política textual de cancelamento;
- revisão e importação de cidades sugeridas por hospedagens;
- perfis editor e somente leitura no roteiro;
- revalidação da entrega real de confirmação/recuperação de e-mail após a configuração definitiva
  de SMTP e URLs de produção;
- matriz em Safari/iOS e Chrome/Android físicos.

Busca e notificações permanecem visualmente desabilitadas enquanto não há
implementação correspondente; os demais itens exigem homologação, não necessariamente
nova interface.
