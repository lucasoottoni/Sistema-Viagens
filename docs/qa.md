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
- typecheck integral do cliente, compatibilidade Cloudflare/Vinext e build Nitro
  para Vercel;
- auditoria de dependências com zero vulnerabilidades conhecidas;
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

No Supabase remoto, as 17 migrations locais/remotas ficaram alinhadas e
`db lint --linked --schema public` não encontrou erro de schema.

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

## Ainda não homologado como pronto

- edição de viagens com persistência real em uma sessão autenticada no navegador;
- exclusão de reservas;
- fluxo positivo completo de convite com uma segunda conta;
- filtros de viagens encerradas e compartilhadas em sessão autenticada;
- busca e notificações;
- comparativo entre orçamento inicial e custos já mapeados;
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
