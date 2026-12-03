import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

interface MarkdownProps {
  children: string;
}

/** Tables scroll inside their own wrapper so a wide one never widens the page. */
const components: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="markdown__table">
      <table {...props} />
    </div>
  ),
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
};

/**
 * Model output is untrusted. `remark-gfm` adds tables, strikethrough, task lists and autolinks;
 * `rehype-sanitize` (default GitHub-style schema, which already covers those tags) removes scripts,
 * event handlers and `javascript:` links. Raw HTML in the text is not rendered at all.
 */
export function Markdown({ children }: MarkdownProps) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
