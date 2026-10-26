# Partiu — regras arquiteturais e plano de melhorias

Data: 27/09/2026. Status: implementação incremental local retomada. As
alterações permanecem locais e não publicadas; este resumo separa progresso
validado de trabalho incompleto para orientar a próxima etapa.

### Acompanhamento verificável por pacote — 27/09/2026

O plano não tem um contador de conclusão nem pesos definidos por pacote; por
isso, percentuais globais como “60%” são apenas aproximações e não devem ser
apresentados como medição. O estado verificável é:

| Pacote | Estado | Evidência / lacuna principal |
| --- | --- | --- |
| 0 — referência e recuperação | Parcial | Hardening da captura/verificação cifrada, redaction de logs/metadata, rejeição de symlinks e sobrescrita do destino, além de bloqueio a `SET ROLE` para roles gerenciadas; `tests/backup-tool.test.mjs` passou 30/30 e `tests/restore-plan.test.mjs` 21/21. A suíte completa passou 576/576. O ensaio em stack local descartável está registrado como aprovado; ainda falta CLI operacional de restore com remapeamento Auth e reupload de Storage. Nenhum backup/restauração real foi executado nesta retomada. |
| 1 — confiabilidade | Em andamento, majoritariamente implementado | Idempotência agora cobre timeout/resposta perdida em updates de viagem e reserva e conflitos de versão; falha ambígua na exclusão de reserva fecha de modo conservador sob RLS. `tests/booking-attachment-delete-retry.test.mjs`, `tests/bookings.test.mjs` e `tests/reliability.test.mjs` passaram 84/84; suíte completa 576/576. Falta homologação ponta a ponta autenticada de falhas de upload/metadata/limpeza e edição concorrente. |
| 2 — isolamento | Validado anteriormente, não reexecutado nesta rodada | Matriz real RLS/Storage passou em 18 grupos com papéis sintéticos; migrations apenas locais. A tentativa de nova execução não foi possível porque o daemon do Docker não está ativo nesta máquina. |
| 3 — modularização | Parcial, em andamento | `TripForm`, `BookingForm`, `ShoppingDialog` e `ItineraryDialog` extraídos; runner completo atualizado e validado em 576/576. A composição geral ainda não está toda modularizada; QA visual segue pendente enquanto não há servidor local. |
| 4 — runtime | Bloqueado por I/O de dependências evictadas | `npm run dev:smoke -- --json` falhou de forma controlada duas vezes em 20,2 s, sem listener/HTTP. A checagem local confirmou arquivos `node_modules` com flag APFS `SF_DATALESS` (`0x40000060`); o Gemini reportou `uv_fs_read` bloqueado e mais de 65 mil arquivos afetados no iCloud Drive. Lock órfão de 22/09 foi preservado por renomeação e descartado como causa em reteste. Não foi feita hidratação em massa nem cópia/mudança de workspace; falta escolher como manter dependências locais. |
| 5 — roteiro e navegação | Parcial | Agenda, navegação, localização e isolamento de dados do roteiro; correção mobile de quebra/alvos de toque e cobertura focada 16/16 reportadas, além de isolamento de dados 11/11. Falta QA visual autenticado e teste real em dispositivos/larguras. |
| 6 — financeiro e reservas | Parcial | Regras de centavos/milhas, orçamento e reembolsos têm cobertura lógica/SSR; `BookingForm` preserva custos em BRL/milhas, anexos e drafts. As coberturas de orçamento zero, margem e segregação de moedas permanecem, e o runner atualizado passou 576/576. Permanecem teste real de gravação, revisão semântica e QA visual autenticado. |
| 7 — conveniência P2 | Parcial/inicial | Há base de exportação e backup; modo offline, alertas e painel administrativo/histórico ainda não foram entregues e validados. |

Não converter a tabela em uma porcentagem única sem antes definir pesos e
critérios de aceite mensuráveis para cada pacote.

Validação local mais recente em 27/09: `npm run test:unit` passou em
**576/576** testes (36,2 s); as baterias focadas de backup passaram 30/30, do
planejador de restore 21/21, e de anexos/reservas/confiabilidade 84/84. O
`npm run typecheck` foi iniciado após essas alterações, mas ficou 1m28 sem
diagnóstico e com CPU em 0%, lendo `undici-types/env-http-proxy-agent.d.ts`;
foi interrompido com Ctrl-C, sem erro de tipos confirmado. A matriz RLS/Storage
não foi repetida porque o daemon Docker não está ativo (socket local
indisponível); a evidência prévia de 18/18 grupos permanece registrada, mas não
é uma nova validação desta rodada. O diagnóstico local
de runtime detecta dependências APFS `SF_DATALESS` dentro de `node_modules` no
iCloud Drive e nenhuma porta aberta; o motivo raiz proposto foi confirmado
parcialmente por amostragem de arquivos, sem hidratar em massa. O lock órfão foi
preservado fora do nome ativo. Execução local navegável e QA visual continuam
pendentes. Sem commit, push, deploy, Actions ou operação Supabase remota.

Reteste de confiabilidade em 23/09: a exclusão recuperável passou novamente
nos sete testes unitários e a matriz local RLS/Storage passou em **18/18
grupos**. A matriz agora comprova com o Storage real que o manifesto não pode
ser descartado entre a remoção do comprovante e a remoção da imagem de compras;
finaliza apenas após ambos os objetos sumirem. O Supabase local já tinha as
migrations `202609230001`–`202609230009` aplicadas. A checagem CLI `status
--local` encerrou com 137, mas os contêineres estavam saudáveis e a integração
foi executada com URL de loopback, sem tráfego para serviço remoto.

Hardening local de autenticação em 23/09: a resposta do cadastro deixou de
confirmar se o e-mail já estava registrado, inclusive para a resposta explícita
`user_already_exists`; login com credencial inválida e e-mail não confirmado
também compartilha a mesma mensagem. Reenvio de confirmação não confirma estado
da conta. Testes focalizados de autenticação/SSR e confiabilidade passaram
**34/34**; o comportamento interativo e a entrega real de e-mail ainda exigem
homologação autenticada.

Na continuação de 23/09, a listagem de reservas ganhou busca insensível a
acentos, filtros de status e período, com 52 testes focados aprovados incluindo
reservas e colaboração; o contrato de composição da tela também passou. A
revogação de convite pendente foi fechada para dono explícito da viagem no
cliente e no RPC, com idempotência. A migration `202609230009` e os testes
foram validados apenas no Supabase local: matriz RLS/Storage passou em **18
grupos**, inclusive uma corrida concorrente real entre aceite e revogação, sem
admitir estado inconsistente. Typecheck integral e QA visual autenticado ainda
não estão aprovados; nada foi publicado ou migrado remotamente.

Atualização financeira local de 23/09: `calculateRetainedCostCents` agora
recusa valores negativos, `validateTripInput` recusa orçamentos que não sejam
inteiros seguros, e os formatadores de entrada/exibição preservam centavos sem
converter valores grandes por ponto flutuante. A suíte completa passou
**321/321** depois dessas alterações; a bateria focada de finanças, validação e
compras passou **56/56**. Uma sugestão adicional de resumo de compras separado
por BRL/USD foi removida antes de homologação porque não havia sido aprovada;
nenhuma melhoria de produto de compras entrou nesta etapa. Permanecem sem
decisão duas observações semânticas da auditoria: a interpretação de um grupo
isolado de três dígitos no parser (`12,345`) e se `refundedCount` representa
reembolsos positivos ou decisões de reembolso já resolvidas, inclusive R$ 0,00.
Não houve migration, commit, deploy ou alteração em produção.

