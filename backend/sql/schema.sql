-- Tree Atlas PostgreSQL 19+ schema (all-cities, immutable versioned releases).
-- Designed for sub-10ms filtered search via pg_trgm + btree_gin and zero-heap-fetch covering scans.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;

CREATE SCHEMA IF NOT EXISTS atlas;

CREATE TABLE IF NOT EXISTS atlas.schema_version (
  version integer PRIMARY KEY CHECK (version = 2)
);
INSERT INTO atlas.schema_version (version) VALUES (2) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS atlas.catalogue_meta (
  id integer PRIMARY KEY CHECK (id = 1),
  published_at text NOT NULL,
  provenance text NOT NULL CHECK (provenance ~ '^provenance/[a-f0-9]{64}\.json$')
);

CREATE TABLE IF NOT EXISTS atlas.releases (
  dataset text NOT NULL CHECK (dataset ~ '^[a-z0-9-]+$'),
  release text NOT NULL CHECK (release ~ '^[a-z0-9-]+$'),
  dataset_meta jsonb NOT NULL CHECK (jsonb_typeof(dataset_meta) = 'object'),
  expected_count bigint NOT NULL CHECK (expected_count > 0),
  expected_located_count bigint NOT NULL CHECK (expected_located_count BETWEEN 0 AND expected_count),
  identity_sha256 text NOT NULL CHECK (identity_sha256 ~ '^[a-f0-9]{64}$'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'loading' CHECK (status IN ('loading', 'staged', 'validated')),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dataset, release)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_releases_one_active_per_dataset
  ON atlas.releases (dataset)
  WHERE is_active;

CREATE TABLE IF NOT EXISTS atlas.records (
  dataset text NOT NULL,
  release text NOT NULL,
  ordinal bigint NOT NULL CHECK (ordinal >= 0),
  source_id text NOT NULL CHECK (length(source_id) > 0),
  lon double precision,
  lat double precision,
  search_id text NOT NULL,
  search_tag text,
  search_scientific text,
  search_common text,
  search_location text,
  search_text text NOT NULL,
  summary jsonb NOT NULL,
  canonical jsonb NOT NULL,
  PRIMARY KEY (dataset, release, ordinal),
  UNIQUE (dataset, release, source_id),
  FOREIGN KEY (dataset, release) REFERENCES atlas.releases (dataset, release),
  CHECK ((lon IS NULL) = (lat IS NULL)),
  CHECK (lon IS NULL OR (lon BETWEEN -180 AND 180 AND lat BETWEEN -90 AND 90))
);

-- Trigram GIN index scoped by (dataset, release) for sub-millisecond 3+ char substring queries.
CREATE INDEX IF NOT EXISTS idx_records_search_trgm
  ON atlas.records USING gin (dataset, release, search_text gin_trgm_ops);

-- Narrow covering B-tree for 1-2 char queries, exact counts, and deep ordinal paging without heap fetches.
CREATE INDEX IF NOT EXISTS idx_records_search_cover
  ON atlas.records (dataset, release, ordinal)
  INCLUDE (lon, lat, search_id, search_tag, search_scientific, search_common, search_location);

-- Spatial covering B-tree for viewport bounding-box scans on located records.
CREATE INDEX IF NOT EXISTS idx_records_spatial_cover
  ON atlas.records (dataset, release, lon, lat)
  INCLUDE (ordinal)
  WHERE lon IS NOT NULL;

CREATE TABLE IF NOT EXISTS atlas.dictionary (
  dataset text NOT NULL,
  release text NOT NULL,
  ordinal bigint NOT NULL CHECK (ordinal >= 0),
  value text NOT NULL,
  normalized text NOT NULL,
  PRIMARY KEY (dataset, release, ordinal),
  UNIQUE (dataset, release, value),
  FOREIGN KEY (dataset, release) REFERENCES atlas.releases (dataset, release)
);

CREATE INDEX IF NOT EXISTS idx_dictionary_trgm
  ON atlas.dictionary USING gin (dataset, release, normalized gin_trgm_ops);

-- Append-only immutability guards: records and dictionary rows can only be inserted while status='loading'.
CREATE OR REPLACE FUNCTION atlas.loading_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Canonical rows are append-only';
  END IF;
  PERFORM 1 FROM atlas.releases r
    WHERE r.dataset = NEW.dataset AND r.release = NEW.release AND r.status = 'loading'
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release %.% is sealed', NEW.dataset, NEW.release;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS records_guard ON atlas.records;
CREATE TRIGGER records_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.records
  FOR EACH ROW EXECUTE FUNCTION atlas.loading_only();

DROP TRIGGER IF EXISTS dictionary_guard ON atlas.dictionary;
CREATE TRIGGER dictionary_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.dictionary
  FOR EACH ROW EXECUTE FUNCTION atlas.loading_only();

-- Prevent committing a release left in 'loading' state.
CREATE OR REPLACE FUNCTION atlas.require_sealed_commit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM atlas.releases
    WHERE dataset = NEW.dataset AND release = NEW.release AND status = 'loading'
  ) THEN
    RAISE EXCEPTION 'Loading release %.% cannot commit unsealed', NEW.dataset, NEW.release;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS sealed_commit ON atlas.releases;
