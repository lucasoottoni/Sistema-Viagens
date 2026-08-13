# QA do Partiu

Este documento separa o que foi realmente validado do que ainda não deve ser
considerado pronto.

## Verificação automatizada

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

## Verificação manual no navegador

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
  check-out às 11:00, vínculo à reserva original e link de rota;
- RLS habilitado e quatro políticas ativas em cada tabela do roteiro.

## Ainda não homologado como pronto

- edição de viagens com persistência real em uma sessão autenticada no navegador;
- exclusão de reservas;
- fluxo positivo completo de convite com uma segunda conta;
- filtros de viagens encerradas e compartilhadas em sessão autenticada;
- busca e notificações;
- comparativo entre orçamento inicial e custos já mapeados;
- campos complementares de reserva: fornecedor, código de confirmação,
  observações e política textual de cancelamento;
- matriz em aparelhos físicos e navegadores além do Chrome.
- revisão e importação de cidades sugeridas por hospedagens;
- perfis editor e somente leitura no roteiro;
- layout do roteiro em desktop e no viewport móvel de 390 × 844.

Controles visuais dessas funcionalidades permanecem desabilitados enquanto não
há implementação correspondente.