Entrega parcial adicional de A12 — 23/09/2026: a lista de compras agora tem
um agregador de totais BRL/USD sem câmbio ou soma entre moedas, e a tela mostra
cartões separados de planejado, comprado (real ou estimado) e a comprar. Custos
ausentes ficam fora dos totais conhecidos; inválidos/estouros ficam indisponíveis
e são sinalizados. `validateTripInput` também aceita orçamento realmente omitido
(`undefined`) quando o campo está vazio, e a normalização financeira recusa
NaN, infinitos e inteiros inseguros. A bateria focalizada passou **69/69** e o
`git diff --check` dos arquivos de interface/teste passou. Esta fatia permanece
local e **não homologada**: falta esclarecer se os preços de compra são por
unidade ou pelo item/linha, obter saída conclusiva do typecheck, iniciar preview
local e conferir a interface em navegador/dispositivos. O Mac continua
bloqueado para automação do Antigravity. O ambiente tem 65.472 arquivos
`dataless` em `node_modules` (1,7 GB de tamanho aparente, 7,6 GB livres); isso
coincide com a resolução de tipos/build extremamente lenta, mas a relação causal
ainda não foi provada. Não hidratar a pasta inteira nem mover o projeto sem
avaliar o espaço e obter autorização.

**Feito/validado até aqui:** pacote 0 tem inventário e ensaio sintético local de
backup/restauração multiusuário; pacote 1 tem melhorias de rascunhos, controle
de versão, idempotência e recuperação de anexos, com testes unitários e de
banco, inclusive a serialização dos uploads de comprovantes com a exclusão de
viagem; pacote 2 tem matriz local RLS/Storage aprovada em 18 grupos, usando
identidades sintéticas. No pacote 3 foram extraídos parcialmente Auth,
colaboração, listagem/dados de viagens, roteiro, reservas e compras para
`features/`, além de limitar recargas aos dados afetados. Recargas do núcleo
(viagem/reservas) agora aceitam IDs de viagem e mesclam somente essas viagens;
convites atualizam somente convites, exceto quando aceitar exige carregar uma
viagem compartilhada. Testes cobrem filtro por `trips.id`, escopo independente
por recurso e preservação dos dados não afetados. Fontes de compra são salvas
atomicamente por item. Após detectar coluna opcional ausente no schema
hospedado, foi acrescentado fallback de leitura compatível e proteção
somente-leitura para a aplicação local conectada ao Supabase hospedado.
Na validação mais recente de 23/09, a suíte completa passou **300/300**. Gemini
acrescentou dois testes focados para rollback de imagens de compras ao editar
um item existente (`tests/shopping.test.mjs`, **21/21**); também passou uma
regressão local de limpeza de duas imagens após perda da resposta do Storage
(`tests/reliability.test.mjs`, **25/25**). Uma
regressão adicional exige que exclusões de itens de compras, cidades do roteiro
e atividades do roteiro usem `DELETE` com retorno de `id`; se a RLS filtrar a
linha, sem erro e sem retorno não é mais reportado como sucesso. As baterias
focalizadas de exclusão/confiabilidade passaram **62/62**, **48/48** e, após
verificação dos rollbacks de imagens de compras, **55/55**; a matriz RLS/Storage
local foi repetida com **18/18 grupos** aprovados. Dois
testes reproduzem conflito otimista em edição de viagem e reserva: o erro de
versão é propagado sem repetir gravação nem alterar o rascunho. A fatia atual
também protege rascunhos de viagem/reserva ao detectar versão salva diferente:
mantém o rascunho antigo isolado, exibe suas diferenças e bloqueia salvar até
reconhecimento explícito. A bateria focada do resolver, do wiring e do aviso
acessível `VersionedDraftNotice` passou **14/14**; o Gemini revisou a lógica
somente-leitura e não encontrou risco concreto. `tests/bookings.test.mjs`
também cobre perda de resposta após commit da metadata e após commit do objeto
no Storage: os retries reutilizam `clientRequestId`, recuperam a mesma linha,
reconhecem 409/already-exists e não duplicam nem sobrescrevem o arquivo; passou
**13/13**. A integração RLS/Storage
passou em 18 grupos e também valida rejeição de importação de roteiro com
reservas de outra viagem/não-hospedagens, bloqueio de upload de imagem sem
metadados e bloqueio durante exclusão preparada. A exclusão recuperável recebeu
políticas temporárias de leitura do Storage restritas ao dono do manifesto; o
RPC final confere diretamente `storage.objects` e preserva o manifesto se
restar qualquer arquivo. A exclusão de comprovantes de reserva também passou a
confirmar a ausência real de cada objeto antes de apagar metadados ou reserva:
`verify_booking_attachment_storage_cleared` exige papel owner/editor e estado
`pending_delete`; uma política temporária permite a esses papéis resolver o
objeto para remoção, enquanto viewers e usuários externos continuam sem acesso.
O retry de exclusão de viagem também reconhece Storage 404 como possível
resultado de tentativa anterior concluída, mantendo a confirmação final na RPC
que compara os caminhos do manifesto a `storage.objects`; os dois ramos foram
testados e `tests/trip-delete-recovery.test.mjs` passou **7/7**.
Isso corrige a resposta vazia do Storage quando a política escondia objetos já
marcados para exclusão. A migration `202609230008` serializa uploads de
comprovantes com a exclusão: exige metadado `pending_upload`/`failed`, trava o
metadado durante a autorização e adquire `FOR KEY SHARE` da viagem, que colide
com o `FOR UPDATE` de `prepare_trip_deletion`. A matriz confirma que upload sem
metadados e upload pendente após a preparação são negados sem deixar objeto
órfão. As migrations `202609230002`–`202609230008` foram aplicadas apenas ao
Supabase local. O typecheck integral ficou cinco minutos
sem diagnósticos e sem CPU observável; a tentativa mais recente nesta rodada
ficou 4m54 nessa condição, com leitura de declarações em `@types/node`,
TypeScript, React e Next, e foi interrompida por `SIGINT` (código 130). Ambas
permanecem inconclusivas, sem erro de tipos confirmado. `npm run build:vercel` iniciou o
Vite e reportou os tempos de plugins, mas depois ficou mais de cinco minutos
sem nova saída e com CPU ociosa; foi encerrado sem erro nem build concluído,
portanto a validação do build e o smoke test continuam inconclusivos. Produção
continua intocada.
Foi acrescentada ação explícita de retry da limpeza pendente na interface; ela
retoma o manifesto persistente sem reiniciar a exclusão e fica bloqueada na
visualização local somente-leitura. O aviso tem ação acessível, estado ocupado,
resultado concluído/pendente e erro recuperável; a suíte completa passou 277/277
e RLS/Storage local 17/17 grupos passaram após as alterações. A migration
`202609230008` e a matriz atual de **18/18 grupos** cobrem a corrida entre upload
de comprovante e exclusão da viagem.
As leituras também recebem `AbortSignal`: uma nova consulta cancela requisições
anteriores do mesmo recurso, e a limpeza da sessão cancela todas. URLs assinadas
de imagens que retornem depois do cancelamento são descartadas; como o SDK de
Storage não aceita sinal de cancelamento nessa operação, a tela para de esperar,
mas a requisição de rede subjacente pode terminar depois.
Os contratos de leitura bruta de viagens, convites e compras também foram
movidos para as fronteiras das respectivas features, reduzindo tipos de banco
espalhados pela composição da tela. A tela principal agora consome os contratos
`SupabaseReadResult<Row>` sem coerções de linhas; a compatibilidade dos
`select`s dinâmicos fica encapsulada nos adaptadores de leitura e coberta por
15 testes focados de viagens, compras e convites. O typecheck global continua
inconclusivo por bloqueio de I/O no ambiente.
Na fatia mais recente, `ReservationRow` e seu ícone de categoria foram extraídos
para `features/bookings/row.tsx`, e `BookingsView` com filtros/lista foi movido
para `features/bookings/view.tsx`. A tela principal manteve a implementação
única de comprovantes e a fornece à linha por render prop. O Dashboard foi
extraído para `features/trips/dashboard.tsx`; a tela principal preserva a
orquestração e injeta o cartão de comprovante por render prop. Em paralelo, o
cartão visual de atividade e o mapa de ícones do roteiro foram extraídos para
`features/itinerary/item-card.tsx`; a tela do roteiro segue dona dos estados e
fluxos de edição, sem mudança de comportamento.
O cartão de compras, a galeria privada de imagens e os controles de opções
foram extraídos para `features/shopping/item-card.tsx`; `app/shopping.tsx`
mantém os formulários e rascunhos e passa callbacks estreitos ao cartão.
O cartão também passou a manter uma chave de foco estável enquanto a galeria
está aberta, usar a data local nos prazos de compra e proteger a leitura de
`deliverBy` quando a fonte preferencial não possui esse campo; os botões do
Dashboard declaram explicitamente seu tipo. A agenda diária do roteiro foi
movida para `features/itinerary/daily-agenda.tsx`, mantendo estado, callbacks e
marcação visual na tela principal. A extração de apresentação dos anexos de
reserva para `features/bookings/attachments.tsx` foi concluída pelo Gemini e
reportada com 32/32 testes focados; a inspeção e validação local independente
foi concluída: a suíte local completa passou 134/134, incluindo
o teste isolado de anexos, SSR da aplicação e checagens de segurança.
O diálogo de confirmação de exclusão de viagem também foi movido para
`features/trips/confirm-delete-dialog.tsx`, preservando os handlers e estados
na tela principal. A revisão corrigiu o fechamento por X enquanto a operação
está ocupada; a bateria focada reportada pelo Gemini passou 11/11. A suíte
local final de 134/134 também passou pelo teste
estrutural desta fronteira e pela guarda do botão durante `busy`.
O formulário visual de importação de hospedagens também foi extraído para
`features/itinerary/import-form.tsx`, mantendo rascunho e submissão no dono do
fluxo. O teste estrutural de roteiro passou 12/12 e a suíte completa local
134/134; o typecheck direcionado permanece inconclusivo por lentidão do
provider de arquivos.
O formulário de compartilhamento também foi extraído para
`features/collaboration/invite-form.tsx`, mantendo em `app/page.tsx` o
rascunho, a validação/submissão e o controle do diálogo; a feature recebe
somente viagens, dados do rascunho e callbacks. A cobertura confirma vínculo à
viagem, opções viewer/editor e bloqueio de envio sem viagens. O Gemini adicionou
`tests/trips-view.test.mjs` para renderização da listagem de viagens, com 6/6
passando. Um teste SSR adicional renderiza o Dashboard com o agregador financeiro
real e valores sintéticos em `tests/trip-dashboard-view.test.mjs` (1/1). A
cobertura de `features/bookings/row.tsx` foi ampliada com
`tests/booking-row-view.test.mjs` (9/9); a suíte completa local passou 151/151
incluindo esse arquivo. O Gemini também acrescentou
`tests/bookings-view.test.mjs` (8/8); após essa nova cobertura, a suíte completa
local passou 159/159. `tests/shopping-item-card.test.mjs` foi encontrado no
worktree e validado localmente com 7/7; a tela do Antigravity ficou inacessível
depois que o Mac bloqueou, então a conclusão/resposta final do Gemini não foi
confirmada. Na atualização mais recente, a suíte completa passou 177/177; os
  quatro testes SSR de `tests/itinerary-item-card.test.mjs` cobrem ícones por
  categoria, links/localização seguros, horários e papéis de hospedagem. Mais
  quatro testes em `tests/daily-agenda.test.mjs` cobrem filtros acessíveis,
  sequência entre cidades e dias livres, conflitos e hospedagens em múltiplos
  dias com papel viewer. O Gemini criou `tests/confirm-delete-trip-dialog.test.mjs`
  (8/8), repetido localmente. A matriz local RLS/Storage passou novamente 14/14
  grupos, cobrindo role `anon` nas tabelas privadas, RPC de colaboração e
  downloads privados tanto de comprovantes quanto de imagens de compras.
