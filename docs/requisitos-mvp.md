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
- Pagamento em reais ou milhas.
- Para milhas: quantidade, custo do milheiro na ocasião e taxas em reais.
- O valor equivalente de uma emissão é `milhas / 1000 × custo do milheiro + taxas`.
- Data limite de cancelamento gratuito, política de cancelamento e indicador de
  reembolso.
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
  link externo e detalhes.
- Links do Google Maps abrem somente o local pesquisado; a rota e o ponto de
  partida são escolhidos pelo usuário no momento da navegação.
- Ideias sem data aparecem depois dos compromissos programados.
- Proprietários e editores podem criar, alterar e excluir; leitores apenas
  consultam.

## Fora do MVP

- Divisão de despesas entre viajantes.
- Múltiplas moedas e câmbio.
- Integração automática com companhias aéreas, hotéis ou bancos.
- Compra de produtos ou reservas dentro da aplicação.
- Aplicativos móveis nativos.

## Arquitetura alvo

- Interface: Next.js, React e TypeScript.
- Autenticação, PostgreSQL e arquivos: Supabase Free.
- Segurança: Row Level Security em todas as tabelas expostas.
- Hospedagem inicial: Cloudflare; a interface permanece compatível com migração
  futura para Vercel. A produção atual usa Vercel com build Nitro.
