import { z } from 'zod'

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),
  
  // GitHub API: GITHUB_TOKEN (single) and/or GITHUB_TOKENS (comma-separated, rotated on rate limit)
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_TOKENS: z.string().optional(),
  
  // App Configuration
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_APP_NAME: z.string().default('DevQuest'),
  
  // Analytics
  NEXT_PUBLIC_VERCEL_ANALYTICS_ID: z.string().optional(),
  
  // Admin Configuration
  ADMIN_KEY: z.string().min(1),
  
  // Environment
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
}).refine((e) => Boolean(e.GITHUB_TOKEN?.trim() || e.GITHUB_TOKENS?.trim()), {
  message: 'Set GITHUB_TOKEN or GITHUB_TOKENS',
  path: ['GITHUB_TOKEN'],
})

export const env = envSchema.parse(process.env)

export type Env = z.infer<typeof envSchema>
