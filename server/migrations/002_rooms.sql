-- Rooms, the people in them, and invite links.

CREATE TABLE rooms (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title      text NOT NULL,
  language   text NOT NULL CHECK (language IN ('plain', 'javascript', 'python', 'cpp')),
  -- The Yjs document in its binary format. NULL until somebody types.
  document   bytea,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE room_members (
  room_id   uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX room_members_user_id_idx ON room_members (user_id);

-- The database itself guarantees that a room never has two owners.
CREATE UNIQUE INDEX room_members_one_owner_idx ON room_members (room_id) WHERE role = 'owner';

CREATE TABLE invites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  -- Nobody can become an owner through a link.
  role       text NOT NULL CHECK (role IN ('editor', 'viewer')),
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX invites_room_id_idx ON invites (room_id);
