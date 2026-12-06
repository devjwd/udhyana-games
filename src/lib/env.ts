const environmentSchema = {
  DATABASE_URL: 'postgres-url',
  DIRECT_URL: 'postgres-url',
  NEXTAUTH_SECRET: 'secret',
  NEXTAUTH_URL: 'url',
  TERMINAL_SECRET: 'secret',
  POD_TOKEN: 'secret',
} as const;

type EnvironmentKey = keyof typeof environmentSchema;

function readEnvironmentValue(key: EnvironmentKey): string {
  const value = process.env[key]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  if (environmentSchema[key] === 'url' || environmentSchema[key] === 'postgres-url') {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`Environment variable ${key} must be a valid URL`);
    }

    if (
      environmentSchema[key] === 'postgres-url' &&
      parsed.protocol !== 'postgres:' &&
      parsed.protocol !== 'postgresql:'
    ) {
      throw new Error(`Environment variable ${key} must be a PostgreSQL URL`);
    }
  }

  return value;
}

export const env = {
  get DATABASE_URL() {
    return readEnvironmentValue('DATABASE_URL');
  },
  get DIRECT_URL() {
    return readEnvironmentValue('DIRECT_URL');
  },
  get NEXTAUTH_SECRET() {
    return readEnvironmentValue('NEXTAUTH_SECRET');
  },
  get NEXTAUTH_URL() {
    return readEnvironmentValue('NEXTAUTH_URL');
  },
  get TERMINAL_SECRET() {
    return readEnvironmentValue('TERMINAL_SECRET');
  },
  get POD_TOKEN() {
    return readEnvironmentValue('POD_TOKEN');
  },
};

export function validateEnvironment(): void {
  for (const key of Object.keys(environmentSchema) as EnvironmentKey[]) {
    readEnvironmentValue(key);
  }
}
