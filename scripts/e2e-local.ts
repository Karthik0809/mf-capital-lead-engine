import { createMetaLead, handleInbound } from '../lib/agent/qualify';
import { approveOffer, closeDeal, recordDeposit } from '../lib/dispositions';
import { db } from '../lib/store';
import type { Lead, Underwriting } from '../lib/types';
(async () => {
  const s = await db();
  const { lead } = await createMetaLead(s);
  for (const t of ["yes that's me", 'Going through a divorce and we have to split everything', 'within 45 days', 'needs a new roof and the kitchen is dated', 'my ex still lives there', 'around 160k', 'we owe about 70k, payments are current', 'tomorrow at 11am']) {
    const r = await handleInbound(s, lead.id, t);
    console.log('>', t, '|', r.lead.status, r.lead.qualification?.classification, r.lead.qualification?.score, '|', r.replies.map((x) => x.body.slice(0, 60)).join(' / '));
  }
  const l = (await s.get<Lead>('leads', lead.id))!;
  console.log('answers', JSON.stringify(l.qualification?.answers));
  const uw = (await s.get<Underwriting>('underwriting', l.underwritingId!))!;
  console.log('UW', uw.arv, uw.mao, uw.sellerAsk, uw.recommendation);
  const { deal, matches } = await approveOffer(s, uw.id);
  console.log('deal', deal.status, matches.length);
  console.log('deposit', (await recordDeposit(s, deal.id, matches[0].buyer.id, 5000)).status, 'close', (await closeDeal(s, deal.id)).status);
})();
