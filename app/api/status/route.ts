import { config } from '@/lib/server/ai';
export const dynamic = 'force-dynamic';
export const GET = () => Response.json({ ai: config().ready });
