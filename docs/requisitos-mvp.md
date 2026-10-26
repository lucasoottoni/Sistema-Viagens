# Partiu — requisitos do MVP

## Objetivo

Aplicação web responsiva para usuários organizarem viagens pessoais e familiares,
centralizando planejamento, reservas, custos, milhas, comprovantes e colaboração.

## Acesso

- Cadastro e login por e-mail/senha ou Google.
- Cada usuário enxerga apenas viagens próprias ou compartilhadas e convites destinados ao seu e-mail.
- O criador é o proprietário da viagem.
- O proprietário convida outro usuário já cadastrado pelo e-mail.
- O convite precisa ser aceito antes de liberar acesso.
- Permissões disponíveis: somente leitura ou edição.
- Apenas o proprietário pode gerenciar participantes e excluir a viagem.

## Viagens

- Nome, destinos, saída, chegada, descrição e estado.
- Estados: rascunho, planejando, confirmada, concluída e cancelada.
- Proprietários e editores podem alterar os dados; a propriedade da viagem não
  pode ser transferida por uma edição comum.
- Ao reduzir o período, reservas e cidades que ficariam fora das novas datas
  precisam ser ajustadas primeiro.
- Orçamento previsto e custo realizado em reais.
- Visões de viagens futuras, concluídas e compartilhadas.

## Reservas e despesas

- Categorias iniciais: voo, hospedagem, aluguel de carro, seguro, combustível,
  alimentação, passeio, transporte, pedágio, estacionamento, internet/chip,
  bagagem, visto e outros.
- Período, fornecedor, descrição, código de confirmação e observações.
- Estados financeiros: previsto, reservado, pago e cancelado.
- O estado operacional da reserva é separado do estado financeiro: pagamento
  não informado, pendente ou pago. Cancelar a reserva não confirma reembolso.
- Desembolso efetivo em reais é opcional e separado do custo equivalente; em
  reservas com milhas, pode representar apenas o dinheiro que saiu do bolso.
- Uma reserva pode ser cadastrada antes de o custo ser conhecido. Ela aparece
  como “Valor não informado” e não é somada como zero nos totais.
- Pagamento em reais ou milhas.
- Para milhas: quantidade, custo do milheiro na ocasião e taxas em reais.
- O valor equivalente de uma emissão é `milhas / 1000 × custo do milheiro + taxas`.
- Data limite de cancelamento gratuito, política de cancelamento e indicador de
  reembolso. O valor reembolsado é opcional e o custo original permanece
  preservado; quando conhecido, o sistema mostra também o custo líquido retido.
- Anexo opcional de comprovante em PDF, JPG ou PNG.

## Dashboard

- Total previsto, pago e pendente.
- Total de milhas utilizadas e equivalente financeiro.
- Custos por categoria.
- Reservas recentes.
- Alertas de prazos de cancelamento.
- Participantes e permissões.

## Roteiro

- Cada viagem possui uma sequência cronológica de cidades ou etapas.
- A chegada e a saída de cada cidade precisam estar dentro das datas da viagem.
- Cada cidade pode registrar estado/região, país e observações.
- Hospedagens ainda não vinculadas aparecem como sugestões de importação.
- A cidade é uma etapa do roteiro; a hospedagem é um item independente dentro
  dela. Assim, duas hospedagens na mesma cidade não se sobrescrevem.
- Antes de importar uma hospedagem, o usuário revisa a cidade; as datas de
  check-in e check-out, tipo, endereço e link de localização são aproveitados sem
  alterar a reserva original.
- Cada cidade aceita itens nas categorias hospedagem, restaurante, supermercado,
  loja/compras, ponto turístico, experiência, vida noturna, deslocamento e outros.
- Itens podem ter data, horário, status, nome do local, endereço, link de mapa,
  link externo, detalhes, duração estimada, deslocamento anterior e prioridade.
- A localização informa se é verificada, aproximada ou ainda não verificada e
  pode registrar a fonte da referência. Para marcar como verificada, o link do
  mapa precisa estar preenchido; isso não fixa uma origem para a rota.
- Links do Google Maps abrem somente o local pesquisado; a rota e o ponto de
  partida são escolhidos pelo usuário no momento da navegação.
- Ideias sem data aparecem depois dos compromissos programados.
- Proprietários e editores podem criar, alterar e excluir; leitores apenas
  consultam.

## Confiabilidade e recuperação

- Falhas temporárias de rede/Supabase são distintas de credenciais inválidas;
  operações pendentes têm tempo limite e opção de tentar novamente.
- Rascunhos locais de viagem, reserva, roteiro e compras são separados por
  usuário/escopo e removidos no logout. Senhas, tokens e arquivos selecionados
  não fazem parte deles.
- Edições usam a versão observada ao abrir o formulário. Criações retomáveis
  usam identificador idempotente para não duplicar um registro após resposta
  perdida.
- Anexos possuem estados de envio e remoção recuperáveis. A reserva continua
  salva se o anexo falhar, e o vínculo só é removido depois de confirmar a
  exclusão do arquivo.
- Esses requisitos foram implementados localmente em código e migrations
  aditivas; as migrations foram aplicadas e passaram pela matriz automatizada
  apenas no Supabase local isolado. Nenhuma foi aplicada remotamente. Consulte
  `docs/qa.md` para evidências e pendências.

## Fora do MVP

- Divisão de despesas entre viajantes.
- Câmbio automático ou soma de moedas diferentes no custo da viagem. A lista de
  compras pode registrar BRL e USD, mas os totais permanecem separados.
- Integração automática com companhias aéreas, hotéis ou bancos.
- Compra de produtos ou reservas dentro da aplicação.
- Aplicativos móveis nativos.

## Arquitetura atual e direção

- Interface em React e TypeScript. A ferramenta local usa Vinext/Vite com
  compatibilidade Next.js; a configuração também contém a integração
  Cloudflare, enquanto `build:vercel` compila com Nitro para Vercel.
- A produção é destinada à Vercel e usa Supabase para Auth, PostgreSQL e
  Storage privado. Não remover Vinext, Nitro, Vite, Cloudflare ou dependências
  Next.js antes de provar um runtime único em preview com OAuth, upload, rotas e
  desenvolvimento local.
- Segurança: Row Level Security em todas as tabelas expostas; o Storage privado
  deve validar a autorização da viagem e o estado do vínculo do anexo.
- Migrations são a fonte versionada do schema. As migrations
  `202609200001_mutation_idempotency.sql` e
  `202609200002_attachment_lifecycle.sql` foram aplicadas ao Supabase local
  isolado para validação, mas ainda não foram aplicadas a nenhum ambiente
  remoto.
- A decisão final de runtime e uma homologação completa da versão atual ainda
  estão pendentes; sucesso de build não comprova Auth, RLS ou Storage.
