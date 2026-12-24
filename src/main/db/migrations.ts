/**
 * Forward-only migrations. Each entry runs once inside a transaction and `PRAGMA user_version`
 * records how many have run. Never edit a shipped entry; append a new one.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL, last_opened_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

  CREATE TABLE conversations (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL, agent_id TEXT NOT NULL, model TEXT, effort TEXT,
    permission TEXT NOT NULL CHECK (permission IN ('read-only','manual','automatic')),
    draft TEXT NOT NULL DEFAULT '', pending_handover TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX conversations_project ON conversations(project_id, updated_at DESC);

  -- One provider-side session per agent per conversation, so switching back can resume it.
  CREATE TABLE sessions (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL, provider_session_id TEXT NOT NULL,
    sent_memories TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL,
    PRIMARY KEY (conversation_id, agent_id)
  ) STRICT;

  CREATE TABLE messages (
    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    turn_id TEXT, role TEXT NOT NULL CHECK (role IN ('user','assistant','handover')),
    agent_id TEXT, content TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('streaming','complete','error','cancelled')),
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX messages_conversation ON messages(conversation_id, created_at);

  CREATE TABLE attachments (
    id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX attachments_message ON attachments(message_id);

  CREATE TABLE events (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
    turn_id TEXT, agent_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
    started_at INTEGER NOT NULL, ended_at INTEGER, detail TEXT NOT NULL DEFAULT '{}'
  ) STRICT;
  CREATE INDEX events_project ON events(project_id, started_at DESC);
  CREATE INDEX events_conversation ON events(conversation_id, started_at);

  CREATE TABLE checkpoints (
    turn_id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL, before_tree TEXT NOT NULL, after_tree TEXT, created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE file_changes (
    id TEXT PRIMARY KEY, turn_id TEXT NOT NULL REFERENCES checkpoints(turn_id) ON DELETE CASCADE,
    path TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('added','modified','deleted')),
    additions INTEGER NOT NULL, deletions INTEGER NOT NULL, reverted INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX file_changes_turn ON file_changes(turn_id);

  CREATE TABLE memories (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('user','automatic','import')),
    agent_id TEXT, conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
    pinned INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0,
    outdated INTEGER NOT NULL DEFAULT 0, shared INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX memories_project ON memories(project_id, updated_at DESC);

  CREATE VIRTUAL TABLE memories_fts USING fts5(title, content, content='memories', content_rowid='rowid', tokenize='porter unicode61');
  CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, title, content) VALUES (new.rowid, new.title, new.content);
  END;
  CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, content) VALUES ('delete', old.rowid, old.title, old.content);
  END;
  CREATE TRIGGER memories_au AFTER UPDATE OF title, content ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, content) VALUES ('delete', old.rowid, old.title, old.content);
    INSERT INTO memories_fts(rowid, title, content) VALUES (new.rowid, new.title, new.content);
  END;

  CREATE TABLE tasks (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, priority TEXT NOT NULL,
    agent_id TEXT, conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL, completed_at INTEGER
  ) STRICT;
  CREATE INDEX tasks_project ON tasks(project_id, created_at DESC);

  CREATE TABLE usage_records (
    turn_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL, usage TEXT NOT NULL, created_at INTEGER NOT NULL
  ) STRICT;
  `,
  `
  -- Parallel work: a conversation may run in its own copy of the project, made from \`base_tree\`.
  ALTER TABLE conversations ADD COLUMN role TEXT;
  ALTER TABLE conversations ADD COLUMN workspace TEXT;
  ALTER TABLE conversations ADD COLUMN base_tree TEXT;
  ALTER TABLE conversations ADD COLUMN group_id TEXT;
  -- The folder a checkpoint covers. NULL means the project folder itself.
  ALTER TABLE checkpoints ADD COLUMN root TEXT;

  CREATE TABLE memory_vectors (
    memory_id TEXT PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,
    model TEXT NOT NULL, memory_updated_at INTEGER NOT NULL, vector BLOB NOT NULL
  ) STRICT;
  `,
  `
  ALTER TABLE messages ADD COLUMN model TEXT;
  ALTER TABLE messages ADD COLUMN first_word_ms INTEGER;
  CREATE TABLE request_counts (
    agent_id TEXT NOT NULL, day TEXT NOT NULL, model TEXT NOT NULL, requests INTEGER NOT NULL,
    PRIMARY KEY (agent_id, day, model)
  ) STRICT;
  `,
  `
  -- Memories are text files in each project now. Vectors are only a cache, found by the text they were made from.
  -- The memories table stays until each project's own have been moved into its folder.
  DROP TABLE memory_vectors;
  CREATE TABLE memory_vectors (hash TEXT NOT NULL, model TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY (hash, model)) STRICT;
  `,
  `
  -- The 'full' permission is stored as 'automatic' with this set, because the older check on that column cannot change.
  ALTER TABLE conversations ADD COLUMN run_all INTEGER NOT NULL DEFAULT 0;
  `,
  `
  CREATE TABLE orchestra_runs (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, started_at INTEGER NOT NULL, data TEXT NOT NULL
  ) STRICT;
  CREATE INDEX orchestra_runs_by_project ON orchestra_runs(project_id, started_at);
  `
]
