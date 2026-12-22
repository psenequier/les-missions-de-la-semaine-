-- Remettre des points oubliés un jour déjà passé de la semaine en cours.
-- Ce bloc est aussi dans schema.sql. Ce fichier sert si schema.sql a déjà été lancé :
-- il peut être relancé sans risque. Les points déjà notés ne changent pas,
-- et les semaines terminées (lundi à dimanche, heure de Paris) restent fermées.

create or replace function public.debut_semaine() returns timestamptz
language sql stable set search_path = public as $$
  select date_trunc('week', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
$$;

-- Une mission compte une fois par jour, pour le jour choisi (et non plus seulement aujourd'hui)
create or replace function public.une_fois_par_jour() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.points > 0 then
    perform pg_advisory_xact_lock(hashtext(new.child_id::text || '|' || new.label));
    if exists (
      select 1 from events e
      where e.child_id = new.child_id and e.label = new.label and e.points > 0
        and (e.created_at at time zone 'Europe/Paris')::date = (new.created_at at time zone 'Europe/Paris')::date
    ) then
      raise exception 'deja_fait' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists events_une_fois_par_jour on public.events;
create trigger events_une_fois_par_jour before insert on public.events
  for each row execute function public.une_fois_par_jour();

create or replace function public.semaine_terminee() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- La date des points est celle du serveur, sauf pour des points gagnés remis
    -- un jour déjà passé de la semaine en cours (voir remettre_points).
    if new.points <= 0 or new.created_at is null or new.created_at > now() or new.created_at < debut_semaine() then
      new.created_at := now();
    end if;
    return new;
  end if;
  -- pg_trigger_depth() > 1 : suppression qui suit celle d'un enfant ou d'une famille
  if old.created_at < debut_semaine() and pg_trigger_depth() = 1 then
    raise exception 'semaine_terminee' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists events_semaine_terminee on public.events;
create trigger events_semaine_terminee before insert or delete on public.events
  for each row execute function public.semaine_terminee();

-- Remettre des points oubliés un jour déjà passé de la semaine en cours (onglet « Jours oubliés »).
-- Mêmes droits que d'habitude : les règles de séparation des familles s'appliquent.
create or replace function public.remettre_points(fid uuid, enfant uuid, nb int, mission text, quand timestamptz) returns void
language plpgsql set search_path = public as $$
begin
  if nb is null or nb <= 0 then raise exception 'points_invalides' using errcode = 'P0001'; end if;
  if quand is null or quand > now() then raise exception 'jour_a_venir' using errcode = 'P0001'; end if;
  if quand < debut_semaine() then raise exception 'semaine_terminee' using errcode = 'P0001'; end if;
  insert into events (family_id, child_id, points, label, created_at) values (fid, enfant, nb, mission, quand);
end $$;
revoke all on function public.remettre_points(uuid, uuid, int, text, timestamptz) from public, anon;
grant execute on function public.remettre_points(uuid, uuid, int, text, timestamptz) to authenticated;