CREATE CONSTRAINT TRIGGER sealed_commit
  AFTER INSERT OR UPDATE ON atlas.releases
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION atlas.require_sealed_commit();

CREATE OR REPLACE FUNCTION atlas.finish_loading(d text, r text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  wanted bigint;
  located bigint;
  actual bigint;
  actual_located bigint;
  first_ordinal bigint;
  last_ordinal bigint;
  dict_count bigint;
BEGIN
  SELECT expected_count, expected_located_count
    INTO wanted, located
    FROM atlas.releases
    WHERE dataset = d AND release = r AND status = 'loading'
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No loading release %.%', d, r;
  END IF;

  SELECT count(*), count(lon), min(ordinal), max(ordinal)
    INTO actual, actual_located, first_ordinal, last_ordinal
    FROM atlas.records
    WHERE dataset = d AND release = r;

  IF actual <> wanted OR actual_located <> located OR first_ordinal <> 0 OR last_ordinal <> wanted - 1 THEN
    RAISE EXCEPTION 'Incomplete release %.%: got % (% located), expected % (% located)',
      d, r, actual, actual_located, wanted, located;
  END IF;

  SELECT count(*), min(ordinal), max(ordinal)
    INTO dict_count, first_ordinal, last_ordinal
    FROM atlas.dictionary
    WHERE dataset = d AND release = r;

  IF dict_count > 0 AND (first_ordinal <> 0 OR last_ordinal <> dict_count - 1) THEN
    RAISE EXCEPTION 'Incomplete dictionary for %.%', d, r;
  END IF;

  UPDATE atlas.releases SET status = 'staged' WHERE dataset = d AND release = r;
END $$;

CREATE OR REPLACE FUNCTION atlas.validate_release(d text, r text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE atlas.releases SET status = 'validated'
    WHERE dataset = d AND release = r AND status IN ('staged', 'validated');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release %.% is not staged or validated', d, r;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION atlas.activate_release(d text, r text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM atlas.releases
    WHERE dataset = d AND release = r AND status IN ('staged', 'validated')
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release %.% is not staged or validated', d, r;
  END IF;

  UPDATE atlas.releases SET is_active = false WHERE dataset = d AND is_active;
  UPDATE atlas.releases SET status = 'validated', is_active = true WHERE dataset = d AND release = r;
END $$;

CREATE OR REPLACE VIEW atlas.validated_releases AS
  SELECT * FROM atlas.releases WHERE status = 'validated';

CREATE OR REPLACE VIEW atlas.active_releases AS
  SELECT * FROM atlas.releases WHERE status = 'validated' AND is_active;
