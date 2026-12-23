-- Apply after classroom-history.sql.
create or replace function public.classroom_message_state(message_body text) returns text
language plpgsql immutable security invoker set search_path='' as $$
declare payload jsonb;
        message_text text := coalesce(message_body,'');
begin
  if left(message_text,1)='{' then
    begin
      payload := message_text::jsonb;
      if payload->>'ponyal' in ('1','2') and jsonb_typeof(payload->'body')='string' then
        message_text := payload->>'body';
        if jsonb_typeof(payload->'files')='array' then
          select message_text||' '||coalesce(string_agg(item->>'name',' '),'')
            into message_text from jsonb_array_elements(payload->'files') as item;
        end if;
      end if;
    exception when invalid_text_representation then
      null;
    end;
  end if;
  message_text := lower(translate(message_text, '*_~', ''));
  if message_text ~ '\m(блядь|блять|сука|суки|пиздец|пизда|хуй|хуя|хуем|ебать|ёбать|ебаный|ёбаный|мудак|долбоеб|долбоёб|fuck|fucking|bitch|asshole|motherfucker)\M'
    or message_text ~ '([а-яёa-z])\1{14,}'
    or (select count(*) from regexp_matches(message_text,'https?://','g')) >= 4
  then return 'rejected'; end if;
  return 'approved';
end $$;

create or replace function public.set_question_moderation_state() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  new.question_status := public.classroom_message_state(new.body);
  return new;
end $$;
drop trigger if exists ponyal_question_moderation on public.questions;
create trigger ponyal_question_moderation before insert on public.questions
for each row execute function public.set_question_moderation_state();
revoke execute on function public.set_question_moderation_state() from public,anon,authenticated;
revoke execute on function public.classroom_message_state(text) from public,anon;
grant execute on function public.classroom_message_state(text) to authenticated;

create or replace function public.submit_reply_for_review(question_key uuid, reply_body text) returns void
language plpgsql security definer set search_path='' as $$
declare next_state text;
begin
  perform 1 from public.questions q join public.lessons l on l.id=q.lesson_id
  where q.id=question_key and q.deleted_at is null and l.deleted_at is null
    and q.question_status='approved' and l.owner_id=(select auth.uid()) for update of q;
  if not found then raise exception 'Question unavailable'; end if;
  next_state := public.classroom_message_state(reply_body);
  insert into public.question_reply_reviews(question_id,body,status) values(question_key,reply_body,next_state)
  on conflict(question_id) do update set body=excluded.body,status=excluded.status,submitted_at=now();
  if next_state='approved' then
    update public.questions set teacher_answer=reply_body where id=question_key;
  end if;
end $$;
revoke execute on function public.submit_reply_for_review(uuid,text) from public,anon;
grant execute on function public.submit_reply_for_review(uuid,text) to authenticated;

update public.questions set question_status=public.classroom_message_state(body)
where question_status='pending' and deleted_at is null;

with processed as (
  update public.question_reply_reviews r set status=public.classroom_message_state(r.body)
  from public.questions q join public.lessons l on l.id=q.lesson_id
  where q.id=r.question_id and r.status='pending' and q.question_status='approved'
    and q.deleted_at is null and l.deleted_at is null
  returning r.question_id,r.body,r.status
)
update public.questions q set teacher_answer=processed.body
from processed where q.id=processed.question_id and processed.status='approved';
