-- Disposable migrated database. Exercise the same RPC exposed to authenticated GA.
begin;
insert into auth.users(id,email,raw_user_meta_data) select ('f1aa0000-0000-0000-0000-00000000000'||n)::uuid,
  'import-'||n||'@example.test',jsonb_build_object('employee_id','IMPORT-'||n) from generate_series(1,3)n;
update public.profiles set role='admin',is_active=employee_id='IMPORT-1' where employee_id in ('IMPORT-1','IMPORT-3');
set local role authenticated;
select set_config('request.jwt.claim.sub','f1aa0000-0000-0000-0000-000000000001',true);
do $$
declare
  provider jsonb := public.ga_save_fleet_provider('{"companyName":"Import Pilot Provider"}');
  v jsonb := jsonb_build_object('licensePlate','Import-Old','capacity',7,'vehicleType','van','ownership','regular_hire',
    'active',true,'providerId',provider->>'id','contactNumber','020000000');
  probe jsonb := v||'{"licensePlate":"A-PROBE"}';
  archive jsonb;
  bad jsonb;
  future_admin uuid;
begin
  assert not has_function_privilege('anon','public.ga_import_fleet_vehicles(jsonb)','EXECUTE');
  assert public.ga_import_fleet_vehicles(jsonb_build_array(v,v||'{"licensePlate":"Import-New","providerId":null}'))='{"imported":2}';
  select e into strict archive from jsonb_array_elements(public.ga_fleet_directory()->'vehicles')e where e->>'licensePlate'='Import-Old';
  assert archive->>'providerId'=provider->>'id' and archive->>'ownership'='regular_hire' and archive->>'capacity'='7';
  perform public.ga_save_fleet_vehicle(archive||'{"active":false}');
  begin perform public.ga_import_fleet_vehicles(jsonb_build_array(probe,v||'{"licensePlate":"import OLD"}'));
    raise exception 'Archived plate imported'; exception when unique_violation then null; end;
  begin perform public.ga_import_fleet_vehicles(jsonb_build_array(probe,probe||'{"licensePlate":"a probe"}'));
    raise exception 'Repeated workbook plate imported'; exception when unique_violation then null; end;
  perform public.ga_save_fleet_provider(provider||'{"active":false}');
  for bad in select value from jsonb_array_elements(jsonb_build_array(v||'{"licensePlate":"z-last"}',
    v||jsonb_build_object('providerId',null,'id',archive->>'id'),v||'{"id":null}',v||'{"active":false}',v||'{"unexpected":true}',
    v||'{"capacity":0}',v||'{"capacity":"5"}','{}'::jsonb,'17'::jsonb))
  loop
    begin perform public.ga_import_fleet_vehicles(jsonb_build_array(probe||'{"providerId":null}',bad));
      raise exception 'Invalid vehicle batch accepted'; exception when invalid_parameter_value then null; end;
  end loop;
  assert not exists(select 1 from jsonb_array_elements(public.ga_fleet_directory()->'vehicles') e where e->>'licensePlate'='A-PROBE');
  for bad in select value from jsonb_array_elements(jsonb_build_array('{}'::jsonb,'[]'::jsonb,
    (select jsonb_agg(v) from generate_series(1,101)))) loop
    begin perform public.ga_import_fleet_vehicles(bad); raise exception 'Invalid batch size accepted'; exception when invalid_parameter_value then null; end;
  end loop;
  assert public.ga_import_fleet_vehicles((select jsonb_agg(v||jsonb_build_object('licensePlate','Hundred-'||n,'providerId',null))
    from generate_series(1,100)n))='{"imported":100}';
  perform set_config('request.jwt.claims','{"exp":1}',true);
  begin perform public.ga_import_fleet_vehicles(jsonb_build_array(probe)); raise exception 'Expired session admitted'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{}',true);
  foreach future_admin in array array['f1aa0000-0000-0000-0000-000000000002'::uuid,'f1aa0000-0000-0000-0000-000000000003'::uuid] loop
    perform set_config('request.jwt.claim.sub',future_admin::text,true);
    begin perform public.ga_import_fleet_vehicles(jsonb_build_array(probe)); raise exception 'Inactive or non-GA session admitted';
      exception when insufficient_privilege then null; end;
  end loop;
end $$;
rollback;
