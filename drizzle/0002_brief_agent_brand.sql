ALTER TABLE "chunks" ADD COLUMN "embedding" "bytea";--> statement-breakpoint
ALTER TABLE "chunks" ADD COLUMN "embedding_model" text;--> statement-breakpoint
-- Cosine similarity for bytea-encoded float32 embeddings (semantic search fallback
-- until pgvector is installed on the database server).
CREATE OR REPLACE FUNCTION cosine_similarity(a bytea, b bytea)
RETURNS float8
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  len_a int;
  len_b int;
  dot float8 := 0;
  norm_a float8 := 0;
  norm_b float8 := 0;
  i int;
  v_a float8;
  v_b float8;
BEGIN
  len_a := length(a) / 4;
  len_b := length(b) / 4;
  IF len_a = 0 OR len_b = 0 OR len_a != len_b THEN
    RETURN 0;
  END IF;
  FOR i IN 0..len_a-1 LOOP
    v_a := (get_byte(a, i*4)::int +
            get_byte(a, i*4+1)::int * 256 +
            get_byte(a, i*4+2)::int * 65536 +
            get_byte(a, i*4+3)::int * 16777216)::float8 / 16777216.0;
    v_b := (get_byte(b, i*4)::int +
            get_byte(b, i*4+1)::int * 256 +
            get_byte(b, i*4+2)::int * 65536 +
            get_byte(b, i*4+3)::int * 16777216)::float8 / 16777216.0;
    dot := dot + v_a * v_b;
    norm_a := norm_a + v_a * v_a;
    norm_b := norm_b + v_b * v_b;
  END LOOP;
  IF norm_a = 0 OR norm_b = 0 THEN
    RETURN 0;
  END IF;
  RETURN dot / (sqrt(norm_a) * sqrt(norm_b));
END;
$$;