`tests/auth-screens-view.test.mjs` cobre a renderização SSR inicial de login,
Google, cadastro, recuperação de senha e acessibilidade da tela (7/7). O
diálogo de exclusão permanece coberto por 8/8 testes. Um novo caso de
`tests/session-form-draft.test.mjs` garante que valores sensíveis não sejam
restaurados de rascunhos legados/manipulados, mesmo quando o salvamento novo já
os exclui (5/5 no arquivo). O typecheck integral foi tentado após essa mudança,
mas ficou sem CPU/diagnósticos por mais de seis minutos e foi interrompido,
permanecendo inconclusivo; a checagem semântica focada de
`lib/session-form-draft.ts` passou sem diagnósticos. QA visual autenticado ainda
falta.
Também foi adicionada a primeira fatia do pacote 5: a tela e a viagem
selecionada são sincronizadas com `?view=` e `?trip=`; recarga preserva o
contexto e o evento de voltar/avançar restaura a seleção sem autorizar nada por
esses parâmetros. O shell também ganhou um limite de erro de renderização com
recuperação local, sem telemetria de dados da sessão. A importação de
hospedagens agora prefere a função transacional `import_lodging_items` (com
lock por viagem, checagem de editor e no-op idempotente); clientes com schema
antigo continuam usando o fallback existente. O ciclo de exclusão em cascata
também foi corrigido para não deixar itens de hospedagem impedirem a remoção
de uma viagem.

O pacote financeiro A12 avançou sem nova migration: um único agregador agora é
usado no dashboard, no painel de reservas e no resumo interno da viagem. Custos
ativos descontam reembolsos informados; reservas canceladas só entram no custo
líquido quando o reembolso foi explicitamente registrado (incluindo R$ 0,00),
e o custo original de cancelamentos sem reembolso informado aparece como valor
em aberto, fora do total conhecido. Custos desconhecidos são contados sem
serem tratados como zero; desembolsos e reembolsos permanecem visíveis como
fluxos históricos separados. O orçamento compara centavos, mostra saldo ou
excesso e identifica orçamento zero. Reservas canceladas não aparecem como
pendências operacionais ativas nem como próximos prazos de cancelamento.

Nesta retomada, todas as chamadas do cliente Supabase passaram a ter um prazo
finito (20 s para Auth e 45 s para dados/Storage), sem repetir gravações não
idempotentes. O pacote de roteiro ganhou uma agenda diária unificada entre
cidades, com `?agenda=days` e os filtros `?agenda-category=`, `?agenda-date=` e
`?agenda-order=desc` persistidos na URL. A tela mantém ideias sem data
separadas, distingue os eventos de check-in/check-out e permite ordenar a
agenda por horário em qualquer direção. A agenda também passou a aceitar
duração, deslocamento estimado e prioridade por atividade, com alertas locais
de sobreposição e janela insuficiente para deslocamento quando os dados
permitem essa análise; os campos são opcionais e compatíveis com schema antigo.
Na sequência, a localização das atividades ganhou procedência explícita:
`exact`, `approximate` ou `unverified`, além da fonte informada pelo viajante;
o link do mapa é obrigatório para marcar um ponto como verificado, e a leitura
e gravação recuam em camadas para schemas legados. A migration seguinte também
protege essa regra no banco, recusando localização exata sem um link de mapa.

