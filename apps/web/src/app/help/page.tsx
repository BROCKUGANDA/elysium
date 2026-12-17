import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, Panel, SectionHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { JsonLd } from '@/components/json-ld';
import { faqPageJsonLd } from '@/lib/structured-data';

export const metadata: Metadata = {
  title: 'Arena handbook',
  description: 'How ELYSIUM duels, deterministic scoring, proof-of-performance evidence, tournaments and responsible competition work.',
};

const FAQS = [
  {
    question: 'Do I need to share exchange API keys?',
    answer: 'No. HyperCore linking uses a wallet signature challenge and reads public account data on HyperCore testnet. External exchange adapters exist as interfaces but no credential flow is exposed in this build.',
  },
  {
    question: 'What happens if market data goes stale?',
    answer: 'Eligibility revalidates data freshness at match creation; during a match, stale source data blocks finalization rather than silently scoring incomplete evidence.',
  },
  {
    question: 'Can an organizer change the rules mid-match?',
    answer: 'No. Rulesets are immutable once published and referenced by hash on-chain.',
  },
  {
    question: 'Where do I see my rewards?',
    answer: 'Open Rewards. Prize and refund claims are pull-based: you send the claim transaction from the wallet that earned the allocation.',
  },
  {
    question: 'Where can I verify a result?',
    answer: 'Open the match or Evidence archive and inspect the verifier, which links the package digest and Merkle root to the on-chain EvidenceCommitment anchor.',
  },
];

const sections = [
  {
    id: 'duels',
    title: 'How duels work',
    body: [
      'A duel is a fixed-duration, equal-stake trading competition between two eligible HyperCore accounts. Both participants must have verified wallet ownership, a linked read-only HyperCore account, confirmed eligibility and testnet tUSDC for the entry stake.',
      'The organizer writes a ruleset and publishes it on-chain. Publishing locks the ruleset hash so scoring rules, leverage caps, market eligibility and duration cannot be changed after the match is created. A second trader joins by approving the exact stake and calling entry manager join.',
      'Once both entries are locked and the start time is reached, the match transitions through READY to ACTIVE. At the scheduled end, the worker snapshots final equity, scores both accounts with deterministic integer arithmetic, runs integrity checks and proposes the settlement on-chain.',
      'The result enters a dispute window. If no dispute is opened, anyone can finalize settlement, which pulls a protocol fee to treasury and allocates winner or refund rewards by pull-based claims.',
    ],
  },
  {
    id: 'scoring',
    title: 'Scoring and fair competition',
    body: [
      'Official performance uses equity-based net percentage return: (ending equity - starting equity) / starting equity, adjusted for external deposits and withdrawals under the ruleset policy. Realized PnL, unrealized PnL, trading fees and funding are all reflected in equity so a trader cannot win by merely depositing more capital.',
      'Scoring uses fixed-point integer arithmetic and a documented tie-break chain: highest verified net return, lowest maximum drawdown, higher consistency score, then shared placement if indistinguishable. Every score carries a scoring version.',
      'Available scoring modes include pure PnL, risk-adjusted (return divided by drawdown), consistency (penalizing volatility across snapshots), and team (equal-weight average of active squad members).',
      'Short durations can tempt extreme leverage. Duels support maximum leverage caps and maximum drawdown limits that are enforced as integrity rules, with disqualification reviewed through the admin console rather than automatic irreversible punishment.',
    ],
  },
  {
    id: 'evidence',
    title: 'Proof of Performance and trust model',
    body: [
      'Each match produces a canonical JSON evidence package: competition and ruleset metadata, participant and verified account references, starting and ending equity snapshots with source timestamps, normalized trading events, market data references with freshness, integrity checks, scoring version and result.',
      'The package digest and Merkle root are anchored on-chain through EvidenceCommitment. The public verifier recomputes the digest in your browser and compares it with the on-chain anchor.',
      'A cryptographic commitment proves the evidence you inspect is the same evidence that was scored and anchored. It does not by itself prove the underlying external venue told the truth. ELYSIUM records source provenance (HyperCore Info API, CoinGecko, EL1Read) and freshness for that reason.',
      'EL1Read is Elysium’s chain-native HyperCore market-data precompile. Its data is sequencer-attested and is not yet backed by a HyperCore state proof. The adapter stays closed until the official quickstart interface is verified against the live network; no precompile address or ABI is guessed. Until then, market eligibility uses the labelled HyperCore Info fallback and says so explicitly.',
    ],
  },
  {
    id: 'tournaments',
    title: 'Tournaments, squads and rankings',
    body: [
      'Tournament formats include single elimination, double elimination, round robin, Swiss, group stage, multi-stage, and seasonal league structures. Organizers open registration, then generate a deterministic seeded bracket; winners advance when matches finalize and prize schedules use basis points of the pool.',
      'Squads are groups of up to five traders. A team duel fields two or three active members per side and scores the equal-weight average of each member’s official net return. Squad ranking averages active members with at least one finalized duel.',
      'Ratings are Elo-style and update only on finalized results. Divisions progress from Initiate through Bronze, Silver, Gold, Platinum, Diamond, Sovereign and Eternal based on demonstrated rating and consistency, not entry fees.',
    ],
  },
  {
    id: 'responsible',
    title: 'Responsible competition',
    body: [
      'This demonstrator operates on Elysium testnet and local Anvil with testnet tUSDC only. No real-money prizes are offered or enabled.',
      'Eligibility confirmation, restricted-jurisdiction blocking, self-exclusion windows, transparent fees, dispute procedures and anti-manipulation rules are part of the product. Enabling real-money public competitions requires jurisdiction-specific legal, custody, compliance and independent security audit before launch.',
      'External supervisors cannot alter locked rulesets after publication or match start; every admin action is written to the audit ledger and most admin endpoints require explicit role checks.',
    ],
  },
  {
    id: 'faq',
    title: 'FAQ',
    body: FAQS.map((faq) => `${faq.question} ${faq.answer}`),
  },
];

export default function HelpPage() {
  return (
    <PageTransition>
      <JsonLd data={faqPageJsonLd(FAQS)} />
      <PageHeader eyebrow="Help & support" title="Arena handbook" sub="How ELYSIUM competitions, scoring, evidence, tournaments and responsible-competition controls work." actions={<Link href="/arena" className="btn btn-gold">Enter the arena</Link>} />
      <div className="grid gap-5 lg:grid-cols-[0.35fr_0.65fr]">
        <Panel className="h-fit p-5 lg:sticky lg:top-24">
          <div className="eyebrow mb-3">On this page</div>
          <nav className="space-y-1.5 text-sm">
            {sections.map((s) => <a key={s.id} href={`#${s.id}`} className="block rounded-md px-2 py-1.5 text-muted transition hover:bg-gold/5 hover:text-gold">{s.title}</a>)}
          </nav>
          <div className="hairline my-4" />
          <p className="text-[11px] leading-relaxed text-muted">Need operational help? Admins can review disputes and integrity alerts in the <Link href="/admin" className="text-gold hover:underline">admin console</Link>.</p>
        </Panel>
        <div className="space-y-5">
          {sections.map((s) => (
            <Panel key={s.id} className="scroll-mt-24 p-6" >
              <div id={s.id} className="scroll-mt-24">
                <SectionHeader eyebrow="Guide" title={s.title} />
                <div className="space-y-3 text-sm leading-relaxed text-silver">
                  {s.body.map((p, i) => <p key={i}>{p}</p>)}
                </div>
              </div>
            </Panel>
          ))}
        </div>
      </div>
    </PageTransition>
  );
}
