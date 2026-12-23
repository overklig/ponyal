-- ПОНЯЛ? account and classroom schema
-- Run in Supabase SQL Editor. Passwords are handled by Supabase Auth, never stored here.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null default 'student' check (role in ('student','teacher')),
  created_at timestamptz not null default now()
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  subject text not null,
  class_name text not null,
  join_code text not null unique check (join_code ~ '^[A-Z]{3}[0-9]{3}$'),
  is_open boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.lesson_members (
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (lesson_id, student_id)
);

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  understanding smallint not null check (understanding between 1 and 5),
  created_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 2000),
  teacher_answer text not null default '',
  answered_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists lessons_owner_idx on public.lessons(owner_id, created_at desc);
create index if not exists lesson_members_student_idx on public.lesson_members(student_id, joined_at desc);
create index if not exists questions_student_idx on public.questions(student_id, created_at desc);
create index if not exists responses_lesson_idx on public.responses(lesson_id, created_at desc);

-- Security-definer helpers avoid recursive RLS checks between lessons and memberships.
create or replace function public.is_teacher()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'teacher');
$$;
create or replace function public.owns_lesson(target_lesson uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.lessons l where l.id = target_lesson and l.owner_id = (select auth.uid()));
$$;

create or replace function public.create_profile_for_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, display_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    case when new.raw_user_meta_data ->> 'signup_role' = 'teacher' then 'teacher' else 'student' end
  );
  return new;
end;
$$;
drop trigger if exists ponyal_auth_user_created on auth.users;
create trigger ponyal_auth_user_created after insert on auth.users
for each row execute function public.create_profile_for_auth_user();

create or replace function public.join_lesson_by_code(input_code text)
returns table(lesson_id uuid, title text, subject text, class_name text)
language plpgsql security definer set search_path = '' as $$
declare found_lesson public.lessons%rowtype;
begin
  if (select auth.uid()) is null then raise exception 'Sign in required'; end if;
  select * into found_lesson from public.lessons l
    where l.join_code = upper(trim(input_code)) and l.is_open;
  if not found then raise exception 'Lesson code not found'; end if;
  insert into public.lesson_members(lesson_id, student_id)
    values(found_lesson.id, (select auth.uid())) on conflict do nothing;
  return query select found_lesson.id, found_lesson.title, found_lesson.subject, found_lesson.class_name;
end;
$$;
revoke all on function public.join_lesson_by_code(text) from public;
grant execute on function public.join_lesson_by_code(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_members enable row level security;
alter table public.responses enable row level security;
alter table public.questions enable row level security;

-- Registration sets the initial role; existing accounts cannot update it.
create policy "profile read own" on public.profiles for select to authenticated using (id = (select auth.uid()));
grant select on public.profiles to authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;

grant select, insert, update, delete on public.lessons, public.lesson_members, public.responses, public.questions to authenticated;

drop policy if exists "lesson read own or joined" on public.lessons;
create policy "lesson read own or joined" on public.lessons for select to authenticated
using (owner_id = (select auth.uid()) or exists(select 1 from public.lesson_members m where m.lesson_id = id and m.student_id = (select auth.uid())));
create policy "teacher creates lessons" on public.lessons for insert to authenticated
with check (owner_id = (select auth.uid()) and (select public.is_teacher()));
create policy "teacher updates own lessons" on public.lessons for update to authenticated
using (owner_id = (select auth.uid()) and (select public.is_teacher()))
with check (owner_id = (select auth.uid()) and (select public.is_teacher()));
create policy "teacher deletes own lessons" on public.lessons for delete to authenticated
using (owner_id = (select auth.uid()) and (select public.is_teacher()));

create policy "member or owner reads memberships" on public.lesson_members for select to authenticated
using (student_id = (select auth.uid()) or (select public.owns_lesson(lesson_id)));

create policy "student reads own responses and teacher reads lesson responses" on public.responses for select to authenticated
using (student_id = (select auth.uid()) or (select public.owns_lesson(lesson_id)));
create policy "student adds own response to joined lesson" on public.responses for insert to authenticated
with check (student_id = (select auth.uid()) and exists(select 1 from public.lesson_members m where m.lesson_id = responses.lesson_id and m.student_id = (select auth.uid())));

create policy "student reads own questions teacher reads lesson questions" on public.questions for select to authenticated
using (student_id = (select auth.uid()) or (select public.owns_lesson(lesson_id)));
create policy "student asks in joined lesson" on public.questions for insert to authenticated
with check (student_id = (select auth.uid()) and exists(select 1 from public.lesson_members m where m.lesson_id = questions.lesson_id and m.student_id = (select auth.uid())));
create policy "teacher answers questions for own lessons" on public.questions for update to authenticated
using ((select public.owns_lesson(lesson_id)))
with check ((select public.owns_lesson(lesson_id)));
create policy "student removes own question" on public.questions for delete to authenticated
using (student_id = (select auth.uid()));

-- Teacher account promotion (run once per teacher after creating their Auth account):
-- update public.profiles p set role = 'teacher'
-- from auth.users u where p.id = u.id and u.email = 'teacher@example.com';