Também foi concluída a primeira fatia do pacote financeiro A12: a migration
`202609220004_booking_payment_and_refunds.sql` separa o status operacional da
reserva (`planned`, `reserved`, `paid`, `cancelled`) do status financeiro
(`unknown`, `pending`, `paid`), preserva o custo original e registra um
reembolso opcional. A lista e o dashboard deixam de inferir “pago” somente do
status operacional; cancelamento não é tratado como reembolso. A leitura e a
gravação recuam para schemas legados sem essas colunas, e a validação impede
reembolso maior que o custo equivalente. Esta migration foi aplicada e
validada somente no Supabase local.

Na sequência, a migration `202609220006_booking_unknown_cost.sql` passou a
permitir reservas com `cost_status = 'unknown'`. Esses registros permanecem
visíveis, mas não entram nos totais conhecidos e exibem “Valor não informado”;
o custo não é representado como zero. A restrição do banco continua exigindo
os campos completos quando o custo é marcado como conhecido, e a UI permite
preencher o valor posteriormente.

Também foi entregue a primeira ferramenta operacional do pacote A16: `npm run
backup:create -- --confirm CREATE_ENCRYPTED_BACKUP` captura, em modo somente
leitura e fora do navegador, o dump PostgreSQL, manifesto de Auth sem senhas ou
tokens, migrations e objetos do Storage em um artefato AES-256-GCM. O comando
exige uma passphrase fora da linha de comando, recusa Supabase remoto sem
`PARTIU_BACKUP_ALLOW_REMOTE=1`, não sobrescreve um arquivo existente e não envia
o resultado para GitHub, Vercel ou qualquer serviço externo. O artefato pode ser
validado com `npm run backup:verify -- --input <arquivo>`; a validação
descriptografa em diretório temporário, confere todos os checksums e não altera
nenhum banco. A cópia offsite e a restauração real continuam deliberadamente
manuais e não foram executadas neste ambiente.

A camada de reservas também passou a expor os campos já previstos no schema para
fornecedor, código de confirmação, política de cancelamento e observações. Eles
ficam no rascunho, são validados por limite de tamanho, aparecem na linha da
reserva e recuam de forma aditiva quando o schema hospedado ainda não os expõe.

Nesta continuação do pacote 3, o mapeamento da linha persistida para o modelo
de apresentação e os cálculos de resumo do painel financeiro de reservas foram
concentrados em `features/bookings/model.ts`. A tela também delega para esse
módulo a contagem e seleção por viagem, grupos de categoria, filtros de
pagamento e ordenação. As regras derivadas para totais, categorias e próximo
prazo mantêm a cobertura de cancelamentos, reembolsos e custos desconhecidos.
Criação de URLs assinadas também foi movida para `features/bookings/data.ts`,
separando leitura de Storage do módulo de mutações; a miniatura, visualização e
download usam o mesmo adaptador de acesso autorizado. Isso é uma etapa de
modularização; o dashboard e a pré-visualização de comprovantes continuam na
composição principal.

Na retomada seguinte do pacote 1, o helper `createIdempotently` passou a
recuperar o registro também quando a Promise de inserção rejeita por timeout ou
falha de rede — um caso distinto do Supabase resolver a chamada com `{ error }`.
O helper consulta a chave do cliente antes de expor a falha; recupera o registro
se o commit já ocorreu e preserva o erro original se não consegue confirmá-lo.
Dois testes novos reproduzem ambos os resultados sem uma segunda gravação.

Também no pacote 1, a exclusão recuperável de viagens passou a permitir a
retomada explícita, ainda na sessão atual, da limpeza de arquivos que ficou
pendente no Storage: `TripDeletionRecoveryNotice` expõe o estado com
`role="status"`, `aria-live="polite"` e ação acessível "Tentar limpeza novamente".
O acionamento dispara `retryPendingTripDeletionCleanup()` na aplicação, que
utiliza `resumePendingTripDeletions` (com filtro opcional por `trip_id` e alias
`resumeTripDeletionCleanup`) para finalizar a remoção de arquivos e o manifesto
sem reiniciar o cascade no Postgres e sem depender de novo login ou recarga da página.

**Falta/limitações conhecidas:** cópia offsite e restore real do backup; homologação
com contas/identidades reais; QA completo de login/OAuth e fluxos autenticados;
teste visual autenticado; restante da modularização;
decisão/prova de simplificação do runtime; roteamento profundo além dos
parâmetros atuais e aplicação das migrations novas no ambiente remoto;
coordenadas/data de verificação de localização e refinamentos de agenda
(condições, deslocamento por rota e alertas externos); funcionalidades P2
(exportação, offline, alertas e painel administrativo).

**Validação local mais recente:** suíte completa **300/300 testes** e matriz
RLS/Storage **18/18 grupos** na stack Supabase local, ambos com identidades
sintéticas. A cobertura PGRST116 passou **16/16 testes focados** e a bateria de
backup/validação passou **27/27**; a suíte completa após essas alterações
passou **300/300** após os testes de conflito de versão, aviso e isolamento de
rascunhos versionados, recuperação de retry de Storage, ação de retry manual,
estados de convite terminal e rollback de imagens em edição. Os testes focados
de compras passaram **21/21** e os de confiabilidade **25/25**. A transpilação
sintática focada e `git diff --check` dos arquivos rastreados de QA e compras
revisados passaram nesta rodada. ESLint e typecheck global também estão
inconclusivos por bloqueio de I/O do workspace/dependências. Em 23/09,
`npm run test:backup:local` concluiu o restore de banco,
migrations, perfis/colaboração e comprovante com checksum em uma segunda stack
local descartável; a verificação após a limpeza confirmou **0** usuários, **0**
viagens e **0** objetos de Storage na origem, sem stack ou artefato temporário
remanescente. O typecheck integral mais recente também ficou 10 minutos
percorrendo arquivos `.d.ts` sem diagnóstico e foi interrompido; continua
inconclusivo por bloqueio de I/O, não é aprovação nem erro confirmado. O último
build válido anterior gerou configuração Vercel v3 com três
rotas e respondeu `GET /` em HTTP 200 pelo handler Nitro. Na reprodução mais
recente de `npm run build:vercel`, o Vite iniciou e imprimiu os tempos dos
plugins, mas ficou mais de cinco minutos sem nova saída e com CPU ociosa; foi
encerrado sem concluir o build. A causa ainda está em diagnóstico, portanto o
build pós-alterações e seu smoke test continuam pendentes. A inicialização de
`vinext dev` também não abriu a porta local após tentativas com Node 25 e 24,
ambas bloqueadas em leituras de dependências. A repetição mais recente ficou
sem saída por 44 s; uma amostragem mostrou `uv_fs_read` esperando leitura em
`node_modules/vinext/dist/routing/file-matcher.js` e nenhum listener na porta
3000. O processo iniciado para esse teste local foi encerrado. Não houve deploy, migration remota, gravação em produção
nem execução do GitHub Actions. Cópia offsite, restore real de produção e QA
autenticado continuam fora desta validação.

## 1. Escopo e baseline do diagnóstico

Este documento registra o baseline lido no início do trabalho: código,
configurações, migrations e documentação locais, complementado pelo incidente
de login observado nesta conversa. A análise original não representa auditoria
de produção, teste de invasão ou homologação dos fluxos. A implementação local
posterior e suas evidências estão em `docs/qa.md`; até aqui não houve alteração
de configuração remota, aplicação de migrations remotas ou publicação.

Objetivo: tornar o sistema confiável para uso durante uma viagem, facilitar manutenção por modelos diferentes e preservar o design atual. Prioridade: acesso e dados; depois organização técnica; depois conveniência e novas funcionalidades.

Premissas: uso pessoal/familiar, colaboração por convite aceito, produção na Vercel, dados no Supabase e custo recorrente adicional zero. Antes de oferecer o sistema comercialmente, revisar termos e limites dos planos utilizados. Gratuidade não deve ser apresentada como garantia de disponibilidade contínua.

