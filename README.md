# Partiu

Sistema pessoal e familiar para organizar viagens, reservas, custos em reais ou
milhas, comprovantes e colaboração entre viajantes.

## Stack

- React 19 + Next/Vinext
- Supabase Auth, Postgres, Row Level Security e Storage
- Login por e-mail/senha e Google OAuth
- Estrutura compatível com hospedagem futura em Vercel ou OpenAI Sites

## Funcionalidades do MVP

- cadastro e autenticação de usuários;
- criação e listagem de viagens;
- reservas e despesas por categoria;
- pagamentos em reais ou milhas, incluindo custo do milheiro e taxas;
- comprovantes opcionais em PDF, JPG ou PNG;
- ordenação de reservas por data, tipo ou valor;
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

O projeto Supabase `Partiu Viagens` já recebeu as quatro migrações.

## Verificação

```bash
npm run lint
npm test
```

`npm test` inclui o build de produção, validações de viagens e reservas, o shell
renderizado, a integração de autenticação, o Storage e as proteções principais
do banco. A matriz executada e as lacunas ainda não homologadas estão em
[`docs/qa.md`](docs/qa.md).
