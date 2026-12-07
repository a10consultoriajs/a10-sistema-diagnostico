// Gera docs/schema.sql (PostgreSQL / Supabase) a partir de js/schema.js.
// Uso: node tools/gen-schema.mjs
import { SCHEMA, columnsOf } from '../js/schema.js';
import { writeFileSync } from 'fs';

const TYPES = { text: 'text', int: 'integer', num: 'numeric', date: 'date', time: 'time', ts: 'timestamptz', bool: 'boolean', json: 'jsonb' };
const out = [];
const w = (s = '') => out.push(s);

w('-- =====================================================================');
w('-- FAZENDA MAR DE ROSAS — Banco de dados do servidor de sincronização');
w('-- PostgreSQL 14+ / Supabase. Gerado por tools/gen-schema.mjs a partir de js/schema.js');
w('-- NÃO edite à mão: altere js/schema.js e gere novamente.');
w('--');
w('-- Como usar no Supabase: SQL Editor → cole este arquivo → Run.');
w('-- Depois crie, em Authentication → Users, o usuário (e-mail/senha) de sincronização.');
w('--');
w('-- Observações de projeto:');
w('--  * Chaves primárias são UUID em texto, geradas no aparelho (funciona offline).');
w('--  * Relacionamentos (colunas *_id) são documentados com COMMENT e indexados. A integridade');
w('--    é garantida pelo aplicativo: aparelhos offline podem enviar registros relacionados em');
w('--    ordens diferentes, então o servidor não bloqueia por chave estrangeira.');
w('--  * Nada é apagado: exclusões são lógicas (deleted_at). A política RLS não permite DELETE.');
w('--  * "extra" guarda campos futuros sem precisar alterar o banco.');
w('--  * Conflitos: vence a versão com updated_at mais recente (gatilho fmr_before_write).');
w('-- =====================================================================');
w();
w(`create or replace function fmr_before_write() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at is not null and old.updated_at is not null and new.updated_at < old.updated_at then
    return null; -- mantém a versão mais recente já gravada
  end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;`);
w();

const refs = [];
for (const [t, def] of Object.entries(SCHEMA)) {
  w(`-- ${def._doc}`);
  w(`create table if not exists ${t} (`);
  const lines = [];
  for (const c of columnsOf(t)) {
    const [type, mod] = def[c].split(' ');
    let sql = `  ${c.padEnd(22)} ${TYPES[type] || 'text'}`;
    if (mod === 'pk') sql += ' primary key';
    if (type === 'ref') refs.push([t, c, mod]);
    if (c === 'is_demo') sql += ' default false';
    lines.push(sql);
  }
  lines.push(`  ${'extra'.padEnd(22)} jsonb`);
  lines.push(`  ${'synced_at'.padEnd(22)} timestamptz not null default clock_timestamp()`);
  w(lines.join(',\n'));
  w(');');
  // rodar o SQL de novo em um banco existente acrescenta as colunas novas
  for (const c of columnsOf(t)) { const [type] = def[c].split(' '); if (def[c] !== 'text pk') w(`alter table ${t} add column if not exists ${c} ${TYPES[type] || 'text'};`); }
  w(`alter table ${t} add column if not exists extra jsonb;`);
  w(`comment on table ${t} is '${def._doc.replace(/'/g, "''")}';`);
  w(`create index if not exists ${t}_synced_at_idx on ${t} (synced_at);`);
  for (const c of columnsOf(t)) {
    const [type, mod] = def[c].split(' ');
    if (mod === 'unique') w(`create ${c === 'username' ? 'unique ' : ''}index if not exists ${t}_${c}_idx on ${t} (${c})${c === 'username' ? ' where deleted_at is null' : ''};`);
  }
  if (columnsOf(t).includes('date')) w(`create index if not exists ${t}_date_idx on ${t} (date);`);
  w(`drop trigger if exists ${t}_before_write on ${t};`);
  w(`create trigger ${t}_before_write before insert or update on ${t} for each row execute function fmr_before_write();`);
  w(`alter table ${t} enable row level security;`);
  w(`drop policy if exists ${t}_read on ${t};`);
  w(`drop policy if exists ${t}_insert on ${t};`);
  w(`drop policy if exists ${t}_update on ${t};`);
  w(`create policy ${t}_read on ${t} for select to authenticated using (true);`);
  w(`create policy ${t}_insert on ${t} for insert to authenticated with check (true);`);
  w(`create policy ${t}_update on ${t} for update to authenticated using (true) with check (true);`);
  w();
}
w('-- ---------------------------------------------------------------------');
w('-- Relacionamentos (chaves estrangeiras lógicas)');
w('-- ---------------------------------------------------------------------');
for (const [t, c, target] of refs) {
  w(`comment on column ${t}.${c} is 'FK → ${target}.id';`);
  w(`create index if not exists ${t}_${c}_idx on ${t} (${c});`);
}
w();
w('-- Leitura/escrita apenas para usuários autenticados (a chave anon sozinha não acessa nada).');
w(`grant select, insert, update on all tables in schema public to authenticated;`);
w(`revoke all on all tables in schema public from anon;`);
w();

