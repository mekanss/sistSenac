CREATE TABLE IF NOT EXISTS app_users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text UNIQUE NOT NULL,
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL
);
CREATE TABLE IF NOT EXISTS classes (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text UNIQUE NOT NULL,
  data jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS candidates (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket integer UNIQUE NOT NULL CHECK (ticket BETWEEN 1 AND 1000),
  class_id integer REFERENCES classes(id),
  registration jsonb NOT NULL,
  form jsonb NOT NULL DEFAULT '{}',
  interview jsonb NOT NULL DEFAULT '{}',
  form_status text NOT NULL DEFAULT 'pending' CHECK (form_status IN ('pending','draft','done')),
  interview_status text NOT NULL DEFAULT 'pending' CHECK (interview_status IN ('pending','draft','done')),
  frequency numeric CHECK (frequency BETWEEN 0 AND 100),
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS notes (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  candidate_id integer REFERENCES candidates(id) ON DELETE CASCADE,
  class_id integer NOT NULL REFERENCES classes(id),
  kind text NOT NULL CHECK (kind IN ('perception','diary','individual')),
  data jsonb NOT NULL,
  user_id integer NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin','interviewer','viewer'));
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS tracking jsonb NOT NULL DEFAULT '{}';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS created_by integer REFERENCES app_users(id);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS updated_by integer REFERENCES app_users(id);
