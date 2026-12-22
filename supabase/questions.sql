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
commit;
