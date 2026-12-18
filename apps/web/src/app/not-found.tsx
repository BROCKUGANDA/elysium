import Link from 'next/link';
import { Glyph } from '@/components/glyphs/Glyph';

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 py-24 text-center">
      <div className="relative flex h-20 w-20 items-center justify-center">
        <span className="pulse-ring absolute inset-0 rounded-full border border-gold/30" />
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-gold/45 bg-gold/5">
          <Glyph name="crest" size={28} className="text-gold" />
        </span>
      </div>
      <h1 className="mt-6 font-display text-2xl text-ink md:text-3xl">Lost in the arena</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">That page is not on the card. Check the link or head back to the floor.</p>
      <Link href="/" className="btn btn-gold mt-6">Back to the arena</Link>
    </div>
  );
}
