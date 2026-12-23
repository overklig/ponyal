-- Apply after questions.sql. Existing messages are kept as approved.
alter table public.lessons add column if not exists deleted_at timestamptz;
alter table public.questions add column if not exists deleted_at timestamptz;
alter table public.questions add column if not exists understanding smallint check (understanding between 1 and 5);
alter table public.questions add column if not exists question_status text not null default 'approved' check (question_status in ('pending','approved','rejected'));
alter table public.questions alter column question_status set default 'pending';
alter table public.questions drop constraint if exists questions_body_check;
alter table public.questions add constraint questions_body_check check (length(trim(body)) between 1 and 16000);
grant insert (understanding) on public.questions to authenticated;
revoke delete on public.lessons,public.questions from anon,authenticated;
revoke update on public.lessons from authenticated;
grant update (title,subject,class_name,is_open) on public.lessons to authenticated;
revoke update (teacher_answer) on public.questions from authenticated;

drop policy if exists "lesson read own or joined" on public.lessons;
create policy "lesson read own or joined" on public.lessons for select to authenticated
using (deleted_at is null and (owner_id=(select auth.uid()) or exists (
  select 1 from public.lesson_members m where m.lesson_id=lessons.id and m.student_id=(select auth.uid())
)));
drop policy if exists "student reads own questions teacher reads lesson questions" on public.questions;
create policy "student reads own questions teacher reads lesson questions" on public.questions for select to authenticated
using (deleted_at is null and exists(select 1 from public.lessons l where l.id=questions.lesson_id)
  and (student_id=(select auth.uid()) or (question_status='approved' and public.owns_lesson(lesson_id))));
drop policy if exists "student asks in joined lesson" on public.questions;
create policy "student asks in joined lesson" on public.questions for insert to authenticated
with check (student_id=(select auth.uid()) and exists (
  select 1 from public.lesson_members m join public.lessons l on l.id=m.lesson_id
  where m.lesson_id=questions.lesson_id and m.student_id=(select auth.uid()) and l.is_open
));

create table if not exists public.question_reply_reviews (
  question_id uuid primary key references public.questions(id) on delete cascade,
  body text not null check(length(trim(body)) between 1 and 16000),
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  submitted_at timestamptz not null default now()
);
alter table public.question_reply_reviews enable row level security;
revoke all on public.question_reply_reviews from public,anon,authenticated;
grant select on public.question_reply_reviews to authenticated;
drop policy if exists "teacher reads own reply review" on public.question_reply_reviews;
create policy "teacher reads own reply review" on public.question_reply_reviews for select to authenticated
using (exists(select 1 from public.questions q where q.id=question_id and public.owns_lesson(q.lesson_id)));

create or replace function public.classroom_admin() returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.can_switch_roles and p.role='teacher');
$$;
revoke execute on function public.classroom_admin() from public,anon;
grant execute on function public.classroom_admin() to authenticated;

