import { Router, Response } from 'express';
import multer from 'multer';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { supabaseAdmin } from '../services/supabase';
import { cloneVoice, deleteVoice, generateSpeech } from '../services/elevenlabs';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.post(
  '/clone',
  requireAuth,
  upload.single('audio'),
  async (req: AuthRequest, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: 'Audio file required' });
      return;
    }

    const { storyId } = req.body as { storyId?: string };

    try {
      // Delete previous voice clone for this story (prevents voice slot buildup)
      if (storyId) {
        const { data: story } = await supabaseAdmin
          .from('stories')
          .select('voice_id')
          .eq('id', storyId)
          .eq('user_id', req.userId)
          .single();

        if (story?.voice_id) {
          await deleteVoice(story.voice_id);
          console.log(`[Voice] Deleted old voice ${story.voice_id} for story ${storyId}`);
        }
      }

      const voiceName = `MSS_${(req.userId ?? '').slice(0, 8)}_${Date.now()}`;
      const voiceId = await cloneVoice(
        req.file.buffer,
        req.file.originalname || 'voice-sample.webm',
        voiceName
      );

      res.json({ voiceId });
    } catch (err) {
      console.error('[Voice] Clone error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to clone voice';
      res.status(500).json({ error: msg });
    }
  }
);

router.post('/generate', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  const { storyId, voiceId } = req.body as { storyId: string; voiceId: string };

  if (!storyId || !voiceId) {
    res.status(400).json({ error: 'storyId and voiceId required' });
    return;
  }

  try {
    // Atomic credit decrement: only decrements if credits > 0
    const { data: creditData, error: creditError } = await supabaseAdmin
      .rpc('use_voice_credit', { user_id: req.userId });

    if (creditError) throw creditError;

    if ((creditData as number) < 0) {
      res.status(403).json({ error: 'No voice credits remaining', code: 'UPGRADE_REQUIRED' });
      return;
    }

    const { data: story, error } = await supabaseAdmin
      .from('stories')
      .select('content')
      .eq('id', storyId)
      .eq('user_id', req.userId)
      .single();

    if (error || !story) {
      // Rollback credit
      await supabaseAdmin
        .from('profiles')
        .update({ voice_credits: creditData as number + 1 })
        .eq('id', req.userId);
      res.status(404).json({ error: 'Story not found' });
      return;
    }

    let audioBuffer: Buffer;
    try {
      audioBuffer = await generateSpeech(story.content, voiceId);
    } catch (ttsErr) {
      // Rollback credit on TTS failure
      await supabaseAdmin
        .from('profiles')
        .update({ voice_credits: creditData as number + 1 })
        .eq('id', req.userId);
      throw ttsErr;
    }

    const filePath = `${req.userId}/${storyId}.mp3`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from('audio')
      .upload(filePath, audioBuffer, { contentType: 'audio/mpeg', upsert: true });

    if (uploadError) {
      await supabaseAdmin
        .from('profiles')
        .update({ voice_credits: creditData as number + 1 })
        .eq('id', req.userId);
      throw uploadError;
    }

    const { data: { publicUrl } } = supabaseAdmin.storage
      .from('audio')
      .getPublicUrl(filePath);

    await supabaseAdmin
      .from('stories')
      .update({ audio_url: publicUrl, voice_id: voiceId })
      .eq('id', storyId);

    res.json({ audioUrl: publicUrl });
  } catch (err) {
    console.error('[Voice] Generate error:', err);
    const msg = err instanceof Error ? err.message : 'Failed to generate audio';
    res.status(500).json({ error: msg });
  }
});

export default router;
