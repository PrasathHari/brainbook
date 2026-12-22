export const E2E_PORTS = {
  app: 3005,
  postgres: 5439,
  supabaseAuth: 54391,
  geminiMock: 54392,
} as const;

export const E2E_ENV = {
  NEXT_DIST_DIR: '.next-e2e',
  NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${E2E_PORTS.app}`,
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${E2E_PORTS.supabaseAuth}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_e2e_mock_key',
  SUPABASE_SECRET_KEY: 'sb_secret_e2e_mock_key',
  DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${E2E_PORTS.postgres}/postgres`,
  DB_MAX_CONNECTIONS: '1',
  GOOGLE_AI_API_KEY: 'e2e_mock_gemini_api_key',
  GEMINI_BASE_URL: `http://127.0.0.1:${E2E_PORTS.geminiMock}`,
} as const;
