-- Apply after schema.sql to the existing classroom project.
begin;
drop policy if exists "ponyal owner deletes question" on public.questions;
create policy "ponyal owner deletes question" on public.questions
for delete to authenticated using (public.owns_lesson(lesson_id));

revoke update, insert on public.questions from authenticated;
grant update (teacher_answer), insert (lesson_id,student_id,body) on public.questions to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('question-photos','question-photos',false,3000000,array['image/jpeg','image/png'])
on conflict(id) do update set allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "ponyal photo upload" on storage.objects;
create policy "ponyal photo upload" on storage.objects for insert to authenticated
with check (
  bucket_id='question-photos' and (storage.foldername(name))[2]=auth.uid()::text
  and exists(select 1 from public.lesson_members m
    where m.student_id=auth.uid() and m.lesson_id::text=(storage.foldername(name))[1])
);
drop policy if exists "ponyal photo read" on storage.objects;
create policy "ponyal photo read" on storage.objects for select to authenticated
using (
  bucket_id='question-photos' and (
    (storage.foldername(name))[2]=auth.uid()::text or
    exists(select 1 from public.lessons l
      where l.owner_id=auth.uid() and l.id::text=(storage.foldername(name))[1])
  )
);
drop policy if exists "ponyal photo delete" on storage.objects;
create policy "ponyal photo delete" on storage.objects for delete to authenticated
using (
  bucket_id='question-photos' and (
    (storage.foldername(name))[2]=auth.uid()::text or
    exists(select 1 from public.lessons l
      where l.owner_id=auth.uid() and l.id::text=(storage.foldername(name))[1])
  )
);
drop policy if exists "ponyal teacher reply upload" on storage.objects;
create policy "ponyal teacher reply upload" on storage.objects for insert to authenticated
with check (
  bucket_id='question-photos'
  and exists (
    select 1 from public.questions q join public.lessons l on q.lesson_id=l.id
    where l.owner_id=(select auth.uid())
      and l.id::text=(storage.foldername(objects.name))[1]
      and q.student_id::text=(storage.foldername(objects.name))[2]
  )
);
drop policy if exists "student removes own question" on public.questions;

create table if not exists public.hidden_student_answers (
  question_id uuid not null references public.questions(id) on delete cascade,
  student_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  primary key (student_id, question_id)
);
create index if not exists hidden_student_answers_question_idx
on public.hidden_student_answers (question_id);
alter table public.hidden_student_answers enable row level security;
revoke all on public.hidden_student_answers from public, anon, authenticated;
grant select, insert on public.hidden_student_answers to authenticated;

drop policy if exists "students read own hidden answers" on public.hidden_student_answers;
create policy "students read own hidden answers" on public.hidden_student_answers
for select to authenticated using (student_id = (select auth.uid()));

drop policy if exists "students hide own answered questions" on public.hidden_student_answers;
create policy "students hide own answered questions" on public.hidden_student_answers
for insert to authenticated with check (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.questions q
    where q.id = question_id
      and q.student_id = (select auth.uid())
      and q.teacher_answer <> ''
  )
);
create or replace function public.set_teacher_answer_time()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $
begin
  if new.teacher_answer is distinct from old.teacher_answer or old.answered_at is null then
    new.answered_at := case when new.teacher_answer = '' then null else pg_catalog.clock_timestamp() end;
  end if;
  return new;
end;
$;

revoke execute on function public.set_teacher_answer_time() from public, anon, authenticated;
drop trigger if exists ponyal_teacher_answer_time on public.questions;
create trigger ponyal_teacher_answer_time
before update of teacher_answer on public.questions
for each row execute function public.set_teacher_answer_time();

grant update (display_name) on public.profiles to authenticated;
drop policy if exists "profile updates own name" on public.profiles;
create policy "profile updates own name" on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()) and char_length(trim(display_name)) between 1 and 60);

alter table public.profiles add column if not exists can_switch_roles boolean not null default false;
alter table public.profiles drop constraint if exists profiles_reserved_admin_name;
alter table public.profiles add constraint profiles_reserved_admin_name
  check (lower(btrim(display_name)) <> 'admin' or can_switch_roles);
create or replace function public.lookup_demo_lesson(input_code text)
returns table(join_code text, title text, subject text, class_name text)
language sql
stable
security definer
set search_path = ''
as $
  select l.join_code, l.title, l.subject, l.class_name
  from public.lessons l
  join public.profiles p on p.id = l.owner_id
  where input_code ~ '^[A-Z]{3}[0-9]{3}
    and l.join_code = input_code
    and l.is_open
    and p.role = 'teacher'
    and p.can_switch_roles
  limit 1;
$;

revoke execute on function public.lookup_demo_lesson(text) from public, anon, authenticated;
grant execute on function public.lookup_demo_lesson(text) to anon, authenticated;
commit;