## 2. Diagnóstico sustentado pelo repositório

| Evidência local | Consequência ou risco | Direção proposta |
| --- | --- | --- |
| `app/page.tsx` possui 4.426 linhas e reúne autenticação, telas, consultas e gravações | Alto acoplamento; uma mudança simples pode afetar módulos diferentes | Separação gradual por funcionalidades e responsabilidades |
| `app/globals.css` possui 5.645 linhas; roteiro e compras possuem arquivos de aproximadamente mil linhas cada | Estilos e componentes difíceis de manter isoladamente | Tokens visuais, componentes compartilhados e estilos locais |
| `loadTrips` carrega viagens, reservas, roteiro, compras, imagens e convites; é chamado depois de várias gravações e eventos de sessão | Consultas amplas, URLs assinadas desnecessárias e risco de respostas antigas sobrescreverem estado recente | Consultas por viagem/recurso, invalidação seletiva e controle de concorrência |
| Navegação principal baseada em `active` e `selectedTripId` no estado React | Tela e filtros não são endereçáveis de forma consistente | Rotas e parâmetros de URL |
| `AuthScreen` possui mensagens técnicas diretas e caminhos sem `try/finally`; há tratamento manual do retorno OAuth junto à detecção automática do SDK | Recuperação de falhas precisa ser padronizada; coexistência dos dois caminhos exige validação | Um responsável pela inicialização da sessão e estados de erro explícitos |
| `saveBooking`, `removeAttachment` e exclusões coordenam Storage e banco em chamadas separadas | Falha intermediária pode deixar arquivo órfão ou metadado sem arquivo; compensação já existe, mas nem toda falha de compensação é tratada | Operações retomáveis, estados persistidos e reconciliação |
| Edições usam `updated_at` em vários fluxos; `saveBooking` consulta a versão no estado corrente | Há proteção inicial de concorrência, mas a versão deve ser a da abertura do formulário | Contrato único de edição com versão esperada |
| Viagem/reserva possuem rascunhos em `sessionStorage`; roteiro e compras mantêm campos em estado de componente | Proteção contra perda de preenchimento é desigual | Política comum de rascunhos |
| `tests/security-audit.test.mjs` e parte de `tests/rendered-html.test.mjs` usam expressões regulares sobre arquivos | Presença de SQL/código não prova autorização ou comportamento real | Testes executáveis de banco, integração e navegador |
| `docs/qa.md` lista fluxos ainda não homologados, incluindo segunda conta e dispositivos físicos | Cobertura documentada tem lacunas reconhecidas | Transformar lacunas em critérios de liberação |
| Build mistura Vinext/Vite/Nitro, integração Cloudflare/Sites e dependência Next; Drizzle está configurado para SQLite com schema vazio | Complexidade de ferramentas além do núcleo Supabase; teste de renderização usa o artefato Cloudflare | Escolher um caminho principal e validar o mesmo alvo da produção |
| Estado local: `next.config.ts` removido e `next.config.ts.bak` não rastreado | Há mudança local de intenção não esclarecida | Preservar e reconciliar antes de qualquer alteração de stack |

Pontos já existentes a preservar: valores monetários em centavos, funções de datas e milhas, RLS e migrations de endurecimento, Storage privado com URLs temporárias, categorias com ícones no roteiro, tratamento de foco em diálogos e controle de edição por versão. Não reconstruir essas proteções sem testes equivalentes.

O erro de login observado em 20/09 foi um HTTP 521 do host Supabase, com o projeto passando de `Coming up...` para `Healthy`; o login funcionou depois. Isso comprova indisponibilidade naquele momento, mas não comprova pausa por inatividade nem a causa do reinício. Um incidente geral do provedor não deve ser associado ao projeto sem evidência.

## 3. Arquitetura alvo

### A01 — Monólito modular, com uma stack principal

Manter uma aplicação e um banco principal. Não introduzir microserviços, segundo banco de aplicação ou infraestrutura de filas externa para resolver o tamanho dos arquivos.

Recomendação para o destino Vercel: avaliar a padronização em Next.js App Router + React + TypeScript, mantendo Supabase para Auth, Postgres e Storage. A adoção depende de uma prova em preview que valide OAuth, build, upload, rotas e ambiente local. Até essa prova, estabilizar o caminho atual sem misturar migração de runtime e entrega de funcionalidades. Se Cloudflare/Sites continuar sendo requisito real, registrar a decisão e manter verificação dos dois alvos.

Não atualizar versões nem remover Vinext, Nitro, Drizzle ou integrações de preview apenas por estarem presentes. Mapear dependências e uso antes; remover resíduos somente no pacote específico de simplificação de build.

### A02 — Fronteiras de responsabilidade

Organização sugerida, a aplicar gradualmente:

| Área | Responsabilidade |
| --- | --- |
| `app/` | Rotas, layouts, composição, limites de carregamento/erro e endpoints necessários |
| `features/auth`, `trips`, `bookings`, `itinerary`, `shopping`, `collaboration` | Componentes, formulários, casos de uso e consultas de cada funcionalidade |
| `components/ui/` | Botões, campos, diálogos, alertas e estados reutilizáveis |
| `lib/domain/` | Regras puras de valores, datas, períodos e permissões de apresentação |
| `lib/supabase/` | Clientes por ambiente, tipos gerados e adaptação de erros |
| `supabase/migrations/` | Fonte versionada do schema, constraints, grants, RLS e funções |
| `tests/` | Testes de domínio, banco, integração e jornadas críticas |

Componentes visuais não devem coordenar sequências de upload, exclusão e persistência. Acesso ao SDK deve ficar nos módulos de dados/casos de uso. Não importar internals de uma funcionalidade em outra: expor contratos pequenos. Extrair por responsabilidade, sem criar arquivos artificiais para cumprir limite de linhas.

### A03 — Acesso a dados e operações de servidor

CRUD simples pode continuar no cliente Supabase com sessão do usuário e RLS. Uma API intermediária para cada leitura não é requisito de segurança.

Usar funções transacionais do Postgres para alterações relacionadas exclusivamente no banco, como importação de hospedagens e mudanças de participantes. Usar servidor para tarefas privilegiadas, backup completo e operações que exijam segredos. Nunca encaminhar CRUD normal por uma chave administrativa para contornar RLS.

### A04 — Tipos e contratos

Gerar tipos TypeScript a partir do schema Supabase. Distinguir registro persistido, entrada de formulário e modelo de apresentação; reduzir coerções `as unknown as`. Valores formatados, totais e permissões visuais são derivados, não fontes alternativas de verdade.

Centralizar categoria, rótulo, ícone e cor; validar correspondência com os enums do banco. Mensagens de erro devem ter códigos estáveis para rede, indisponibilidade, sessão, permissão, conflito e validação, com tradução amigável na interface.

### A05 — Consultas, cache e navegação

Substituir o carregamento global por consultas por funcionalidade e viagem. Chaves de cache devem incluir usuário e viagem. Uma biblioteca como TanStack Query é uma opção, não obrigação; escolher uma única estratégia.

Atualizar apenas os recursos afetados por uma mutação. Ignorar respostas de sessão/viagem anteriores e cancelar leituras obsoletas quando possível. Limpar cache privado ao sair ou trocar de usuário. Renovação de token não deve recarregar toda a aplicação.

Gerar URLs assinadas de arquivos sob demanda e renová-las após expiração; não persistir URLs assinadas no banco como referência permanente. Carregar imagens fora da tela de forma adiada.

Adotar rotas como `/viagens/[tripId]/reservas` e `/viagens/[tripId]/roteiro`, com data, filtro e ordenação na URL. Voltar/avançar e recarregar devem preservar o contexto; IDs na URL nunca conferem autorização.

