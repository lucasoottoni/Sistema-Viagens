# Partiu

Sistema pessoal e familiar para organizar viagens, reservas, custos em reais ou
milhas, comprovantes e colaboração entre viajantes.

## Stack

- React 19 + Next/Vinext
- Supabase Auth, Postgres, Row Level Security e Storage
- Login por e-mail/senha e Google OAuth
- Estrutura compatível com Vercel, OpenAI Sites e execução local

## Funcionalidades do MVP

- cadastro e autenticação de usuários;
- criação, edição, exclusão e filtros de viagens por estado/compartilhamento;
- reservas e despesas por categoria;
- pagamentos em reais ou milhas, incluindo custo do milheiro e taxas;
- comprovantes opcionais em PDF, JPG ou PNG;
- ordenação de reservas por data, tipo ou valor;
- roteiro por cidade, com restaurantes, lojas, atrações, links, mapas e notas;
- sugestão de cidades a partir dos períodos das hospedagens;
- prazo de cancelamento gratuito;
- convite por e-mail com permissão de visualização ou edição;
- dashboard responsivo de custos e categorias.

O levantamento completo e as decisões de escopo ficam em
[`docs/requisitos-mvp.md`](docs/requisitos-mvp.md).

## Desenvolvimento local

Requer Node.js `>=22.13.0`.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Preencha `.env.local` com a URL e a chave pública do projeto Supabase:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

O ambiente local já usado neste workspace possui essas variáveis. O arquivo
`.env.local` é ignorado pelo Git.

## Banco de dados

As migrações estão em `supabase/migrations/`:

- `202607260001_initial_schema.sql`: esquema completo, políticas RLS e bucket;
- `202607260002_security_hardening.sql`: privilégios mínimos, convite seguro por
  RPC e proteção de perfis;
- `202607260003_booking_update_integrity.sql`: proteção de autoria, concorrência
  e valores durante a edição;
- `202607260004_attachment_storage_hardening.sql`: políticas e integridade do
  Storage de comprovantes.
- `202607270001_booking_external_url.sql`: links externos nas reservas;
- `202607280001_itinerary.sql`: cidades, itens de roteiro, validações, RLS e
  vínculo opcional com hospedagens;
- `202607290001_shopping.sql` e `202607290002_shopping_currency.sql`: listas de
  compras, imagens privadas, fontes e moedas;
- `202608110001_trip_edit_integrity.sql`: protege propriedade e datas do roteiro
  durante a edição de viagens;
- `202608120001` a `202608120003`: hospedagem como item do roteiro;
- `202608130001_integrity_invites_and_periods.sql`: congela e-mail do perfil,
  expira convites e impede reservas/itens fora do período.
- `202608230001` a `202608230003`: privilégios mínimos, respostas de convite
  protegidas, integridade de registros e escrita de participantes somente pelos
  fluxos auditados de criação/aceite.

Consulte `AI_PROJECT_CONTEXT.local.md` para saber quais migrações já foram
aplicadas no projeto Supabase conectado.

## Verificação

```bash
npm run lint
npm run typecheck
npm test
npm run build:vercel
```

`npm test` já inclui o typecheck, o build de produção, validações de viagens, reservas e roteiro,
o shell renderizado, a integração de autenticação, o Storage e as proteções
principais do banco. A matriz executada e as lacunas ainda não homologadas estão em
[`docs/qa.md`](docs/qa.md).

## Backup operacional (fora do navegador)

O backup completo não fica exposto no painel da aplicação. Com `pg_dump`, a
chave administrativa do Supabase e uma passphrase armazenadas apenas no
ambiente local, gere um artefato cifrado:

```bash
export PARTIU_BACKUP_DATABASE_URL='postgresql://...'
export PARTIU_BACKUP_SUPABASE_URL='https://seu-projeto.supabase.co'
export PARTIU_BACKUP_SERVICE_ROLE_KEY='não coloque este valor no repositório'
export PARTIU_BACKUP_PASSPHRASE='uma frase longa, guardada fora do Git'
export PARTIU_BACKUP_ALLOW_REMOTE=1
npm run backup:create -- --confirm CREATE_ENCRYPTED_BACKUP --output /caminho/seguro/partiu.partiu-backup
npm run backup:verify -- --input /caminho/seguro/partiu.partiu-backup
```

O comando é somente leitura, não sobrescreve arquivos, não faz upload offsite e
não exporta senhas, hashes, sessões ou tokens. Faça a cópia cifrada fora do
projeto e ensaie a restauração primeiro em ambiente isolado; os limites e o
procedimento estão em [`docs/qa.md`](docs/qa.md).
