-- Version history.

CREATE TABLE versions (
  -- uuidv7 ids start with the time, so sorting by id sorts from old to new.
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  room_id       uuid NOT NULL REFERENCES rooms (id),
  kind          text NOT NULL CHECK (kind IN ('auto', 'named', 'restore')),
  name          text,
  content       text NOT NULL,
  -- Empty for automatic versions, which can contain the work of several people.
  author_id     uuid REFERENCES users (id),
  restored_from uuid REFERENCES versions (id),
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'named') = (name IS NOT NULL)),
  CHECK ((kind = 'restore') = (restored_from IS NOT NULL))
);

CREATE INDEX versions_room_id_idx ON versions (room_id, id);

-- History only grows. The database refuses to change or delete a version, so a bug
-- in the server cannot do it either.
CREATE FUNCTION refuse_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'versions cannot be changed or deleted';
END;
$$;

CREATE TRIGGER versions_are_permanent
  BEFORE UPDATE OR DELETE ON versions
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
