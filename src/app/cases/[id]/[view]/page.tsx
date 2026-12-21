import type { Metadata } from 'next';
import { CaseConsole } from '../CaseConsole';

/** What each address is, for a link shared out of context. */
const VIEW_TITLE: Record<string, string> = {
  criteria: 'Resolution criteria',
  evidence: 'What the finding rests on',
  history: 'Case history',
  review: 'What review changed',
  record: 'Record details'
};

export async function generateMetadata({
  params
}: {
  params: Promise<{ id: string; view: string }>;
}): Promise<Metadata> {
  const { id, view } = await params;
  const stage = VIEW_TITLE[view];
  return { title: stage ? `${stage} · Case ${id}` : `Case ${id}` };
}

/**
 * One stage of the case: criteria, evidence, history, review, or record.
 * The component reads which from the route and refuses any other.
 *
 * A sibling of the static `procedure` route, which Next matches ahead of this
 * dynamic segment, so the methods appendix keeps its address.
 */
export default function CaseStagePage() {
  return <CaseConsole />;
}
