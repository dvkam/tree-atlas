-- Tree Atlas PostgreSQL schema (version 5), for PostgreSQL 19.
--
-- PostgreSQL holds immutable copies of the published static releases. One release is one
-- partition of atlas.records, so a release can be retired by dropping its partition through
-- atlas.retire_release(). Rows are inserted only while their release is loading and deleted only
-- after it has been retired. Every lifecycle change is written to atlas.release_events.
--
-- Apply with `tree-atlas-import --init-schema`. Re-applying is safe; it never drops data.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS atlas;

CREATE TABLE IF NOT EXISTS atlas.schema_version (
  version integer PRIMARY KEY
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM atlas.schema_version WHERE version <> 5) THEN
    RAISE EXCEPTION 'atlas schema version % is not 5; create a new database and re-import',
      (SELECT min(version) FROM atlas.schema_version WHERE version <> 5);
  END IF;
END $$;

INSERT INTO atlas.schema_version (version) VALUES (5) ON CONFLICT DO NOTHING;

-- Version of the search normalisation contract (tests/fixtures/normalize-golden.json) that the
-- search columns were computed with. Written by the importer on first use, never changed.
CREATE TABLE IF NOT EXISTS atlas.normalization (
  id integer PRIMARY KEY CHECK (id = 1),
  version integer NOT NULL
);

