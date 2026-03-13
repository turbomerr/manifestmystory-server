import { Router, Request, Response } from 'express';
import Stripe from 'stripe';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { supabaseAdmin } from '../services/supabase';

const router = Router();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

type PlanType = 'one_time' | 'subscription';

router.post('/checkout', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  const { planType, storyId } = req.body as { planType: PlanType; storyId?: string };

  if (!planType || !['one_time', 'subscription'].includes(planType)) {
    res.status(400).json({ error: 'planType must be one_time or subscription' });
    return;
  }

  try {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', req.userId)
      .single();

    const priceId = planType === 'one_time'
      ? process.env.STRIPE_ONE_TIME_PRICE_ID!
      : process.env.STRIPE_SUBSCRIPTION_PRICE_ID!;

    const successUrl = storyId
      ? `${process.env.CLIENT_URL}/stories/${storyId}?payment=success`
      : `${process.env.CLIENT_URL}/dashboard?payment=success`;

    const mode = planType === 'one_time' ? 'payment' : 'subscription';

    const session = await stripe.checkout.sessions.create({
      mode,
      payment_method_types: mode === 'payment' ? ['card', 'paypal'] : ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      customer: profile?.stripe_customer_id ?? undefined,
      metadata: { userId: req.userId!, planType },
      success_url: successUrl,
      cancel_url: `${process.env.CLIENT_URL}/pricing`,
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

router.post('/webhook', async (req: Request, res: Response): Promise<void> => {
  const sig = req.headers['stripe-signature'] as string;
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch {
    res.status(400).json({ error: 'Webhook signature verification failed' });
    return;
  }

  // One-time payment completed
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.userId;
    const planType = session.metadata?.planType as PlanType | undefined;
    const customerId = session.customer as string;

    console.log('[Stripe] checkout.session.completed', { userId, planType, customerId });

    if (userId && planType === 'one_time') {
      const { error } = await supabaseAdmin
        .from('profiles')
        .update({ plan: 'one_time', stripe_customer_id: customerId, voice_credits: 1 })
        .eq('id', userId);
      if (error) console.error('[Stripe] one_time update error:', error);
      else console.log('[Stripe] one_time credits applied for user', userId);
    }

    if (userId && planType === 'subscription') {
      const subscriptionId = session.subscription as string;

      const { data: currentProfile } = await supabaseAdmin
        .from('profiles')
        .select('plan, voice_credits')
        .eq('id', userId)
        .single();

      const carryOver = currentProfile?.plan === 'one_time' ? (currentProfile?.voice_credits ?? 0) : 0;
      const totalCredits = 5 + carryOver;

      const { error } = await supabaseAdmin
        .from('profiles')
        .update({
          plan: 'subscription',
          stripe_customer_id: customerId,
          stripe_subscription_id: subscriptionId,
          voice_credits: totalCredits,
        })
        .eq('id', userId);
      if (error) console.error('[Stripe] subscription update error:', error);
      else console.log(`[Stripe] subscription credits applied for user ${userId} (5 + ${carryOver} carry-over = ${totalCredits})`);
    }
  }

  // Monthly subscription renewal — reset credits to 5
  if (event.type === 'invoice.payment_succeeded') {
    const invoice = event.data.object as Stripe.Invoice;
    if (invoice.billing_reason === 'subscription_cycle') {
      const customerId = invoice.customer as string;
      await supabaseAdmin
        .from('profiles')
        .update({ voice_credits: 5 })
        .eq('stripe_customer_id', customerId);
    }
  }

  // Subscription cancelled — downgrade to free
  if (event.type === 'customer.subscription.deleted') {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId = subscription.customer as string;

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('stripe_customer_id', customerId)
      .single();

    if (profile) {
      await supabaseAdmin
        .from('profiles')
        .update({ plan: 'free', voice_credits: 0, stripe_subscription_id: null })
        .eq('id', profile.id);
    }
  }

  res.json({ received: true });
});

export default router;
