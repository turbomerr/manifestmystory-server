import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { supabaseAdmin } from '../services/supabase';
import { getInterviewResponse, Language } from '../services/openai';

const router = Router();

const VALID_LANGUAGES: Language[] = ['tr', 'en', 'de'];

router.post('/start', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  const { language = 'tr' } = req.body as { language?: Language };
  const lang: Language = VALID_LANGUAGES.includes(language) ? language : 'tr';

  try {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('username')
      .eq('id', req.userId)
      .single();

    const username = profile?.username ?? undefined;

    const { data, error } = await supabaseAdmin
      .from('interviews')
      .insert({ user_id: req.userId, messages: [], status: 'in_progress', language: lang })
      .select()
      .single();

    if (error) throw error;

    const firstQuestion = await getInterviewResponse([], false, lang, username);
    const messages = [{ role: 'assistant', content: firstQuestion }];

    await supabaseAdmin
      .from('interviews')
      .update({ messages })
      .eq('id', data.id);

    res.json({
      interviewId: data.id,
      message: firstQuestion,
      questionNumber: 0,
      totalQuestions: 8,
      language: lang,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to start interview' });
  }
});

router.post('/message', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  const { interviewId, content } = req.body as { interviewId: string; content: string };

  if (!interviewId || !content) {
    res.status(400).json({ error: 'interviewId and content required' });
    return;
  }

  try {
    const { data: interview, error } = await supabaseAdmin
      .from('interviews')
      .select('*')
      .eq('id', interviewId)
      .eq('user_id', req.userId)
      .single();

    if (error || !interview) {
      res.status(404).json({ error: 'Interview not found' });
      return;
    }

    if (interview.status === 'completed') {
      res.status(400).json({ error: 'Interview already completed' });
      return;
    }

    const lang: Language = VALID_LANGUAGES.includes(interview.language) ? interview.language : 'tr';

    type Message = { role: 'user' | 'assistant'; content: string };
    const messages: Message[] = [...interview.messages, { role: 'user', content }];
    const userCount = messages.filter(m => m.role === 'user').length;
    const isLast = userCount >= 8;

    const aiResponse = await getInterviewResponse(messages, isLast, lang);
    const isDone = isLast || aiResponse.includes('{"done":true}');
    const cleanResponse = aiResponse.replace(/\{"done":true\}/g, '').trim();

    messages.push({ role: 'assistant', content: cleanResponse });

    await supabaseAdmin
      .from('interviews')
      .update({ messages, status: isDone ? 'completed' : 'in_progress' })
      .eq('id', interviewId);

    res.json({
      message: cleanResponse,
      completed: isDone,
      questionNumber: Math.min(userCount, 8),
      totalQuestions: 8,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to process message' });
  }
});

router.get('/:id', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('interviews')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .single();

    if (error || !data) {
      res.status(404).json({ error: 'Interview not found' });
      return;
    }

    res.json(data);
  } catch {
    res.status(500).json({ error: 'Failed to fetch interview' });
  }
});

export default router;
