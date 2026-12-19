import ReactMarkdown from "react-markdown";

/** Safe Markdown preview: raw HTML in notes is never rendered, and unsafe link types are dropped. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
