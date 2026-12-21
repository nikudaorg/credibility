/**
 * The cut mark: a removal happened here, and nothing else is disclosed.
 *
 * A glyph rather than an icon, so it inherits the type it sits in — it lands
 * in a serif headline, in body prose, and in a legend line, and has to sit on
 * the baseline of each. Sizing and colour live in `.diff__cut`.
 */
export function Scissors() {
  return <span className="scissors">✂️{'  '}</span>;
}