// ---------------------------------------------------------------------------------------------
// Sincronização automática: o aparelho entra com usuário e senha do próprio sistema.
// O servidor confere o hash da senha (o mesmo da tabela users), devolve uma chave do aparelho
// e só aceita leitura/escrita por estas funções com uma chave válida de um usuário ativo.
// ---------------------------------------------------------------------------------------------
const tableList = Object.keys(SCHEMA).map(t => `'${t}'`).join(', ');
w(`-- ---------------------------------------------------------------------`);
w(`-- Sincronização automática (login com usuário e senha do sistema)`);
w(`-- ---------------------------------------------------------------------`);
w(`create table if not exists device_tokens (
  token       text primary key,
  user_id     text not null,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz
);
comment on table device_tokens is 'Chaves de acesso dos aparelhos (uma por login). Só as funções fmr_* leem esta tabela.';
create table if not exists login_attempts (
  username    text primary key,
  fails       integer not null default 0,
  last_fail   timestamptz
);
comment on table login_attempts is 'Tentativas de login erradas, para bloquear tentativa e erro.';
alter table device_tokens enable row level security;
alter table login_attempts enable row level security;
revoke all on device_tokens, login_attempts from anon, authenticated;

-- Usuário dono de uma chave válida (usuário ativo), ou null
create or replace function fmr_token_user(p_token text) returns text
language sql stable security definer set search_path = public as $$
  select d.user_id from device_tokens d join users u on u.id = d.user_id
   where d.token = p_token and coalesce(u.active, false) and u.deleted_at is null
$$;

-- Sal da senha do usuário (para o aparelho calcular o mesmo hash PBKDF2 que fica gravado)
create or replace function fmr_login_salt(p_username text) returns text
language sql stable security definer set search_path = public as $$
  select password_salt from users
   where lower(username) = lower(trim(p_username)) and coalesce(active, false) and deleted_at is null
   order by updated_at desc nulls last limit 1
$$;

-- Confere o hash da senha e devolve uma chave para o aparelho. Bloqueio crescente após 5 erros.
create or replace function fmr_login(p_username text, p_hash text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_name text := lower(trim(p_username));
  v_att login_attempts;
  v_user users;
  v_token text;
begin
  select * into v_att from login_attempts where username = v_name;
  if found and v_att.fails >= 5
     and v_att.last_fail > now() - least(interval '1 minute' * power(2, v_att.fails - 5), interval '1 day') then
    raise exception 'fmr: muitas tentativas';
  end if;
  select * into v_user from users
   where lower(username) = v_name and coalesce(active, false) and deleted_at is null
   order by updated_at desc nulls last limit 1;
  if not found or v_user.password_hash is distinct from p_hash then
    insert into login_attempts as la (username, fails, last_fail) values (v_name, 1, now())
      on conflict (username) do update set fails = la.fails + 1, last_fail = now();
    return null;
  end if;
  delete from login_attempts where username = v_name;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into device_tokens (token, user_id) values (v_token, v_user.id);
  return json_build_object('token', v_token, 'user_id', v_user.id);
end $$;

-- Envia linhas de uma tabela (o gatilho fmr_before_write mantém a versão mais recente)
create or replace function fmr_push(p_token text, p_table text, p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v_set text; v_n integer;
begin
  if fmr_token_user(p_token) is null then raise exception 'fmr: acesso negado' using errcode = '28000'; end if;
  if not (p_table = any (array[${tableList}])) then raise exception 'fmr: tabela invalida %', p_table; end if;
  -- mesmo login criado em outro aparelho antes de sincronizar: vale o que chega agora (o antigo é excluído)
  if p_table = 'users' then
    update users u set deleted_at = now(), active = false, updated_at = now()
      from jsonb_to_recordset(p_rows) as n(id text, username text, deleted_at timestamptz)
     where lower(u.username) = lower(n.username) and u.id <> n.id and u.deleted_at is null and n.deleted_at is null;
  end if;
  select string_agg(format('%I = excluded.%I', column_name, column_name), ', ' order by ordinal_position) into v_set
    from information_schema.columns
   where table_schema = 'public' and table_name = p_table and column_name not in ('id', 'synced_at');
  execute format('insert into %I select * from jsonb_populate_recordset(null::%I, $1) on conflict (id) do update set %s',
                 p_table, p_table, v_set) using p_rows;
  get diagnostics v_n = row_count;
  update device_tokens set last_seen = now() where token = p_token;
  return v_n;
end $$;

-- Recebe as linhas alteradas desde p_since (ordenadas por synced_at)
create or replace function fmr_pull(p_token text, p_table text, p_since timestamptz, p_limit integer default 1000) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if fmr_token_user(p_token) is null then raise exception 'fmr: acesso negado' using errcode = '28000'; end if;
  if not (p_table = any (array[${tableList}])) then raise exception 'fmr: tabela invalida %', p_table; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by t.synced_at), ''[]''::jsonb)
                    from (select * from %I where synced_at > $1 order by synced_at limit $2) t', p_table)
     into v using p_since, least(greatest(coalesce(p_limit, 1000), 1), 1000);
  return v;
end $$;

-- Primeiro aparelho a entrar pelo login (nenhuma chave de aparelho criada ainda): este aparelho vira a
-- referência da fazenda. O usuário dele é gravado no servidor (registros antigos com o mesmo login
-- são excluídos) e ele recebe a chave; em seguida envia os seus dados. Depois disso, não faz mais nada.
create or replace function fmr_claim(p_user jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v_user users; v_set text; v_token text;
begin
  perform pg_advisory_xact_lock(hashtext('fmr_claim'));
  if exists (select 1 from device_tokens) then return null; end if;
  v_user := jsonb_populate_record(null::users, p_user);
  if v_user.id is null or coalesce(v_user.username, '') = '' or coalesce(v_user.password_hash, '') = ''
     or not coalesce(v_user.active, false) or v_user.deleted_at is not null then
    raise exception 'fmr: usuario invalido';
  end if;
  v_user.updated_at := now();
  update users set deleted_at = now(), active = false, updated_at = now()
   where lower(username) = lower(v_user.username) and id <> v_user.id and deleted_at is null;
  select string_agg(format('%I = excluded.%I', column_name, column_name), ', ' order by ordinal_position) into v_set
    from information_schema.columns
   where table_schema = 'public' and table_name = 'users' and column_name not in ('id', 'synced_at');
  execute format('insert into users select * from jsonb_populate_record(null::users, $1) on conflict (id) do update set %s', v_set)
    using to_jsonb(v_user);
  delete from login_attempts where username = lower(v_user.username);
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into device_tokens (token, user_id) values (v_token, v_user.id);
  return json_build_object('token', v_token, 'user_id', v_user.id);
end $$;

revoke all on function fmr_token_user(text) from public, anon, authenticated;
revoke all on function fmr_login_salt(text), fmr_login(text, text), fmr_push(text, text, jsonb), fmr_pull(text, text, timestamptz, integer), fmr_claim(jsonb) from public;
grant execute on function fmr_login_salt(text), fmr_login(text, text), fmr_push(text, text, jsonb), fmr_pull(text, text, timestamptz, integer), fmr_claim(jsonb) to anon, authenticated;`);
writeFileSync(new URL('../docs/schema.sql', import.meta.url), out.join('\n') + '\n');
console.log('docs/schema.sql gerado:', Object.keys(SCHEMA).length, 'tabelas,', refs.length, 'relacionamentos');