### A06 — Autenticação e disponibilidade

Definir estados: verificando sessão, autenticado, sem sessão e serviço indisponível. Toda operação deve finalizar o estado de espera com sucesso, erro ou tempo limite controlado. Falha 5xx/rede não deve aparecer como senha incorreta nem provocar logout automático de uma sessão válida.

Concentrar o processamento do callback OAuth em um único fluxo compatível com o runtime escolhido. Na eventual adoção de sessão no servidor, validar PKCE/cookies e sincronização de sessão; não transplantar parcialmente um exemplo de SSR para a arquitetura atual.

Validar retorno Google, e-mail/senha, confirmação e recuperação em local e produção. Definir allowlist de redirecionamento e validar destinos de retorno. Não registrar tokens, códigos OAuth, senhas ou URLs com credenciais. Log de erro deve conter código, operação e identificador de correlação, com dados sensíveis removidos.

Oferecer mensagem de indisponibilidade, botão de tentar novamente e preservação de rascunhos. Leituras podem ter poucas retentativas com espera crescente; gravações só podem ser repetidas automaticamente quando idempotentes. Uma consulta de saúde bem-sucedida não garante que o próximo login funcionará.

Documentar restauração operacional: verificar estado do projeto, se pausado usar `Resume project`, aguardar disponibilidade e testar acesso. Apenas abrir o dashboard não equivale a restaurar um projeto pausado. Não prometer operação ininterrupta no plano gratuito nem criar tráfego artificial como garantia de disponibilidade. [Referência: pausa de projetos Supabase](https://supabase.com/docs/guides/platform/free-project-pausing).

### A07 — Autorização e isolamento

Postgres/RLS é a autoridade final. Toda tabela exposta deve ter grants mínimos e políticas para cada operação necessária. Storage deve verificar acesso à viagem relacionada. Usuário externo e convite pendente não concedem leitura; viewer não grava; editor não altera propriedade nem gerencia participantes; proprietário gerencia a viagem.

Testar chamadas diretas com usuários distintos, não apenas esconder botões. Funções `SECURITY DEFINER` devem ser excepcionais, ter `search_path` seguro, verificar o autor e ter execução restrita. Views e RPCs novas também entram na revisão de autorização. [Referência: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

Papel administrativo é independente de proprietário de viagem. Não derivá-lo de e-mail enviado pelo navegador, localStorage ou metadados editáveis pelo usuário. Chaves administrativas nunca podem estar em variáveis públicas, bundles ou documentos de repasse.

### A08 — Gravações confiáveis e concorrência

Capturar a versão esperada quando o formulário é aberto; enviar essa mesma versão na edição. Se outra pessoa alterou o registro, preservar o rascunho e oferecer recarga/comparação. Não substituir silenciosamente a versão esperada pela que chegou em um refresh de fundo.

Criações importantes e importações devem aceitar uma chave de idempotência vinculada ao autor e à operação, com garantia de unicidade no banco. Repetir uma requisição após perda de conexão não pode criar outra reserva.

Sucesso significa confirmação da gravação. Falha no refresh posterior deve informar que o salvamento ocorreu e permitir atualizar a tela, sem incentivar nova criação. Exclusões/edições que afetem zero linhas não devem ser tratadas automaticamente como sucesso.

### A09 — Anexos e exclusões

Tratar arquivo e metadado como uma operação em etapas, pois Storage e Postgres não compartilham uma transação. Modelar estados persistidos equivalentes a `pending`, `ready`, `failed` e `pending_delete`; definir como retomar cada etapa e reconciliar inconsistências.

Para criação, a reserva pode permanecer salva se o comprovante falhar, com mensagem explícita e nova tentativa do anexo. Para exclusão, marcar a intenção e manter a autorização necessária até concluir a remoção dos objetos e metadados. Falha parcial deve ser recuperável; não apagar vínculos que tornem arquivos privados impossíveis de limpar.

Exibir nome, tamanho, miniatura/ícone, estado do envio, sucesso e falha por arquivo. Progresso percentual só quando a API realmente o fornecer. Ao reabrir, permitir visualizar, baixar, substituir e remover, com URLs temporárias renováveis.

Validar tamanho e tipos no cliente e no serviço/bucket; validar conteúdo real quando houver processamento no servidor. Não confiar apenas na extensão. Restringir URLs externas a protocolos permitidos e evitar executar conteúdo de anexos no contexto autenticado da aplicação. Limites de upload devem ser iguais na UI e no backend.

### A10 — Rascunhos e formulários

Aplicar a mesma política a viagens, reservas, roteiro e compras: preservar texto após erro, fechamento involuntário, troca de tela e recarga. Chave do rascunho: usuário, viagem, entidade e versão do formato; guardar horário de atualização e definir expiração.

Limpar no salvamento confirmado, descarte explícito ou logout. Ao fechar com alterações, permitir continuar depois ou descartar. Senhas/tokens não entram em rascunhos. Arquivos selecionados não sobrevivem automaticamente à recarga: explicar a necessidade de selecionar novamente, ou adotar persistência local de binários apenas como funcionalidade específica.

### A11 — Datas, horas e períodos

Datas civis como início/fim da viagem e noites de hospedagem usam `date`, sem conversão implícita para o fuso do navegador. Compromissos com hora precisam de fuso IANA do local; voos podem ter fusos diferentes na partida e chegada. Prazo exato de cancelamento exige instante e fuso de apresentação. Se houver apenas a data, exibir que o horário não foi informado.

Separar horário contratual da hospedagem de horário planejado pelo viajante: check-in disponível às 15h pode coexistir com chegada prevista às 19h; checkout limite às 11h não significa retorno à acomodação nesse horário. Não criar dois compromissos contraditórios na agenda por essa diferença.

Migração de timestamps atuais para datas/horas locais exige inventário e comparação de amostras; nunca truncar tudo automaticamente. Testar troca de fuso do dispositivo, virada de dia e horário de verão.

### A12 — Regras financeiras

Reservas continuam em BRL e milhas. Lista de compras já suporta BRL e USD; preservar essa capacidade e apresentar totais separados por moeda. Atualizar documentação que descreve múltiplas moedas como inteiramente ausentes. Não misturar compras ao custo da viagem sem vínculo explícito, nem somar USD com BRL.

Valores monetários são inteiros em centavos, milhas são inteiras e o custo do milheiro fica congelado por reserva. Fórmula: `arredondar(milhas × custo_do_milheiro_em_centavos / 1000) + taxas_em_centavos`. Arredondar uma vez no componente de milhas; validar limites antes de operações que possam perder precisão. Banco e interface precisam produzir o mesmo resultado.

Separar, na evolução do modelo, estado da reserva e situação do pagamento. Cancelar não implica recuperar o dinheiro: registrar valor reembolsado e custo retido. No dashboard, definir explicitamente custo estimado, equivalente econômico das milhas, desembolso registrado, pago e pendente. Valor desconhecido não deve virar zero.

Regra de agregação entregue nesta fatia: custo ativo conhecido menos reembolso
explicitamente informado; cancelado com reembolso informado contribui com o
custo remanescente (limitado a zero); cancelado sem reembolso conhecido fica
fora do custo líquido e expõe o valor original como pendente de confirmação.
Pagamento pendente/pago e prazo operacional são apresentados apenas para
reservas ativas. Desembolso e reembolso informados continuam como históricos
independentes. A comparação com orçamento usa centavos exatos, expõe quanto
resta ou excede e não divide por orçamento zero. Valores desconhecidos e
cancelamentos sem reembolso não são convertidos silenciosamente em zero.

Implementação local da primeira fatia: `bookings.payment_status` aceita
`unknown`, `pending` ou `paid`, enquanto `bookings.status` continua representando
o ciclo operacional. `refunded_amount_cents` é opcional; quando preenchido, o
custo líquido é derivado sem alterar o valor original. A segunda fatia adiciona
`disbursed_amount_cents` para registrar o dinheiro efetivamente desembolsado,
sem inferi-lo de uma reserva paga ou de uma emissão com milhas. Linhas antigas são
normalizadas a partir do status legado e cancelamentos permanecem com pagamento
não informado. A migration seguinte tornou explícita a representação de custo
desconhecido e mantém esses itens fora dos totais conhecidos, sem convertê-los
em zero.

Não introduzir rateio, câmbio automático ou carteira de milhas nesta fase. Um eventual extrato de pagamentos pode ser incremental, sem alterar o valor de emissões antigas.

### A13 — Roteiro como agenda utilizável

Cidade/etapa e hospedagem são entidades distintas. Permitir várias hospedagens na mesma cidade e revisitas à cidade em períodos diferentes. Não deduplicar etapas apenas pelo nome da cidade. Cada passeio, restaurante, loja ou supermercado deve ser uma atividade independente, editável, com horário opcional, categoria e localização.

Oferecer visão por cidade e visão por dia da viagem. A visão diária reúne atividades de todas as etapas e organiza por data/hora, desempate manual e identificador estável. Isso deve permitir ver saída de Alpine, passeio no parque e chegada a Fort Davis na mesma agenda. Ideias sem data ficam separadas dos compromissos agendados.

Preservar inicialmente o vínculo atual à etapa; a localização da atividade pode ser fora da cidade-base. Caso se adote vínculo direto da atividade à viagem, migrar de forma aditiva e garantir no banco que etapa, reserva e atividade pertencem à mesma viagem. Operações de mover atividade exigem fluxo específico, pois o schema atual protege `stop_id` contra alterações comuns.

Adicionar duração prevista, deslocamento estimado manual, prioridade e condição opcional. Alertar sobre sobreposição e tempo insuficiente; não impor trajetos inviáveis como agenda confirmada. Horários sugeridos precisam estar identificados como estimativas. Na primeira versão, não depender de API paga de roteamento.

Importar hospedagem em operação transacional e idempotente. Uma reserva importada representa um item com eventos de entrada/saída, não duas hospedagens. A unicidade atual `(stop_id, source_booking_id)` não evita importação da mesma reserva em outra etapa: revisar o escopo após diagnosticar duplicidades e definir a regra de negócio. Alterar a reserva deve sinalizar divergência no roteiro; atualizar os campos vinculados após revisão, preservando notas do viajante.

### A14 — Localização e referências

Persistir nome, endereço, país, coordenadas quando verificadas, referência da fonte, data de verificação e grau de precisão: confirmado ou aproximado. Endereço aproximado de anúncio não pode ser apresentado como entrada exata da hospedagem.

O botão padrão abre o local no Google Maps, por Place ID verificado quando disponível ou busca de nome + endereço. Não inserir origem da hospedagem. Endereços de trilhas devem apontar para o acesso/estacionamento correto quando verificado, não para o centro do parque.

Aplicar a regra também aos links antigos já persistidos, com inventário e revisão antes da migração. Links curtos não devem ser transformados por adivinhação. Não contratar Places/Geocoding apenas para gerar um link de pesquisa. Informações extraídas de comprovantes devem passar por prévia editável antes de gravar.

### A15 — Mobile e identidade visual

Preservar a identidade atual: cores, tipografia, espaçamento, cards e hierarquia. Consolidar tokens de cor, tamanho, espaçamento e estados; deixar estilos globais para base/tokens e usar estilos por componente para o restante.

Compartilhar um diálogo acessível, com foco controlado, Escape coerente, retorno de foco e proteção de rascunho. Categoria deve ser identificada por ícone e texto, não apenas cor. Campos precisam de rótulo, erro próximo e feedback de sucesso distinto de erro.

Validar 320, 390, 768 e 1440 px, teclado virtual, zoom e navegação por teclado. Botões principais com área mínima de 44 px e foco visível. Tabelas devem virar cards ou áreas explicitamente roláveis; não ocultar valores/anexos em mobile. Confirmar Safari/iOS e Chrome/Android em dispositivos reais antes de declarar compatibilidade completa.

### A16 — Backup e painel administrativo

Priorizar procedimento de backup e restauração antes do painel. Exportação de uma viagem e backup operacional completo são recursos diferentes. O primeiro pode respeitar RLS e ser oferecido ao proprietário; o segundo exige execução privilegiada, fora do navegador.

Backup completo deve abranger schema/migrations, dados e relacionamentos, arquivos do Storage, manifesto de integridade e inventário das configurações de Auth/OAuth/SMTP necessárias à recuperação. Definir tratamento de usuários/identidades com ferramentas suportadas; não prometer recuperar sessões existentes ou credenciais de provedores a partir de um dump comum. Backup de banco não contém automaticamente os arquivos do Storage. [Referência: backups Supabase](https://supabase.com/docs/guides/platform/backups).

Manter cópia cifrada fora do projeto, checksum, versão de formato e instruções de restauração. Proposta inicial: backup diário quando houver alterações e antes de migrations; sete cópias diárias e quatro semanais, ajustadas ao tamanho real e armazenamento gratuito disponível. Meta de perda máxima de 24h só vale com agendamento comprovado; tempo de restauração deve ser medido em ensaio.

Durante captura de banco + arquivos, usar janela sem alterações ou protocolo verificável de consistência e revisão do manifesto. Restaurar primeiro em ambiente isolado e conferir contagens, vínculos, arquivos, login e permissões com contas de teste. Nunca usar restauração em produção como primeiro teste.

Painel futuro: acesso administrativo validado no servidor, reautenticação para exportações completas, registro de quem solicitou, estado do trabalho e link de download temporário. Exportações grandes devem ser executadas em tarefa externa/local controlada; não presumir que uma função gratuita da Vercel possa executar `pg_dump` ou transferir todos os arquivos em uma requisição.

### A17 — Operação, testes e documentação

Adotar ambiente local Supabase com dados sintéticos para desenvolvimento e testes de autorização. Preview não deve apontar silenciosamente para produção. Segredos ficam em gerenciador de segredos ou configuração de ambiente; o documento local de repasse deve indicar onde obtê-los, sem reunir senhas e chaves em texto aberto. Nunca comitar backups privados.

Separar testes de domínio, integração de banco e navegador. Testes por busca de texto podem servir como verificações estruturais, mas não como prova de segurança, upload ou cálculo executado. Validar o artefato destinado à Vercel, não apenas `dist/server/index.js` do caminho Cloudflare.

CI deve executar instalação reproduzível, lint, tipos, testes relevantes e build de produção. Browser traces e screenshots só em falha e com retenção curta; não armazenar builds/backups permanentemente no GitHub Actions, considerando o histórico de limite de armazenamento. Publicação via integração Git da Vercel pode coexistir com CI; alinhar a promoção à aprovação dos checks para não publicar antes dos testes.

Documentar versão do schema, decisões arquiteturais, variáveis sem valores, comandos, fluxos homologados, incidentes e rollback. Mudanças aditivas de banco devem anteceder código dependente; remoções só em versão posterior. Rollback da interface não equivale a rollback de migration ou de dados.

## 4. Melhorias de produto propostas

| Prioridade | Melhoria | Resultado esperado |
| --- | --- | --- |
| P0 | Mensagens de indisponibilidade e recuperação de sessão | Usuário entende a falha e consegue retomar sem perder preenchimento |
| P0 | Rascunho consistente e confirmação real de salvamento | Falha de rede/refresh não duplica nem apaga registros |
| P0 | Fluxo recuperável de anexos e exclusões | Arquivo e metadado permanecem reconciliáveis |
| P0 | Backup com ensaio de restauração | Existe recuperação demonstrada dos dados e comprovantes |
| P1 | Agenda diária unificada com horários previstos e contratuais separados | Roteiro funciona nos dias com deslocamento e troca de hospedagem |
| P1 | Localização verificada e revisão de links existentes | Um toque abre o ponto correto, sem origem fixa |
| P1 | Orçamento versus custos, valores com centavos e reembolsos | Dashboard tem significado financeiro explícito |
| P1 | Busca e filtros reais por viagem, categoria, status e data | Reservas e atividades são encontradas rapidamente |
| P1 | Campos de fornecedor, confirmação, notas e política de cancelamento | Informações úteis da reserva ficam disponíveis sem abrir o PDF |
| P1 | Revogação/alteração de permissões e estado dos convites | Proprietário consegue administrar acesso com clareza |
| P2 | Exportação da viagem em planilha/documento com referências | Comparações futuras e consulta fora do sistema |
| P2 | Modo viagem com consulta offline escolhida pelo usuário | Roteiro continua consultável sem sinal, com indicação da última atualização |
| P2 | Alertas de cancelamento configuráveis | Prazos aparecem primeiro dentro do app; notificações externas dependem de autorização e entrega testada |
| P2 | Painel administrativo de backup e histórico de alterações | Operação assistida após o procedimento de backup estar validado |

Modo offline deve começar somente com leitura de dados selecionados, sem prometer sincronização de edições. Não armazenar PDFs privados, tokens e toda a resposta autenticada em cache indiscriminadamente. Definir limpeza por usuário, retenção e efeito da revogação: conteúdo já baixado não pode ser recolhido de um dispositivo sem conexão.

Histórico de alterações deve registrar autor, entidade, operação e data de forma não editável pelos membros comuns; limitar dados sensíveis e retenção. Histórico não substitui backup nem recuperação de arquivos.

## 5. Ordem de implementação e critérios de aceite

Implementar um pacote por vez; não agrupar reforma do build, reorganização de código e mudança financeira no mesmo conjunto de alterações.

| Pacote | Dependências | Entrega e critérios de aceite |
| --- | --- | --- |
| 0 — Referência e recuperação | Nenhuma | Inventário de schema/configuração; preservar mudanças locais; ensaio sintético de dados/arquivo restaurado em stack local isolada; registrar checks que já falham antes da implementação. Ensaio local multiusuário e ferramenta de captura/verificação cifrada concluídos; cópia offsite e restore de produção continuam fora desta validação |
| 1 — Confiabilidade P0 | 0 | Auth com limite de espera; rascunhos; versão capturada ao editar; gravação idempotente; anexos recuperáveis. Simular timeout antes/depois do commit, falha do upload/metadado/limpeza e edição em duas abas sem perda silenciosa |
| 2 — Isolamento de dados | 0, antes de liberar novas gravações | Matriz real com proprietário, editor, viewer, não membro e convite pendente; negar acesso cruzado e elevação de papel via REST/RPC/Storage |
| 3 — Modularização | Referência dos fluxos críticos de 1/2 | Extrair Auth, dados, reservas e demais módulos em etapas; cache por usuário/viagem; nenhuma regressão funcional; salvar item do roteiro não recarrega compras e arquivos de todas as viagens |
| 4 — Simplificação de runtime | 3; prova de compatibilidade | Decisão documentada por um caminho principal; build/preview equivalente à produção; OAuth, fontes, uploads e deep links aprovados. Se a prova falhar, manter runtime atual e registrar o motivo |
| 5 — Roteiro e navegação | 3 | Parcialmente entregue: parâmetros persistentes, agenda diária entre cidades, filtros por categoria/data/ordem, múltiplas hospedagens, importação idempotente e procedência de localização. Faltam QA visual/autenticado e refinamentos de verificação/rota descritos em “limitações conhecidas” |
| 6 — Financeiro e reservas | 3 | Em andamento: centavos/milhas, compatibilidade entre lista, edição e dashboard, comparação com orçamento e tratamento explícito de reembolsos/cancelamentos implementados e testados em lógica pura e em SSR sintético. Falta homologação visual autenticada e revisão dos casos reais; manter USD/BRL de compras separados |
| 7 — Conveniência P2 | 1–6 estabilizados | Exportação, offline, alertas e painel em entregas independentes, com critérios próprios de autorização e recuperação |

Critérios transversais obrigatórios:

1. `160.000 × R$ 12,50 / 1.000 + R$ 600 = R$ 2.600,00` na gravação, recarga, edição e dashboard; incluir arredondamento fracionário e limites seguros.
2. Viewer não consegue alterar dados nem anexos por chamada direta; usuário externo não obtém registros, arquivos nem URLs assinadas da viagem.
3. Falha de consulta não aparece como lista vazia, custo zero ou salvamento desfeito. Exibir o último dado válido como desatualizado quando apropriado.
4. Duplo clique, retentativa e duas abas não duplicam a mesma operação nem sobrescrevem edição alheia silenciosamente.
5. Recarregar depois de salvar comprova persistência; anexos podem ser visualizados/baixados após nova sessão autorizada.
6. Roteiro suporta duas acomodações na mesma cidade, revisita à cidade e mudança de cidade no mesmo dia, com ordem cronológica verificável.
7. Link salvo aponta para um lugar verificado ou claramente aproximado, sem origem fixada. Migração de links antigos não altera o destino.
8. Formulários continuam usáveis com teclado virtual e sem overflow horizontal nas larguras definidas; foco e contraste verificados.
9. Toda alteração de schema inclui migration nova, autorização, tipos e estratégia de compatibilidade/recuperação. Não editar migrations já aplicadas.
10. Cada entrega registra o que foi testado, em qual ambiente, evidências, limitações e procedimento de reversão. Sucesso de build não é homologação de login ou regras RLS.

## 6. Instruções de repasse ao modelo implementador

- Relê o estado do repositório e o schema do ambiente de teste: este documento é uma análise datada, não prova de que o código permaneceu igual.
- Preserve alterações locais e o design aprovado. Não execute limpeza automática de arquivos de configuração sem entender sua origem.
- Comece pelo pacote 0 e entregue incrementalmente. Ao trabalhar em cada pacote, use as regras A01–A17 e os critérios relevantes, sem tentar implementar todo o plano em uma única alteração.
- Não use as viagens reais para testes destrutivos. Faça inventário e prévia de alterações em dados existentes; não apague duplicidades aparentes sem resolver qual registro é o correto.
- Registre decisões de produto que alterem o significado dos números, da agenda ou das permissões. Novas migrations devem preservar dados históricos e relações.
- Não acrescente serviços pagos, automação de compra, APIs de localização cobradas ou infraestrutura administrativa privilegiada fora do escopo acordado.
- Atualize `docs/qa.md` e `docs/requisitos-mvp.md` conforme as entregas forem homologadas; mantenha pendências explícitas.
- Não iniciar workflows do GitHub Actions nem enviar artefatos/backups para eles sem necessidade e confirmação: a cota de armazenamento está próxima do limite. Executar validações localmente sempre que possível.
- A solicitação atual autoriza implementação incremental local conforme a
  seção 5. Não interpretar isso como autorização para aplicar migrations em
  produção ou publicar; ambos exigem homologação e solicitação explícita.

Referência adicional para a decisão de runtime: [opções oficiais de deployment do Next.js](https://nextjs.org/docs/app/getting-started/deploying). As escolhas de stack e sequência deste documento são recomendações arquiteturais para este projeto, não exigências dos fornecedores.
