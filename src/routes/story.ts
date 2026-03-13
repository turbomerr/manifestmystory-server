import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { supabaseAdmin } from '../services/supabase';
import { generateStory, Language } from '../services/openai';

const router = Router();

router.post('/generate', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  const { interviewId } = req.body as { interviewId: string };

  if (!interviewId) {
    res.status(400).json({ error: 'interviewId required' });
    return;
  }

  try {
    const { data: interview, error: iErr } = await supabaseAdmin
      .from('interviews')
      .select('*')
      .eq('id', interviewId)
      .eq('user_id', req.userId)
      .single();

    if (iErr || !interview) {
      res.status(404).json({ error: 'Interview not found' });
      return;
    }

    if (interview.status !== 'completed') {
      res.status(400).json({ error: 'Interview not yet completed' });
      return;
    }

    const lang: Language = interview.language ?? 'tr';
    const content = await generateStory(interview.messages, lang);

    const { data: story, error: sErr } = await supabaseAdmin
      .from('stories')
      .insert({ user_id: req.userId, interview_id: interviewId, content, language: lang })
      .select()
      .single();

    if (sErr) throw sErr;
    res.json(story);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to generate story' });
  }
});

router.get('/', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('stories')
      .select('*')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json(data);
  } catch {
    res.status(500).json({ error: 'Failed to fetch stories' });
  }
});

router.get('/:id', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('stories')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .single();

    if (error || !data) {
      res.status(404).json({ error: 'Story not found' });
      return;
    }

    res.json(data);
  } catch {
    res.status(500).json({ error: 'Failed to fetch story' });
  }
});

export default router;
