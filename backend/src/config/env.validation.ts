export interface EnvConfig {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  CORS_ORIGIN: string;
  ENABLE_LOCAL_TEST_AUTH: boolean;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  ACCESS_TOKEN_TTL: string;
  REFRESH_TOKEN_TTL_DAYS: number;
  UPLOAD_DIR: string;
  MAX_UPLOAD_BYTES: number;
}

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const rawEnv = String(config.NODE_ENV ?? 'development');
  if (!['development', 'test', 'production'].includes(rawEnv)) {
    throw new Error(`Invalid NODE_ENV: ${rawEnv}`);
  }
  const nodeEnv = rawEnv as EnvConfig['NODE_ENV'];

  const port = Number(config.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${String(config.PORT)}`);
  }

  const databaseUrl = String(config.DATABASE_URL ?? '');
  if (!databaseUrl && nodeEnv === 'production') {
    throw new Error('DATABASE_URL is required in production');
  }

  const enableLocalTestAuth = String(config.ENABLE_LOCAL_TEST_AUTH ?? 'false') === 'true';
  if (nodeEnv === 'production' && enableLocalTestAuth) {
    throw new Error(
      'SECURITY VIOLATION: ENABLE_LOCAL_TEST_AUTH cannot be enabled when NODE_ENV=production',
    );
  }

  const jwtAccessSecret = String(
    config.JWT_ACCESS_SECRET ?? (nodeEnv === 'production' ? '' : 'dev-only-access-secret-change-in-prod-32chars'),
  );
  const jwtRefreshSecret = String(
    config.JWT_REFRESH_SECRET ?? (nodeEnv === 'production' ? '' : 'dev-only-refresh-secret-change-in-prod-32chars'),
  );

  if (nodeEnv === 'production' && (jwtAccessSecret.length < 32 || jwtRefreshSecret.length < 32)) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be >= 32 chars in production');
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    CORS_ORIGIN: String(config.CORS_ORIGIN ?? 'http://localhost:5173'),
    ENABLE_LOCAL_TEST_AUTH: enableLocalTestAuth,
    JWT_ACCESS_SECRET: jwtAccessSecret,
    JWT_REFRESH_SECRET: jwtRefreshSecret,
    ACCESS_TOKEN_TTL: String(config.ACCESS_TOKEN_TTL ?? '15m'),
    REFRESH_TOKEN_TTL_DAYS: Number(config.REFRESH_TOKEN_TTL_DAYS ?? 3650),
    UPLOAD_DIR: String(config.UPLOAD_DIR ?? './uploads'),
    MAX_UPLOAD_BYTES: Number(config.MAX_UPLOAD_BYTES ?? 5242880),
  };
}
