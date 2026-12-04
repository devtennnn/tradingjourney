-- Signals held back by the side guard (feat.side_guard = true) were never posted: keep them out of the public track record.
-- Without this, a held-back signal of a core mode (scalp / intraday / swing) or of a BETA pair would still be counted.
do $$
declare f text; def text;
begin
  foreach f in array array['public.signal_track_record(integer)', 'public.signal_track_record2(integer,text)'] loop
    def := pg_get_functiondef(f::regprocedure);
    if position('side_guard' in def) > 0 then continue; end if;
    def := replace(def, $q$coalesce((feat->>'shadow')::boolean, false) = false$q$,
                        $q$coalesce((feat->>'shadow')::boolean, false) = false and coalesce((feat->>'side_guard')::boolean, false) = false$q$);
    execute def;
  end loop;
end $$;
