import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { supabaseAdmin } from '../services/supabase';

export async function requireVoiceCredit(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('voice_credits, plan')
    .eq('id', req.userId)
    .single();

  if (!profile || profile.voice_credits <= 0) {
    res.status(403).json({ error: 'No voice credits remaining', code: 'UPGRADE_REQUIRED' });
    return;
  }

  next();
}