-- The published catalogue pointer, written only after every requested release validated.
CREATE TABLE IF NOT EXISTS atlas.catalogue (
  id integer PRIMARY KEY CHECK (id = 1),
  published_at text NOT NULL,
  provenance text NOT NULL CHECK (provenance ~ '^provenance/[a-f0-9]{64}\.json$'),
  -- Curated dataset order of manifest.json; the API lists datasets in this order.
  dataset_order text[] NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS atlas.releases (
  key integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  dataset text NOT NULL CHECK (dataset ~ '^[a-z0-9-]+$'),
  release text NOT NULL UNIQUE CHECK (release ~ '^[a-z0-9-]{1,80}$'),
  dataset_meta jsonb NOT NULL CHECK (jsonb_typeof(dataset_meta) = 'object'),
  expected_count integer NOT NULL CHECK (expected_count > 0),
  expected_located_count integer NOT NULL CHECK (expected_located_count BETWEEN 0 AND expected_count),
  -- Recomputed from the stored records with the release preparation hash; NULL when the release
  -- predates that scheme (version-one flat releases).
  identity_scheme text,
  identity_verified boolean NOT NULL DEFAULT false,
  -- Characters that occur in normalised source IDs, and the longest normalised ID in characters.
  -- A search term that uses another character cannot match any ID, so no ID scan is needed.
  id_alphabet text NOT NULL DEFAULT '',
  id_max_chars integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'loading'
    CHECK (status IN ('loading', 'staged', 'validated', 'retired')),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  PRIMARY KEY (dataset, release),
  CHECK (starts_with(release, dataset || '-')),
  CHECK (NOT is_active OR status = 'validated'),
  CHECK ((status = 'retired') = (retired_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS releases_one_active_per_dataset
  ON atlas.releases (dataset)
  WHERE is_active;

CREATE TABLE IF NOT EXISTS atlas.release_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  release text NOT NULL,
  event text NOT NULL CHECK (event IN ('imported', 'activated', 'deactivated', 'retired')),
  actor text NOT NULL DEFAULT current_user,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Searchable columns of every record: one partition per release (atlas.records_<key>), created,
-- indexed and attached by the importer. Kept narrow so a search that must scan a release reads
-- about 100 bytes per record; the full record lives in atlas.details.
CREATE TABLE IF NOT EXISTS atlas.records (
  release_key integer NOT NULL REFERENCES atlas.releases (key),
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  source_id text NOT NULL CHECK (source_id <> ''),
  search_id text NOT NULL,
  lon double precision,
  lat double precision,
  tag_ref integer,
  scientific_ref integer,
  common_ref integer,
  location_ref integer,
  CHECK ((lon IS NULL) = (lat IS NULL)),
  CHECK (lon IS NULL OR (lon BETWEEN -180 AND 180 AND lat BETWEEN -90 AND 90))
) PARTITION BY LIST (release_key);

-- The record exactly as the static engine returns it from detail(), one partition per release
-- (atlas.details_<key>). Stored as json, which keeps the published text and key order.
CREATE TABLE IF NOT EXISTS atlas.details (
  release_key integer NOT NULL REFERENCES atlas.releases (key),
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  canonical json NOT NULL
) PARTITION BY LIST (release_key);

-- Dictionary of tag, scientific, common and location strings, in the static index order.
CREATE TABLE IF NOT EXISTS atlas.dictionary (
  release_key integer NOT NULL REFERENCES atlas.releases (key),
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  value text NOT NULL,
  normalized text NOT NULL,
  -- Suggestion statistics, as suggestionStats in src/suggest.ts. spelling_uses: record fields
  -- that use this exact string (picks the spelling shown); fields: which kinds use it (1 tag,
  -- 2 species, 4 location); value_records: records containing the string's normalised value in
  -- any field, each record counted once (ranks the value; equal for all its spellings).
  spelling_uses integer NOT NULL CHECK (spelling_uses >= 0),
  fields smallint NOT NULL CHECK (fields BETWEEN 0 AND 7),
  value_records integer NOT NULL CHECK (value_records >= 0),
  PRIMARY KEY (release_key, ordinal)
);

-- Exact float64 coordinates in ordinal order: little-endian (lon, lat) pairs, NaN when unlocated.
-- The server reads this once per release to aggregate map markers in memory.
CREATE TABLE IF NOT EXISTS atlas.release_geometry (
  release_key integer PRIMARY KEY REFERENCES atlas.releases (key),
  coordinates bytea NOT NULL
);

ALTER TABLE atlas.release_geometry ALTER COLUMN coordinates SET STORAGE EXTERNAL;

-- Row guard: insert only while the release loads, never update, delete only once it is retired.
CREATE OR REPLACE FUNCTION atlas.release_rows_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.release_key ELSE NEW.release_key END;
  state text;
BEGIN
  SELECT r.status INTO state FROM atlas.releases r WHERE r.key = target FOR SHARE;
  IF TG_OP = 'INSERT' AND state = 'loading' THEN
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' AND state = 'retired' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Release rows are immutable (% on a % release)', TG_OP, coalesce(state, 'missing');
END $$;

CREATE OR REPLACE FUNCTION atlas.forbid_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Use atlas.retire_release() to remove a release';
END $$;

CREATE OR REPLACE TRIGGER records_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.records
  FOR EACH ROW EXECUTE FUNCTION atlas.release_rows_guard();
CREATE OR REPLACE TRIGGER details_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.details
  FOR EACH ROW EXECUTE FUNCTION atlas.release_rows_guard();
CREATE OR REPLACE TRIGGER dictionary_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.dictionary
  FOR EACH ROW EXECUTE FUNCTION atlas.release_rows_guard();
CREATE OR REPLACE TRIGGER release_geometry_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.release_geometry
  FOR EACH ROW EXECUTE FUNCTION atlas.release_rows_guard();
CREATE OR REPLACE TRIGGER dictionary_no_truncate
  BEFORE TRUNCATE ON atlas.dictionary
  FOR EACH STATEMENT EXECUTE FUNCTION atlas.forbid_truncate();
CREATE OR REPLACE TRIGGER release_geometry_no_truncate
  BEFORE TRUNCATE ON atlas.release_geometry
  FOR EACH STATEMENT EXECUTE FUNCTION atlas.forbid_truncate();
CREATE OR REPLACE TRIGGER releases_no_truncate
  BEFORE TRUNCATE ON atlas.releases
  FOR EACH STATEMENT EXECUTE FUNCTION atlas.forbid_truncate();

-- Release guard: the published content of a release never changes after loading. Only the
-- lifecycle columns move, and only forward: loading -> staged -> validated -> retired.
CREATE OR REPLACE FUNCTION atlas.releases_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Releases are never deleted; retire them with atlas.retire_release()';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'loading' OR NEW.is_active THEN
      RAISE EXCEPTION 'A release starts as loading and inactive';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'loading' THEN
    -- The importer fills in verification results while the release is still invisible.
    IF NEW.key <> OLD.key OR NEW.dataset <> OLD.dataset OR NEW.release <> OLD.release THEN
      RAISE EXCEPTION 'Release identity is immutable';
    END IF;
  ELSIF (NEW.key, NEW.dataset, NEW.release, NEW.dataset_meta, NEW.expected_count,
         NEW.expected_located_count, NEW.identity_scheme, NEW.identity_verified,
         NEW.id_alphabet, NEW.id_max_chars, NEW.created_at)
        IS DISTINCT FROM
        (OLD.key, OLD.dataset, OLD.release, OLD.dataset_meta, OLD.expected_count,
         OLD.expected_located_count, OLD.identity_scheme, OLD.identity_verified,
         OLD.id_alphabet, OLD.id_max_chars, OLD.created_at) THEN
    RAISE EXCEPTION 'Release % is sealed; its content cannot change', OLD.release;
  END IF;
  IF NOT (NEW.status = OLD.status
          OR (OLD.status = 'loading' AND NEW.status = 'staged')
          OR (OLD.status = 'staged' AND NEW.status IN ('validated', 'retired'))
          OR (OLD.status = 'validated' AND NEW.status = 'retired')) THEN
    RAISE EXCEPTION 'Invalid release status change % -> %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER releases_guard
  BEFORE INSERT OR UPDATE OR DELETE ON atlas.releases
  FOR EACH ROW EXECUTE FUNCTION atlas.releases_guard();

-- A release must never commit while still loading.
CREATE OR REPLACE FUNCTION atlas.require_sealed_commit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM atlas.releases WHERE key = NEW.key AND status = 'loading') THEN
    RAISE EXCEPTION 'Loading release % cannot commit unsealed', NEW.release;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS sealed_commit ON atlas.releases;
CREATE CONSTRAINT TRIGGER sealed_commit
  AFTER INSERT OR UPDATE ON atlas.releases
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION atlas.require_sealed_commit();


-- Checks a loaded release against its catalogue counts and seals it as staged.
CREATE OR REPLACE FUNCTION atlas.finish_loading(r text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  rel atlas.releases;
  actual bigint;
  actual_located bigint;
  first_ordinal bigint;
  last_ordinal bigint;
  dict_count bigint;
  detail_count bigint;
  geometry_bytes bigint;
BEGIN
  SELECT * INTO rel FROM atlas.releases WHERE release = r AND status = 'loading' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No loading release %', r;
  END IF;

  SELECT count(*), count(lon), min(ordinal), max(ordinal)
    INTO actual, actual_located, first_ordinal, last_ordinal
    FROM atlas.records WHERE release_key = rel.key;
  IF actual <> rel.expected_count OR actual_located <> rel.expected_located_count
     OR first_ordinal <> 0 OR last_ordinal <> rel.expected_count - 1 THEN
    RAISE EXCEPTION 'Incomplete release %: % records (% located), expected % (% located)',
      r, actual, actual_located, rel.expected_count, rel.expected_located_count;
  END IF;

  SELECT count(*), min(ordinal), max(ordinal) INTO detail_count, first_ordinal, last_ordinal
    FROM atlas.details WHERE release_key = rel.key;
  IF detail_count <> actual OR first_ordinal <> 0 OR last_ordinal <> actual - 1 THEN
    RAISE EXCEPTION 'Details of % do not match its records', r;
  END IF;

  SELECT count(*), min(ordinal), max(ordinal) INTO dict_count, first_ordinal, last_ordinal
    FROM atlas.dictionary WHERE release_key = rel.key;
  IF dict_count > 0 AND (first_ordinal <> 0 OR last_ordinal <> dict_count - 1) THEN
    RAISE EXCEPTION 'Incomplete dictionary for %', r;
  END IF;

  SELECT length(coordinates) INTO geometry_bytes
    FROM atlas.release_geometry WHERE release_key = rel.key;
  IF geometry_bytes IS DISTINCT FROM 16::bigint * rel.expected_count THEN
    RAISE EXCEPTION 'Geometry of % has % bytes, expected %', r, geometry_bytes, 16 * rel.expected_count;
  END IF;

  UPDATE atlas.releases SET status = 'staged' WHERE key = rel.key;
  INSERT INTO atlas.release_events (release, event, detail)
    VALUES (r, 'imported', jsonb_build_object('records', actual, 'located', actual_located,
                                               'identityVerified', rel.identity_verified,
                                               'identityScheme', rel.identity_scheme));
END $$;

CREATE OR REPLACE FUNCTION atlas.validate_release(r text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE atlas.releases SET status = 'validated'
    WHERE release = r AND status IN ('staged', 'validated');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release % is not staged or validated', r;
  END IF;
END $$;

-- Makes r the release the API serves for its dataset, in one transaction.
CREATE OR REPLACE FUNCTION atlas.activate_release(r text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d text;
  previous text;
BEGIN
  SELECT dataset INTO d FROM atlas.releases
    WHERE release = r AND status IN ('staged', 'validated') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release % is not staged or validated', r;
  END IF;
  SELECT release INTO previous FROM atlas.releases WHERE dataset = d AND is_active FOR UPDATE;
  IF previous = r THEN
    RETURN;
  END IF;
  IF previous IS NOT NULL THEN
    UPDATE atlas.releases SET is_active = false WHERE release = previous;
    INSERT INTO atlas.release_events (release, event, detail)
      VALUES (previous, 'deactivated', jsonb_build_object('replacedBy', r));
  END IF;
  UPDATE atlas.releases SET status = 'validated', is_active = true WHERE release = r;
  INSERT INTO atlas.release_events (release, event, detail)
    VALUES (r, 'activated', jsonb_build_object('replaced', previous));
END $$;

-- The only supported way to remove a release. Refuses the active release. Drops the records and
-- details partitions and deletes the dictionary and geometry rows; the releases row stays as an
-- audited tombstone, so the release ID can never be reused for different content.
CREATE OR REPLACE FUNCTION atlas.retire_release(r text, reason text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  rel atlas.releases;
  removed bigint;
BEGIN
  IF reason IS NULL OR btrim(reason) = '' THEN
    RAISE EXCEPTION 'Give a reason for retiring %', r;
  END IF;
  SELECT * INTO rel FROM atlas.releases WHERE release = r FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown release %', r;
  ELSIF rel.status = 'retired' THEN
    RAISE EXCEPTION 'Release % is already retired', r;
  ELSIF rel.is_active THEN
    RAISE EXCEPTION 'Release % is active; activate another release of % first', r, rel.dataset;
  END IF;
  SELECT count(*) INTO removed FROM atlas.records WHERE release_key = rel.key;
  UPDATE atlas.releases SET status = 'retired', retired_at = now() WHERE key = rel.key;
  DELETE FROM atlas.dictionary WHERE release_key = rel.key;
  DELETE FROM atlas.release_geometry WHERE release_key = rel.key;
  IF to_regclass(format('atlas.records_%s', rel.key)) IS NOT NULL THEN
    EXECUTE format('ALTER TABLE atlas.records DETACH PARTITION atlas.records_%s', rel.key);
    EXECUTE format('DROP TABLE atlas.records_%s', rel.key);
  END IF;
  IF to_regclass(format('atlas.details_%s', rel.key)) IS NOT NULL THEN
    EXECUTE format('ALTER TABLE atlas.details DETACH PARTITION atlas.details_%s', rel.key);
    EXECUTE format('DROP TABLE atlas.details_%s', rel.key);
  END IF;
  INSERT INTO atlas.release_events (release, event, detail)
    VALUES (r, 'retired', jsonb_build_object('reason', reason, 'records', removed));
END $$;

CREATE OR REPLACE VIEW atlas.active_releases AS
  SELECT * FROM atlas.releases WHERE status = 'validated' AND is_active;

CREATE OR REPLACE VIEW atlas.servable_releases AS
  SELECT * FROM atlas.releases WHERE status = 'validated';
