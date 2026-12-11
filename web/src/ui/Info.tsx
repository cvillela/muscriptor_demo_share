// A small "i" that explains a setting on hover and keyboard focus.
export function Info({ text }: { text: string }) {
  return <i className="info" tabIndex={0} aria-label={text}>i<span className="tip" role="tooltip">{text}</span></i>;
}
