import "server-only";
// SQLite nativo (node:sqlite). Todo campo *_enc é AES-256-GCM; nenhum dado pessoal em texto puro.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { CFG } from "./config";

const g = globalThis as unknown as { __posturaDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (g.__posturaDb) return g.__posturaDb;
  const arquivo = path.resolve(/* turbopackIgnore: true */ process.cwd(), CFG.caminhoBanco);
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const banco = new DatabaseSync(arquivo, { timeout: 5000 });
  banco.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;

    CREATE TABLE IF NOT EXISTS usuarios (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      email_idx       TEXT NOT NULL UNIQUE,     -- HMAC-SHA256 do e-mail
      email_enc       TEXT NOT NULL,            -- AES-256-GCM
      nome_enc        TEXT NOT NULL,            -- AES-256-GCM
      senha_hash      TEXT NOT NULL,            -- Argon2id (PHC)
      papel           TEXT NOT NULL CHECK (papel IN ('normal', 'admin')),
      totp_enc        TEXT,                     -- segredo TOTP, AES-256-GCM (só admin)
      totp_ativo      INTEGER NOT NULL DEFAULT 0,
      totp_ultimo     INTEGER NOT NULL DEFAULT 0, -- último passo TOTP aceito (anti-replay)
      criado_em       INTEGER NOT NULL,
      ultimo_login    INTEGER,
      falhas_login    INTEGER NOT NULL DEFAULT 0,
      bloqueado_ate   INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sessoes (
      token_hash  TEXT PRIMARY KEY,             -- SHA-256 do token
      usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      criada_em   INTEGER NOT NULL,
      expira_em   INTEGER NOT NULL,
      ip_enc      TEXT NOT NULL,
      ua_enc      TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessoes_usuario ON sessoes(usuario_id);

    -- Pré-autenticação: senha conferida, aguardando o código 2FA (ou a ativação do 2FA)
    CREATE TABLE IF NOT EXISTS pre_auth (
      token_hash  TEXT PRIMARY KEY,
      usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      finalidade  TEXT NOT NULL CHECK (finalidade IN ('login', 'ativar')),
      expira_em   INTEGER NOT NULL,
      tentativas  INTEGER NOT NULL DEFAULT 0,
      ip_enc      TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS eventos_seguranca (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      em          INTEGER NOT NULL,
      tipo        TEXT NOT NULL,
      usuario_id  INTEGER,
      ip_enc      TEXT
    );
  `);
  const limpar = () => {
    const agora = Date.now();
    banco.prepare("DELETE FROM sessoes WHERE expira_em < ?").run(agora);
    banco.prepare("DELETE FROM pre_auth WHERE expira_em < ?").run(agora);
    banco.prepare("DELETE FROM eventos_seguranca WHERE id NOT IN (SELECT id FROM eventos_seguranca ORDER BY id DESC LIMIT 5000)").run();
  };
  limpar();
  setInterval(limpar, 60_000).unref();
  g.__posturaDb = banco;
  return banco;
}

export type LinhaUsuario = {
  id: number; email_idx: string; email_enc: string; nome_enc: string; senha_hash: string;
  papel: "normal" | "admin"; totp_enc: string | null; totp_ativo: number; totp_ultimo: number;
  criado_em: number; ultimo_login: number | null; falhas_login: number; bloqueado_ate: number;
};
