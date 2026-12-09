import type { BibleHeading } from '@/lib/bibleTypes';

// Source headings stay outside the numbered verse interaction, so they never
// change verse references, token offsets, highlights, or saved notes.
export default function ScriptureHeadings({ headings, beforeVerse, textSizeClass }: {
  headings: BibleHeading[];
  beforeVerse: number;
  textSizeClass: string;
}) {
  return <>{headings.filter((heading) => heading.beforeVerse === beforeVerse).map((heading, index) => (
    <p key={index} translate="no" className={`font-serif italic text-ivory-300 py-3 ${textSizeClass}`}>
      {heading.text}
    </p>
  ))}</>;
}
