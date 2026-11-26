import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";

interface MarkdownProps {
  children: string;
}

/**
 * Model output is untrusted. `rehype-sanitize` (default GitHub-style schema) removes scripts,
 * event handlers and `javascript:` links. Raw HTML in the text is not rendered at all.
 */
export function Markdown({ children }: MarkdownProps) {
  return (
    <div className="markdown">
      <ReactMarkdown rehypePlugins={[rehypeSanitize]}>{children}</ReactMarkdown>
    </div>
  );
}