create or replace function public.submit_reply_for_review(question_key uuid, reply_body text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.questions q join public.lessons l on l.id=q.lesson_id
    where q.id=question_key and q.deleted_at is null and l.deleted_at is null
      and q.question_status='approved' and l.owner_id=(select auth.uid()) for update of q;
  if not found then
    raise exception 'Question unavailable';
  end if;
  insert into public.question_reply_reviews(question_id,body) values(question_key,reply_body)
  on conflict(question_id) do update set body=excluded.body,status='pending',submitted_at=now();
end $$;

create or replace function public.archive_classroom_questions(question_keys uuid[]) returns integer
language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
  update public.questions q set deleted_at=now()
  from public.lessons l
  where q.id=any(question_keys) and q.lesson_id=l.id and q.deleted_at is null and l.deleted_at is null
    and l.owner_id=(select auth.uid());
  get diagnostics affected = row_count;
  return affected;
end $$;

create or replace function public.archive_classroom_lesson(lesson_key uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.lessons set deleted_at=now(),is_open=false
  where id=lesson_key and deleted_at is null and owner_id=(select auth.uid());
  return found;
end $$;

create or replace function public.review_classroom_message(question_key uuid, message_kind text, approve boolean, reply_submitted_at timestamptz default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare next_status text := case when approve then 'approved' else 'rejected' end;
        reviewed_body text;
begin
  if not public.classroom_admin() then raise exception 'Access denied'; end if;
  perform 1 from public.questions q join public.lessons l on l.id=q.lesson_id
  where q.id=question_key and q.deleted_at is null and l.deleted_at is null for update of q;
  if not found then return false; end if;
  if message_kind='question' then
    update public.questions set question_status=next_status where id=question_key and question_status='pending';
    return found;
  elsif message_kind='reply' then
    update public.question_reply_reviews set status=next_status
    where question_id=question_key and status='pending' and submitted_at=reply_submitted_at returning body into reviewed_body;
    if not found then return false; end if;
    if approve then
      update public.questions set teacher_answer=reviewed_body where id=question_key and question_status='approved';
    end if;
    return true;
  end if;
  return false;
end $$;

create or replace function public.admin_classroom_history(view_name text, lesson_key uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not public.classroom_admin() then raise exception 'Access denied'; end if;
  if view_name='lessons' then
    select coalesce(jsonb_agg(to_jsonb(l)||jsonb_build_object('teacherName',teacher.display_name) order by l.created_at desc),'[]'::jsonb) into result
    from public.lessons l join public.profiles teacher on teacher.id=l.owner_id;
  elsif view_name in ('questions','moderation') then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',q.id,'text',q.body,'answer',q.teacher_answer,'created',q.created_at,'answeredAt',q.answered_at,
      'status',q.question_status,'score',q.understanding,'deleted',q.deleted_at is not null or l.deleted_at is not null,
      'title',l.title,'className',l.class_name,
      'studentUid',case when view_name='questions' then q.student_id end,
      'studentName',case when view_name='questions' then student.display_name end,
      'teacherUid',case when view_name='questions' then l.owner_id end,
      'teacherName',case when view_name='questions' then teacher.display_name end,
      'reply',r.body,'replyStatus',r.status,'replySubmittedAt',r.submitted_at
    ) order by q.created_at desc),'[]'::jsonb) into result
    from public.questions q join public.lessons l on l.id=q.lesson_id
    join public.profiles student on student.id=q.student_id
    join public.profiles teacher on teacher.id=l.owner_id
    left join public.question_reply_reviews r on r.question_id=q.id
    where (lesson_key is null or l.id=lesson_key)
      and (view_name='questions' or (q.deleted_at is null and l.deleted_at is null
        and (q.question_status='pending' or r.status='pending')));
  else result := '[]'::jsonb;
  end if;
  return result;
end $$;

revoke execute on function public.submit_reply_for_review(uuid,text),
  public.archive_classroom_questions(uuid[]),public.archive_classroom_lesson(uuid),
  public.review_classroom_message(uuid,text,boolean,timestamptz),public.admin_classroom_history(text,uuid) from public,anon;
grant execute on function public.submit_reply_for_review(uuid,text),
  public.archive_classroom_questions(uuid[]),public.archive_classroom_lesson(uuid),
  public.review_classroom_message(uuid,text,boolean,timestamptz),public.admin_classroom_history(text,uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('classroom-files','classroom-files',false,10000000,array[
 'image/jpeg','image/png','application/pdf','text/plain','text/csv',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]) on conflict(id) do nothing;

drop policy if exists "classroom attachment upload" on storage.objects;
create policy "classroom attachment upload" on storage.objects for insert to authenticated
with check (bucket_id='classroom-files' and (storage.foldername(name))[3]=(select auth.uid())::text
  and exists(select 1 from public.lessons l where l.id::text=(storage.foldername(name))[1] and l.is_open
    and ((l.owner_id=(select auth.uid()) and exists(select 1 from public.questions q
      where q.lesson_id=l.id and q.student_id::text=(storage.foldername(name))[2] and q.question_status='approved'))
    or ((storage.foldername(name))[2]=(select auth.uid())::text and exists(select 1 from public.lesson_members m
      where m.lesson_id=l.id and m.student_id=(select auth.uid()))))));

drop policy if exists "classroom attachment read" on storage.objects;
create policy "classroom attachment read" on storage.objects for select to authenticated
using (bucket_id='classroom-files' and (
  (select public.classroom_admin()) or (storage.foldername(name))[3]=(select auth.uid())::text or
  exists(select 1 from public.questions q where q.lesson_id::text=(storage.foldername(name))[1]
    and q.student_id::text=(storage.foldername(name))[2] and (
      (public.owns_lesson(q.lesson_id) and q.question_status='approved' and strpos(q.body,objects.name)>0)
      or (q.student_id=(select auth.uid()) and strpos(q.teacher_answer,objects.name)>0)
    ))
));
drop policy if exists "classroom attachment retry cleanup" on storage.objects;
create policy "classroom attachment retry cleanup" on storage.objects for delete to authenticated
using (bucket_id='classroom-files' and (storage.foldername(name))[3]=(select auth.uid())::text
  and not exists(select 1 from public.questions q where strpos(q.body,objects.name)>0 or strpos(q.teacher_answer,objects.name)>0)
  and not exists(select 1 from public.question_reply_reviews r where strpos(r.body,objects.name)>0));
drop policy if exists "admin reads archived legacy photos" on storage.objects;
create policy "admin reads archived legacy photos" on storage.objects for select to authenticated
using (bucket_id='question-photos' and (select public.classroom_admin()));
