import type { Metadata } from 'next';
import { CaseConsole } from './CaseConsole';

/**
 * The case identifier, at least, in the title. The record itself is loaded in
 * the browser, so the statement cannot be named here without a second
 * server-side fetch of it — but a shared link that says only the site's name
 * tells the recipient nothing about what they are being sent.
 *
 * Whether a crawler may index this page is decided by the layout, which reads
 * the record's state once for the case and every view of it.
 */
export async function generateMetadata({
  params
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `Case ${id}` };
}

/** The console at rest. The stages live at ./[view]. */
export default function CasePage() {
  return <CaseConsole />;
}
