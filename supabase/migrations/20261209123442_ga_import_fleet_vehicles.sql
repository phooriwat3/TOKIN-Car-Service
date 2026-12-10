begin;

create function public.ga_import_fleet_vehicles(p_vehicles jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  vehicle jsonb;
  imported integer;
begin
  perform public.require_fleet_admin();
  if jsonb_typeof(p_vehicles) is distinct from 'array' then
    raise exception 'Supply a list of fleet vehicles.' using errcode='22023';
  end if;
  imported := jsonb_array_length(p_vehicles);
  if imported not between 1 and 100 then
    raise exception 'Import between 1 and 100 vehicles at a time.' using errcode='22023';
  end if;
  -- Take unique plate locks in a consistent order across simultaneous imports.
  -- Existing roster validation also locks active providers and reserves archived plates.
  for vehicle in select value from jsonb_array_elements(p_vehicles) order by public.fleet_plate_key(value->>'licensePlate') loop
    if jsonb_typeof(vehicle) is distinct from 'object' or (vehicle - array['licensePlate','vehicleType','capacity','ownership','providerId','contactNumber','active']) <> '{}'::jsonb
      or (vehicle ? 'active' and vehicle->'active' is distinct from 'true'::jsonb)
      or jsonb_typeof(vehicle->'licensePlate') is distinct from 'string'
      or jsonb_typeof(vehicle->'vehicleType') is distinct from 'string'
      or jsonb_typeof(vehicle->'capacity') is distinct from 'number'
      or (vehicle ? 'ownership' and jsonb_typeof(vehicle->'ownership') is distinct from 'string')
      or (vehicle ? 'contactNumber' and jsonb_typeof(vehicle->'contactNumber') not in ('string','null'))
      or (vehicle ? 'providerId' and jsonb_typeof(vehicle->'providerId') not in ('string','null')) then
      raise exception 'Import new active vehicles with a plate, vehicle type and numeric seating capacity.' using errcode='22023';
    end if;
    perform public.ga_save_fleet_vehicle(vehicle);
  end loop;
  return jsonb_build_object('imported',imported);
end $$;
revoke all on function public.ga_import_fleet_vehicles(jsonb) from public,anon,authenticated;
grant execute on function public.ga_import_fleet_vehicles(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
