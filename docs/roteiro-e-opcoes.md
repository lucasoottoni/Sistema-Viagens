# Roteiro e opções da cidade

Implementado localmente em 25/10/2026. Ainda não publicado em produção e sem sincronização dos registros reais da viagem.

## Comportamento

- Roteiro: atividades com data, horário aproximado opcional, visualização por cidade ou agenda diária e aviso importante destacado no cartão.
- Opções da cidade: lojas, mercados, restaurantes e outras possibilidades, filtráveis por cidade, categoria e dia. Podem valer para toda a estadia ou apenas uma data, sem ocupar horário na agenda.
- Incluir no roteiro e voltar para opções editam o mesmo registro, preservando endereço, links e observações. Ao incluir uma opção, o usuário escolhe o horário; horários antigos de opções não são reaproveitados.
- A mudança de viagem limpa o filtro de cidade, evitando mostrar uma cidade da viagem anterior.
- Controles de edição respeitam a permissão existente. Hospedagens mantêm a apresentação e o tratamento anteriores.

## Compatibilidade dos dados

O status existente `idea` identifica opções, inclusive registros antigos com data. Registros sem data também aparecem entre as opções. Não há migração automática de atividades antigas: a futura conciliação decidirá quais registros devem passar a `idea`.

Nenhuma tabela ou coluna foi adicionada. Avisos são serializados no começo de `details` com um bloco Markdown `> [!IMPORTANT]`; o formulário separa esse bloco das observações e o cartão o apresenta visualmente. Textos antigos sem esse bloco permanecem intactos. A gravação de opções remove `planned_time`, preservando uma eventual data de disponibilidade.

As atualizações mantêm a verificação de versão existente (`updated_at`) e o mesmo identificador. A leitura e a separação visual não alteram registros.

## Validação

- 85 testes de roteiro, opções, cartões, formulário, agenda e exportação passaram.
- Typecheck focado nas alterações passou.
- Build Vercel passou com o carregador nativo da configuração Vite.
- Conferência no Chrome com dados fictícios: incluir e devolver opção sem duplicar; aviso destacado; agenda sem opções; apresentação em celular sem rolagem horizontal.
- O typecheck completo encontra um problema anterior em `features/trips/mutations.ts`: o tipo `typeof supabase` referencia um nome não importado. Não faz parte desta implementação.

Validação executada em cópia temporária com dependências limpas, pois há arquivos de dependências locais sob demanda do iCloud. A prévia não grava no Supabase real.

## Próxima etapa

Conciliar os registros reais com `/Users/lucasottoni/Documents/Viagem ao Texas/roteiro-amarillo-santiago.md`, fonte do roteiro confirmado. Big Bend deve seguir seus detalhes. Classificar sugestões como opções, preencher os horários aproximados e avisos dos itens confirmados e evitar duplicações. Nenhum desses registros foi alterado nesta etapa.

O repositório já continha alterações não publicadas de outros trabalhos; esta implementação foi preservada no checkout sem commit ou implantação em lote.
