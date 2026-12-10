-- Run once on a disposable database; dblink uses two sessions on the same database.
\set ON_ERROR_STOP on
begin;
create extension if not exists dblink;
insert into auth.users(id,email,raw_user_meta_data) values
  ('f1ab0000-0000-0000-0000-000000000001','import-race@example.test','{"employee_id":"IMPORT-RACE"}');
update public.profiles set role='admin' where employee_id='IMPORT-RACE';
commit;
do $$
declare
  conn text;
  plate jsonb := '{"licensePlate":"RACE-SHARED","vehicleType":"van","capacity":4,"active":true}';
  a jsonb := jsonb_build_array(plate,plate||'{"licensePlate":"A-WINNER"}');
  b jsonb := jsonb_build_array(plate||'{"licensePlate":"a-loser"}',plate||'{"licensePlate":"race shared"}');
begin
  foreach conn in array array['import_a','import_b'] loop
    perform dblink_connect(conn,'dbname='||current_database()||' port='||current_setting('port'));
    perform dblink_exec(conn,'set role authenticated');
    perform dblink_exec(conn,'set request.jwt.claim.sub=''f1ab0000-0000-0000-0000-000000000001''');
  end loop;
  perform dblink_exec('import_a','begin');
  perform * from dblink('import_a',format('select public.ga_import_fleet_vehicles(%L)',a)) t(j jsonb);
  perform dblink_send_query('import_b',format('select public.ga_import_fleet_vehicles(%L)',b));
  perform pg_sleep(0.15);
  assert dblink_is_busy('import_b')=1;
  perform dblink_exec('import_a','commit');
  perform * from dblink_get_result('import_b',false) t(j jsonb);
  assert dblink_error_message('import_b') like '%vehicles_normalized_plate_uidx%';
  perform * from dblink_get_result('import_b',false) t(j jsonb);
  perform dblink_disconnect('import_a');
  perform dblink_disconnect('import_b');
  assert (select count(*)=1 from public.vehicles where public.fleet_plate_key(license_plate)='RACESHARED');
  assert exists(select 1 from public.vehicles where license_plate='A-WINNER');
  assert not exists(select 1 from public.vehicles where license_plate='a-loser');
end $$;
