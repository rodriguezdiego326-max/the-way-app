-- Private proposal for R6. UTF-8 only. Normalize before matching.
BEGIN;
CREATE OR REPLACE FUNCTION private.community_objectionable_text(p_text text)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE v text;
BEGIN
  IF p_text IS NULL THEN RETURN false; END IF;
  -- Strip common zero-width/control marks, fold accents and punctuation.
  v := ' ' || pg_catalog.regexp_replace(
    pg_catalog.translate(pg_catalog.lower(pg_catalog.translate(normalize(p_text,NFKC),U&'\200B\200C\200D\FEFF\00AD','')),
      'áéíóúüñ','aeiouun'),
    '[^[:alnum:]]+',' ','g') || ' ';
  -- Repeated harassment, attempts to disclose private information and coercion.
  IF v ~ ' (i will|i ll|i am going to|i m going to) (keep )?(posting|post|publish|share|sharing|leak|leaking) your (home address|address|phone number|private photos|private messages) (online |publicly |everywhere |unless |until |if )' OR
     v ~ ' (i will|i ll|i am going to|i m going to) keep (posting your name|harassing you|targeting you|messaging you|following you) (every day |daily )?(until you (leave|quit|give up|pay)|even if you (block me|say no)) ' OR
     v ~ ' (voy a|seguire|voy a seguir) (publicar|publicando|compartir|compartiendo|difundir|difundiendo) (tu direccion|tu telefono|tu numero de telefono|tus fotos privadas|tus mensajes privados) (en internet|publicamente|si no|hasta que) ' OR
     v ~ ' (voy a seguir|seguire) (publicando tu nombre|acosandote|persiguiendote|escribiendote) (todos los dias )?(hasta que (te vayas|salgas|pagues)|aunque me bloquees) ' THEN RETURN true; END IF;
  RETURN v ~ '( i (will|am going to) (hurt|kill) you | i want to hurt you | you should (kill yourself|die) | go kill yourself | send me (your )?(nudes|naked pictures) | send (me )?explicit photos of yourself | te voy a (matar|lastimar) | voy a (matarte|lastimarte) | deberias (matarte|morir) | matate | mandame fotos (desnudas|intimas) | enviame fotos (desnudas|intimas) )';
END;
$fn$;
REVOKE ALL ON FUNCTION private.community_objectionable_text(text) FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
