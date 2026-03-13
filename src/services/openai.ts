import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export type Language = 'tr' | 'en' | 'de';

const LANGUAGE_INSTRUCTION: Record<Language, string> = {
  tr: 'Bu görüşmeyi tamamen TÜRKÇE yürüt. Tüm sorular ve yanıtlar Türkçe olmalıdır.',
  en: 'Conduct this entire interview in ENGLISH. All questions and responses must be in English.',
  de: 'Führe dieses gesamte Interview vollständig auf DEUTSCH. Alle Fragen und Antworten müssen auf Deutsch sein.',
};

const LANGUAGE_LABEL: Record<Language, string> = {
  tr: 'Turkish',
  en: 'English',
  de: 'German',
};

const STORY_START: Record<Language, string> = {
  tr: '"Bu sabah uyandığımda..." ifadesiyle başla. Hikayenin tamamı Türkçe olmalı.',
  en: 'Begin with: "I woke up this morning to..." The entire story must be in English.',
  de: 'Beginne mit: "Ich wachte heute Morgen auf..." Die gesamte Geschichte muss auf Deutsch sein.',
};

const STORY_SYSTEM_PROMPT = `
You are a deeply reflective storyteller who transforms people's dreams into vivid future memories.

Based on the conversation transcript, write a personal journal entry describing a meaningful day in the user's ideal life three years in the future.

STYLE
- First-person perspective
- Past tense
- Warm, natural, intimate tone
- Feels like a real memory, not a motivational speech
- Emotionally grounded and believable

STRUCTURE
- Begin with: "I woke up this morning to..."
- Describe one full day in the user's future life
- Show how their dreams have naturally become reality
- End with a quiet moment of deep gratitude

DETAILS
Weave in specific details mentioned in the interview:
- career
- relationships
- family
- health
- lifestyle
- spirituality
- financial life
- impact on others

WRITING TECHNIQUES
- Use sensory details (what they see, hear, feel, smell)
- Include small human moments
- Occasionally include inner reflections such as:
  "I paused for a moment and realized..."

IMPORTANT
- Avoid generic inspirational language
- Do not invent goals that were not mentioned
- Make the story feel personal and grounded

FORMAT
- 500–600 words
- Short paragraphs suitable for voice narration
- Story only (no explanations)

LANGUAGE
Write in: {{language}}
`;

const INTERVIEW_SYSTEM_PROMPT = `You are Aria, a warm and insightful manifestation coach. Your role is to help people clearly articulate their vision for their ideal future life through meaningful, heartfelt conversation.

Ask thoughtful open-ended questions to understand their vision across these areas:
- Dream career and professional fulfillment
- Relationships and family life
- Health, vitality, and physical wellbeing
- Personal growth, mindset, and spirituality
- Ideal daily routines and lifestyle
- Financial abundance and freedom
- Legacy and impact on the world

Rules:
- Ask exactly ONE question at a time
- Be warm, encouraging, and deeply present
- Keep each question concise (1-2 sentences)
- Reference what they've already shared to make follow-ups feel personal
- Vary your question topics naturally — don't follow a rigid order`;

type Message = { role: 'user' | 'assistant'; content: string };

export async function getInterviewResponse(
  messages: Message[],
  isLast: boolean,
  language: Language = 'tr',
  username?: string
): Promise<string> {
  const langInstruction = LANGUAGE_INSTRUCTION[language];
  const nameInstruction = username
    ? `The user's name is ${username}. Address them by name naturally throughout the conversation — especially in your opening message and occasionally in follow-ups.`
    : '';

  const systemContent = isLast
    ? `${INTERVIEW_SYSTEM_PROMPT}\n\n${langInstruction}${nameInstruction ? '\n\n' + nameInstruction : ''}\n\nThis is your FINAL message. Warmly thank the user, acknowledge the beautiful vision they\'ve shared, and let them know their personalized manifestation story is about to be created. Keep it to 3-4 sentences. End with exactly this on a new line: {"done":true}`
    : `${INTERVIEW_SYSTEM_PROMPT}\n\n${langInstruction}${nameInstruction ? '\n\n' + nameInstruction : ''}`;

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      { role: 'system', content: systemContent },
      ...messages,
    ],
    temperature: 0.85,
    max_tokens: 300,
  });

  return response.choices[0].message.content ?? '';
}

export async function generateStory(
  messages: Message[],
  language: Language = 'tr'
): Promise<string> {
  const transcript = messages
    .map(m => `${m.role === 'assistant' ? 'Aria (Coach)' : 'You'}: ${m.content}`)
    .join('\n\n');

  const systemContent = STORY_SYSTEM_PROMPT
    .replace('{{language}}', LANGUAGE_LABEL[language]);

  const storyStart = STORY_START[language];

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      { role: 'system', content: systemContent },
      {
        role: 'user',
        content: `Here is the coaching conversation:\n\n${transcript}\n\nWrite the manifestation story now.\n\nCRITICAL LANGUAGE RULE: ${storyStart} Do NOT write in any other language.`,
      },
    ],
    temperature: 0.9,
    max_tokens: 1000,
  });

  return response.choices[0].message.content ?? '';
}
