import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { Database } from "../../../platform/db/database.js";
import { decrypt, encrypt } from "../../../platform/crypto.js";
import { tokenDigest } from "./session.repository.js";
import { AppError } from "../../../platform/http/app-error.js";

type Factor = {
  id: string;
  secret_encrypted: Buffer;
  last_used_step: string | null;
};

@Injectable()
export class MfaRepository {
  constructor(private readonly db: Database) {}

  async setup(userId: string, login: string, encryptionKey: Buffer) {
    const tx = this.db.tx();
    if (
      (
        await tx.execute(
          sql`select 1 from core.mfa_factors where user_id=${userId} and confirmed_at is not null`,
        )
      ).rowCount
    ) {
      throw new AppError(409, "INVALID_STATE");
    }
    const secret = new Secret({ size: 20 });
    const value = encrypt(encryptionKey, Buffer.from(secret.base32));
    await tx.execute(sql`
      insert into core.mfa_factors(user_id,secret_encrypted) values(${userId},${value})
      on conflict(user_id) where confirmed_at is null do update set secret_encrypted=excluded.secret_encrypted
    `);
    return {
      secret: secret.base32,
      otpauthUri: new TOTP({ issuer: "AGD", label: login, secret }).toString(),
    };
  }

  async validate(
    userId: string,
    login: string,
    token: string,
    confirm: boolean,
    encryptionKey: Buffer,
  ) {
    const tx = this.db.tx();
    const row = (
      await tx.execute<Factor>(sql`
      select id,secret_encrypted,last_used_step from core.mfa_factors where user_id=${userId}
        and (confirmed_at is null)=${confirm} for update
    `)
    ).rows[0];
    if (!row) throw new AppError(409, "INVALID_STATE");
    const secret = decrypt(encryptionKey, row.secret_encrypted).toString(
      "ascii",
    );
    const otp = new TOTP({ issuer: "AGD", label: login, secret });
    const now = Date.now();
    const delta = otp.validate({ token, timestamp: now, window: 1 });
    if (delta === null) return false;
    const step = otp.counter({ timestamp: now }) + delta;
    if (row.last_used_step !== null && step <= Number(row.last_used_step))
      return false;
    await tx.execute(sql`update core.mfa_factors set last_used_step=${step},
      confirmed_at=coalesce(confirmed_at,clock_timestamp()) where id=${row.id}`);
    return true;
  }

  async generateRecoveryCodes(userId: string) {
    const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const codes = new Set<string>();
    // This alphabet has fewer than 32 symbols, so discard excess byte values to avoid bias.
    while (codes.size < 10) {
      let value = "";
      while (value.length < 10) {
        const byte = randomBytes(1)[0] ?? 255;
        if (byte >= Math.floor(256 / alphabet.length) * alphabet.length)
          continue;
        value += alphabet[byte % alphabet.length];
      }
      codes.add(value.slice(0, 5) + "-" + value.slice(5));
    }
    for (const code of codes) {
      await this.db.tx().execute(sql`
        insert into core.recovery_codes(user_id,code_hash) values(${userId},${tokenDigest(code)})
      `);
    }
    return [...codes];
  }

  async consumeRecoveryCode(userId: string, code: string) {
    const result = await this.db.tx().execute(sql`
      update core.recovery_codes set used_at=clock_timestamp()
      where user_id=${userId} and code_hash=${tokenDigest(code)} and used_at is null returning id
    `);
    return Boolean(result.rowCount);
  }
}
