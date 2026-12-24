create or replace function public.lesson_teacher_name(lesson public.lessons)
returns text language sql stable security definer set search_path='' as $$
  select p.display_name from public.lessons l join public.profiles p on p.id=l.owner_id
  where l.id=lesson.id and l.deleted_at is null and (l.owner_id=auth.uid()
    or exists(select 1 from public.lesson_members m where m.student_id=auth.uid() and m.lesson_id=l.id));
$$;
create table public.site_feedback(
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null references public.profiles(id) on delete cascade,
 author_name text not null,
 author_role text not null check(author_role in ('teacher','student')),
 rating smallint not null check(rating between 1 and 5),
 message text not null check(length(message)<=16000),
 created_at timestamptz not null default now()
);
alter table public.site_feedback enable row level security;
revoke all on public.site_feedback from public,anon,authenticated;
grant select on public.site_feedback to authenticated;
create policy "admin reads application feedback" on public.site_feedback for select to authenticated using ((select public.classroom_admin()));
create or replace function public.send_site_feedback(stars integer, suggestion text, interface_role text)
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.site_feedback(author_id,author_name,author_role,rating,message)
  select p.id,p.display_name,case when p.can_switch_roles then interface_role else p.role end,stars,suggestion
  from public.profiles p where p.id=auth.uid();
  if not found then raise exception 'Sign in required'; end if;
end $$;
revoke execute on function public.lesson_teacher_name(public.lessons),public.send_site_feedback(integer,text,text) from public,anon;
grant execute on function public.lesson_teacher_name(public.lessons),public.send_site_feedback(integer,text,text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
select 'site-feedback','site-feedback',false,file_size_limit,allowed_mime_types from storage.buckets where id='classroom-files';
create policy "own site feedback upload" on storage.objects for insert to authenticated
with check(bucket_id='site-feedback' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "admin reads site feedback files" on storage.objects for select to authenticated
using(bucket_id='site-feedback' and (select public.classroom_admin()));
notify pgrst,'reload schema';
